import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, conflict, notFound, parseListParams, type ListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, diffFields, actorFromCtx } from '@/lib/audit';
import { nextNumber } from '@/lib/numbering';
import { attachTags, setRecordTags, attachCustomFields, saveCustomFieldValues, validateRequiredCustomFields } from '@/lib/records';
import { emitDomainEvent } from '@/lib/events';
import { notifyUsers } from '@/lib/notifications';
import { recomputeLeadScore, computeLeadScore, getLeadEngagement } from '@/lib/scoring';
import { LEAD_STATUSES } from '@/lib/constants';
import { fullName } from '@/lib/utils';
import type { convertLeadSchema, leadSchema } from '@/lib/validation';
import type { z } from 'zod';
import {
  USER_BRIEF,
  normalizeOptional,
  pickDefined,
  assertRecordAccess,
  assertMember,
  parseDateRange,
  dateWhere,
  buildPaginationMeta,
  sortOrder,
  tagRecordIds,
} from './common';

type LeadInput = z.infer<typeof leadSchema>;
type LeadUpdateInput = Partial<LeadInput>;
type ConvertInput = z.infer<typeof convertLeadSchema>;

const LEAD_EDITABLE_FIELDS = [
  'firstName', 'lastName', 'email', 'phone', 'mobile', 'companyName', 'jobTitle', 'website', 'address', 'city', 'state',
  'country', 'industry', 'source', 'status', 'rating', 'ownerId', 'teamId', 'estimatedBudget', 'expectedPurchaseDate', 'description',
];

const LEAD_SORT_FIELDS: Record<string, string> = {
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  firstName: 'firstName',
  lastName: 'lastName',
  companyName: 'companyName',
  status: 'status',
  rating: 'rating',
  score: 'score',
  estimatedBudget: 'estimatedBudget',
  expectedPurchaseDate: 'expectedPurchaseDate',
  leadNumber: 'leadNumber',
};

const LEAD_LIST_INCLUDE = {
  owner: { select: USER_BRIEF },
  team: { select: { id: true, name: true } },
} satisfies Prisma.LeadInclude;

const LEAD_DETAIL_INCLUDE = {
  owner: { select: USER_BRIEF },
  team: { select: { id: true, name: true } },
  createdBy: { select: USER_BRIEF },
  convertedBy: { select: USER_BRIEF },
  convertedContact: { select: { id: true, firstName: true, lastName: true, email: true } },
  convertedCompany: { select: { id: true, name: true } },
  convertedDeal: { select: { id: true, name: true, value: true, currency: true, stage: { select: { id: true, name: true, color: true } } } },
} satisfies Prisma.LeadInclude;

function buildLeadWhere(ctx: AuthContext, url: URL, list: ListParams): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = { organizationId: ctx.organizationId };
  const deleted = url.searchParams.get('deleted');
  if (deleted === 'only') where.deletedAt = { not: null };
  else if (deleted !== 'true') where.deletedAt = null;

  const and: Prisma.LeadWhereInput[] = [];

  if (list.search) {
    and.push({
      OR: [
        { firstName: { contains: list.search, mode: 'insensitive' } },
        { lastName: { contains: list.search, mode: 'insensitive' } },
        { email: { contains: list.search, mode: 'insensitive' } },
        { companyName: { contains: list.search, mode: 'insensitive' } },
        { phone: { contains: list.search, mode: 'insensitive' } },
        { mobile: { contains: list.search, mode: 'insensitive' } },
        { jobTitle: { contains: list.search, mode: 'insensitive' } },
        { leadNumber: { contains: list.search, mode: 'insensitive' } },
      ],
    });
  }

  const status = url.searchParams.get('status');
  if (status) and.push({ status: { in: status.split(',').map((s) => s.trim()).filter(Boolean) } });
  const rating = url.searchParams.get('rating');
  if (rating) and.push({ rating: { in: rating.split(',').filter(Boolean) } });
  const source = url.searchParams.get('source');
  if (source) and.push({ source: { in: source.split(',').filter(Boolean) } });
  const industry = url.searchParams.get('industry');
  if (industry) and.push({ industry });

  const ownerId = url.searchParams.get('ownerId');
  if (ownerId === 'unassigned') and.push({ ownerId: null });
  else if (ownerId === 'me') and.push({ ownerId: ctx.user.id });
  else if (ownerId) and.push({ ownerId });

  const teamId = url.searchParams.get('teamId');
  if (teamId) and.push({ teamId });

  const range = parseDateRange(url);
  const created = dateWhere(range);
  if (created) and.push({ createdAt: created });

  const scoreMin = url.searchParams.get('scoreMin');
  if (scoreMin && Number.isFinite(Number(scoreMin))) and.push({ score: { gte: Number(scoreMin) } });

  if (and.length > 0) where.AND = and;
  return where;
}

async function applyTagFilter(organizationId: string, where: Prisma.LeadWhereInput, url: URL): Promise<Prisma.LeadWhereInput> {
  const tag = url.searchParams.get('tag');
  if (!tag) return where;
  const links = await tagRecordIds(organizationId, tag, 'lead');
  const ids = links.map((l) => l.recordId);
  return { AND: [where, { id: { in: ids } }] };
}

export async function listLeads(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 20 });
  let where = buildLeadWhere(ctx, url, list);
  where = await applyTagFilter(ctx.organizationId, where, url);

  const sortField = list.sortBy && LEAD_SORT_FIELDS[list.sortBy] ? LEAD_SORT_FIELDS[list.sortBy] : 'createdAt';
  const orderBy: Prisma.LeadOrderByWithRelationInput[] = [{ [sortField]: sortOrder(list.sortDir) }];
  if (sortField !== 'createdAt') orderBy.push({ createdAt: 'desc' });

  const baseWhere = buildLeadWhere(ctx, url, { ...list, search: null });

  const [total, rows, statusGroups] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.findMany({ where, include: LEAD_LIST_INCLUDE, orderBy, skip: list.skip, take: list.pageSize }),
    prisma.lead.groupBy({ by: ['status'], where: baseWhere, _count: { _all: true } }),
  ]);

  const withTags = await attachTags(ctx.organizationId, 'lead', rows);
  const data = await attachCustomFields(ctx.organizationId, 'LEAD', withTags);
  const statusCounts: Record<string, number> = {};
  for (const g of statusGroups) statusCounts[g.status] = g._count._all;

  return { data, meta: { ...buildPaginationMeta(total, list.page, list.pageSize), statusCounts } };
}

export async function getLead(ctx: AuthContext, id: string, opts: { includeDeleted?: boolean } = {}) {
  const lead = await prisma.lead.findFirst({
    where: { id, organizationId: ctx.organizationId, ...(opts.includeDeleted ? {} : { deletedAt: null }) },
    include: LEAD_DETAIL_INCLUDE,
  });
  if (!lead) throw notFound('Lead not found.');
  const [withTags] = await attachTags(ctx.organizationId, 'lead', [lead]);
  const [withFields] = await attachCustomFields(ctx.organizationId, 'LEAD', [withTags]);
  return withFields;
}

export async function getLeadScoreBreakdown(ctx: AuthContext, id: string) {
  const lead = await prisma.lead.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!lead) throw notFound('Lead not found.');
  const [rules, org, engagement] = await Promise.all([
    prisma.leadScoringRule.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, orderBy: { createdAt: 'asc' } }),
    prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { scoringWarmThreshold: true, scoringHotThreshold: true } }),
    getLeadEngagement(ctx.organizationId, id),
  ]);
  const result = computeLeadScore(lead as unknown as Record<string, unknown>, engagement, rules, org?.scoringWarmThreshold ?? 30, org?.scoringHotThreshold ?? 60);
  return { ...result, engagement, thresholds: { warm: org?.scoringWarmThreshold ?? 30, hot: org?.scoringHotThreshold ?? 60 } };
}

export async function createLead(ctx: AuthContext, rawInput: LeadInput) {
  const input = normalizeOptional(rawInput);
  await validateRequiredCustomFields(ctx.organizationId, 'LEAD', input.customFields);

  let ownerId: string | null = ctx.user.id;
  if (rawInput.ownerId !== undefined) ownerId = await assertMember(ctx.organizationId, rawInput.ownerId);

  const data = pickDefined(input, LEAD_EDITABLE_FIELDS) as Prisma.LeadUncheckedCreateInput;
  const leadNumber = await nextNumber(ctx.organizationId, 'lead', 'LD');
  const status = input.status && input.status.trim() ? input.status.trim() : LEAD_STATUSES[0];

  const lead = await prisma.lead.create({
    data: {
      ...data,
      organizationId: ctx.organizationId,
      leadNumber,
      status,
      ownerId,
      teamId: input.teamId ?? null,
      createdById: ctx.user.id,
      rating: input.rating ?? 'COLD',
    },
    include: LEAD_DETAIL_INCLUDE,
  });

  await setRecordTags(ctx.organizationId, 'lead', lead.id, input.tags);
  await saveCustomFieldValues(ctx.organizationId, 'LEAD', lead.id, input.customFields);
  await recomputeLeadScore(ctx.organizationId, lead.id);

  const actor = actorFromCtx(ctx);
  await writeAudit(actor, { action: 'create', module: 'leads', recordId: lead.id, recordLabel: `${fullName(lead.firstName, lead.lastName)} (${lead.leadNumber})`, after: { ...data, status, ownerId } });

  if (ownerId && ownerId !== ctx.user.id) {
    await notifyUsers(ctx.organizationId, [ownerId], {
      type: 'lead_assigned',
      title: `New lead assigned to you: ${fullName(lead.firstName, lead.lastName)}`,
      body: `${fullName(ctx.user.firstName, ctx.user.lastName)} assigned ${lead.companyName || 'a new lead'} to you.`,
      link: `/leads/${lead.id}`,
    });
  }

  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.created', entityType: 'lead', recordId: lead.id, actorId: ctx.user.id });
  if (ownerId && ownerId !== ctx.user.id) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.assigned', entityType: 'lead', recordId: lead.id, actorId: ctx.user.id, meta: { from: null, to: ownerId } });
  }

  return getLead(ctx, lead.id);
}

export async function updateLead(ctx: AuthContext, id: string, rawInput: LeadUpdateInput) {
  const existing = await prisma.lead.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Lead not found.');
  assertRecordAccess(ctx, 'leads', existing.ownerId);

  const input = normalizeOptional(rawInput as Record<string, unknown>) as LeadUpdateInput;
  const data: Record<string, unknown> = pickDefined(input, LEAD_EDITABLE_FIELDS);

  // `normalizeOptional` turns blank strings into null, so a cleared status shows up as null even though it was sent.
  if (rawInput.status !== undefined && (input.status === null || input.status === undefined)) {
    throw new ApiError(422, 'Status cannot be empty.', { status: 'Status is required.' });
  }
  if (input.status !== undefined && input.status !== null && String(input.status).trim() === '') {
    throw new ApiError(422, 'Status cannot be empty.', { status: 'Status is required.' });
  }
  if (data.status && typeof data.status === 'string') data.status = data.status.trim();

  let newOwnerId: string | null | undefined;
  if (rawInput.ownerId !== undefined) {
    newOwnerId = await assertMember(ctx.organizationId, rawInput.ownerId);
    data.ownerId = newOwnerId;
  }

  await prisma.lead.update({ where: { id }, data: data as Prisma.LeadUncheckedUpdateInput });
  if (input.tags !== undefined) await setRecordTags(ctx.organizationId, 'lead', id, input.tags);
  if (input.customFields !== undefined) await saveCustomFieldValues(ctx.organizationId, 'LEAD', id, input.customFields);
  await recomputeLeadScore(ctx.organizationId, id);

  const actor = actorFromCtx(ctx);
  const diff = diffFields(existing as unknown as Record<string, unknown>, { ...existing, ...data } as Record<string, unknown>);
  await writeAudit(actor, { action: 'update', module: 'leads', recordId: id, recordLabel: `${fullName(existing.firstName, existing.lastName)} (${existing.leadNumber})`, before: diff?.before, after: diff?.after });

  const ownerChanged = newOwnerId !== undefined && newOwnerId !== existing.ownerId;
  if (ownerChanged && newOwnerId) {
    await notifyUsers(ctx.organizationId, [newOwnerId], {
      type: 'lead_assigned',
      title: `Lead assigned to you: ${fullName(existing.firstName, existing.lastName)}`,
      body: `${fullName(ctx.user.firstName, ctx.user.lastName)} assigned this lead to you.`,
      link: `/leads/${id}`,
    });
  }

  if (input.status !== undefined && input.status !== existing.status) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.status_changed', entityType: 'lead', recordId: id, actorId: ctx.user.id, meta: { from: existing.status, to: input.status } });
  }
  if (ownerChanged) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.assigned', entityType: 'lead', recordId: id, actorId: ctx.user.id, meta: { from: existing.ownerId, to: newOwnerId } });
  }
  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.updated', entityType: 'lead', recordId: id, actorId: ctx.user.id });

  return getLead(ctx, id);
}

export async function deleteLead(ctx: AuthContext, id: string) {
  const existing = await prisma.lead.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Lead not found.');
  assertRecordAccess(ctx, 'leads', existing.ownerId);
  await prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'leads', recordId: id, recordLabel: `${fullName(existing.firstName, existing.lastName)} (${existing.leadNumber})` });
  return { id, deleted: true };
}

export async function restoreLead(ctx: AuthContext, id: string) {
  const existing = await prisma.lead.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: { not: null } } });
  if (!existing) throw notFound('Deleted lead not found.');
  await prisma.lead.update({ where: { id }, data: { deletedAt: null } });
  await writeAudit(actorFromCtx(ctx), { action: 'restore', module: 'leads', recordId: id, recordLabel: `${fullName(existing.firstName, existing.lastName)} (${existing.leadNumber})` });
  return getLead(ctx, id);
}

export interface BulkResult {
  affected: number;
  skipped: number;
}

export async function bulkLeads(
  ctx: AuthContext,
  input: { ids: string[]; action: 'delete' | 'restore' | 'assign' | 'update' | 'add_tag'; ownerId?: string | null; tag?: string | null; fields?: Record<string, string | number | null> },
): Promise<BulkResult> {
  const leads = await prisma.lead.findMany({
    where: { organizationId: ctx.organizationId, id: { in: input.ids }, ...(input.action === 'restore' ? { deletedAt: { not: null } } : { deletedAt: null }) },
  });
  let affected = 0;
  let skipped = input.ids.length - leads.length;
  const actor = actorFromCtx(ctx);

  for (const lead of leads) {
    const allowed = input.action === 'restore' ? true : canEditLead(ctx, lead.ownerId);
    if (!allowed) {
      skipped += 1;
      continue;
    }
    if (input.action === 'delete') {
      await prisma.lead.update({ where: { id: lead.id }, data: { deletedAt: new Date() } });
    } else if (input.action === 'restore') {
      await prisma.lead.update({ where: { id: lead.id }, data: { deletedAt: null } });
    } else if (input.action === 'assign') {
      const ownerId = await assertMember(ctx.organizationId, input.ownerId ?? null);
      await prisma.lead.update({ where: { id: lead.id }, data: { ownerId } });
      if (ownerId && ownerId !== ctx.user.id) {
        await notifyUsers(ctx.organizationId, [ownerId], {
          type: 'lead_assigned',
          title: `Lead assigned to you: ${fullName(lead.firstName, lead.lastName)}`,
          body: `${fullName(ctx.user.firstName, ctx.user.lastName)} assigned this lead to you.`,
          link: `/leads/${lead.id}`,
        });
      }
      await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.assigned', entityType: 'lead', recordId: lead.id, actorId: ctx.user.id, meta: { from: lead.ownerId, to: ownerId } });
    } else if (input.action === 'update') {
      const allowedFields = ['status', 'source', 'rating', 'industry', 'country'];
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.fields ?? {})) {
        if (allowedFields.includes(k) && v !== null && v !== '') data[k] = v;
      }
      if (Object.keys(data).length === 0) {
        skipped += 1;
        continue;
      }
      await prisma.lead.update({ where: { id: lead.id }, data: data as Prisma.LeadUncheckedUpdateInput });
      await recomputeLeadScore(ctx.organizationId, lead.id);
      if (typeof data.status === 'string' && data.status !== lead.status) {
        await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.status_changed', entityType: 'lead', recordId: lead.id, actorId: ctx.user.id, meta: { from: lead.status, to: data.status } });
      }
      await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.updated', entityType: 'lead', recordId: lead.id, actorId: ctx.user.id });
    } else if (input.action === 'add_tag') {
      const tag = input.tag?.trim();
      if (!tag) {
        skipped += 1;
        continue;
      }
      const tagRow = await prisma.tag.upsert({
        where: { organizationId_name: { organizationId: ctx.organizationId, name: tag } },
        update: {},
        create: { organizationId: ctx.organizationId, name: tag, color: '#7657F6' },
      });
      await prisma.recordTag.upsert({
        where: { tagId_recordType_recordId: { tagId: tagRow.id, recordType: 'lead', recordId: lead.id } },
        update: {},
        create: { tagId: tagRow.id, recordType: 'lead', recordId: lead.id },
      });
    }
    affected += 1;
  }

  await writeAudit(actor, { action: `bulk_${input.action}`, module: 'leads', after: { ids: leads.map((l) => l.id), affected, skipped } });
  return { affected, skipped };
}

function canEditLead(ctx: AuthContext, ownerId: string | null): boolean {
  try {
    assertRecordAccess(ctx, 'leads', ownerId);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Duplicate detection & merge
// ---------------------------------------------------------------------------

export async function findLeadDuplicates(ctx: AuthContext, params: { email?: string | null; phone?: string | null; firstName?: string | null; lastName?: string | null; companyName?: string | null; excludeId?: string | null }) {
  const or: Prisma.LeadWhereInput[] = [];
  if (params.email) or.push({ email: { equals: params.email, mode: 'insensitive' } });
  if (params.phone) or.push({ phone: params.phone }, { mobile: params.phone });
  if (params.firstName && params.lastName) or.push({ firstName: { equals: params.firstName, mode: 'insensitive' }, lastName: { equals: params.lastName, mode: 'insensitive' } });
  if (params.companyName) or.push({ companyName: { equals: params.companyName, mode: 'insensitive' } });
  if (or.length === 0) return [];
  const rows = await prisma.lead.findMany({
    where: {
      organizationId: ctx.organizationId,
      deletedAt: null,
      ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
      OR: or,
    },
    include: LEAD_LIST_INCLUDE,
    orderBy: { createdAt: 'desc' },
    take: 25,
  });
  return attachTags(ctx.organizationId, 'lead', rows);
}

export async function mergeLeads(ctx: AuthContext, primaryId: string, duplicateIds: string[]) {
  const ids = Array.from(new Set([primaryId, ...duplicateIds]));
  const leads = await prisma.lead.findMany({ where: { organizationId: ctx.organizationId, id: { in: ids }, deletedAt: null } });
  const primary = leads.find((l) => l.id === primaryId);
  if (!primary) throw notFound('Primary lead not found.');
  const duplicates = leads.filter((l) => l.id !== primaryId);
  if (duplicates.length === 0) throw new ApiError(422, 'Select at least one duplicate lead to merge.');
  if (duplicates.length !== duplicateIds.length) throw new ApiError(422, 'Some of the selected leads could not be found.');
  assertRecordAccess(ctx, 'leads', primary.ownerId);

  const fillFields: Array<keyof typeof primary> = [
    'email', 'phone', 'mobile', 'companyName', 'jobTitle', 'website', 'address', 'city', 'state', 'country', 'industry', 'source',
    'estimatedBudget', 'expectedPurchaseDate', 'description', 'teamId',
  ];

  const updates: Record<string, unknown> = {};
  const notes: string[] = [];
  const primaryTags = await prisma.recordTag.findMany({ where: { recordType: 'lead', recordId: primaryId }, select: { tagId: true } });
  const tagIds = new Set(primaryTags.map((t) => t.tagId));

  for (const dup of duplicates) {
    for (const field of fillFields) {
      const current = (updates[field] !== undefined ? updates[field] : primary[field]) as unknown;
      if ((current === null || current === undefined || current === '') && dup[field] !== null && dup[field] !== undefined && dup[field] !== '') {
        updates[field] = dup[field];
      }
    }
    if (!primary.ownerId && dup.ownerId) updates.ownerId = dup.ownerId;

    const dupTags = await prisma.recordTag.findMany({ where: { recordType: 'lead', recordId: dup.id }, select: { tagId: true } });
    for (const t of dupTags) {
      if (!tagIds.has(t.tagId)) {
        tagIds.add(t.tagId);
        await prisma.recordTag.create({ data: { tagId: t.tagId, recordType: 'lead', recordId: primaryId } }).catch(() => {});
      }
    }

    // Re-link related records to the primary lead
    await prisma.$transaction([
      prisma.activity.updateMany({ where: { organizationId: ctx.organizationId, leadId: dup.id }, data: { leadId: primaryId } }),
      prisma.task.updateMany({ where: { organizationId: ctx.organizationId, leadId: dup.id }, data: { leadId: primaryId } }),
      prisma.note.updateMany({ where: { organizationId: ctx.organizationId, leadId: dup.id }, data: { leadId: primaryId } }),
      prisma.attachment.updateMany({ where: { organizationId: ctx.organizationId, leadId: dup.id }, data: { leadId: primaryId } }),
      prisma.email.updateMany({ where: { organizationId: ctx.organizationId, leadId: dup.id }, data: { leadId: primaryId } }),
      prisma.calendarEvent.updateMany({ where: { organizationId: ctx.organizationId, leadId: dup.id }, data: { leadId: primaryId } }),
      prisma.deal.updateMany({ where: { organizationId: ctx.organizationId, leadId: dup.id }, data: { leadId: primaryId } }),
      prisma.lead.update({
        where: { id: dup.id },
        data: { deletedAt: new Date(), description: `${dup.description ? `${dup.description}\n\n` : ''}[Merged into ${primary.leadNumber} on ${new Date().toISOString().slice(0, 10)}]` },
      }),
    ]);
    notes.push(`${fullName(dup.firstName, dup.lastName)} (${dup.leadNumber})`);
  }

  if (Object.keys(updates).length > 0) {
    await prisma.lead.update({ where: { id: primaryId }, data: updates as Prisma.LeadUncheckedUpdateInput });
  }
  await recomputeLeadScore(ctx.organizationId, primaryId);
  await writeAudit(actorFromCtx(ctx), { action: 'merge', module: 'leads', recordId: primaryId, recordLabel: `${fullName(primary.firstName, primary.lastName)} (${primary.leadNumber})`, after: { merged: notes } });
  return getLead(ctx, primaryId);
}

// ---------------------------------------------------------------------------
// Lead conversion
// ---------------------------------------------------------------------------

export async function convertLead(ctx: AuthContext, id: string, input: ConvertInput) {
  const lead = await prisma.lead.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!lead) throw notFound('Lead not found.');
  assertRecordAccess(ctx, 'leads', lead.ownerId);

  if (lead.status === 'Converted' && (lead.convertedContactId || lead.convertedDealId || lead.convertedCompanyId)) {
    throw conflict('This lead has already been converted.');
  }

  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { currency: true } });
  const ownerId = lead.ownerId ?? ctx.user.id;
  const createDeal = input.createDeal !== false;

  const result = await prisma.$transaction(async (tx) => {
    // --- Company ---------------------------------------------------------
    let company = null;
    if (input.companyId) {
      company = await tx.company.findFirst({ where: { id: input.companyId, organizationId: ctx.organizationId, deletedAt: null } });
      if (!company) throw new ApiError(422, 'Selected company was not found.', { companyId: 'Select an existing company.' });
    } else if (lead.convertedCompanyId) {
      company = await tx.company.findFirst({ where: { id: lead.convertedCompanyId, organizationId: ctx.organizationId } });
    } else {
      const companyName = (input.company?.name || lead.companyName || '').trim();
      if (companyName) {
        company = await tx.company.findFirst({ where: { organizationId: ctx.organizationId, deletedAt: null, name: { equals: companyName, mode: 'insensitive' } } });
        if (!company) {
          const companyNumber = await nextNumber(ctx.organizationId, 'company', 'CO', tx);
          company = await tx.company.create({
            data: {
              organizationId: ctx.organizationId,
              companyNumber,
              name: companyName,
              website: input.company?.website || lead.website || null,
              industry: input.company?.industry || lead.industry || null,
              phone: input.company?.phone || lead.phone || null,
              email: lead.email || null,
              address: lead.address || null,
              city: lead.city || null,
              state: lead.state || null,
              country: lead.country || null,
              ownerId,
              description: lead.description || null,
              createdById: ctx.user.id,
            },
          });
        }
      }
    }

    // --- Contact ---------------------------------------------------------
    let contact = null;
    if (input.contactId) {
      contact = await tx.contact.findFirst({ where: { id: input.contactId, organizationId: ctx.organizationId, deletedAt: null } });
      if (!contact) throw new ApiError(422, 'Selected contact was not found.', { contactId: 'Select an existing contact.' });
    } else if (lead.convertedContactId) {
      contact = await tx.contact.findFirst({ where: { id: lead.convertedContactId, organizationId: ctx.organizationId } });
    } else {
      const email = input.contact?.email || lead.email || null;
      if (email) {
        contact = await tx.contact.findFirst({ where: { organizationId: ctx.organizationId, deletedAt: null, email: { equals: email, mode: 'insensitive' } } });
      }
      if (!contact) {
        const contactNumber = await nextNumber(ctx.organizationId, 'contact', 'CT', tx);
        contact = await tx.contact.create({
          data: {
            organizationId: ctx.organizationId,
            contactNumber,
            firstName: input.contact?.firstName || lead.firstName,
            lastName: input.contact?.lastName || lead.lastName,
            email,
            phone: input.contact?.phone || lead.phone || null,
            mobile: lead.mobile || null,
            jobTitle: input.contact?.jobTitle || lead.jobTitle || null,
            companyId: company?.id ?? null,
            ownerId,
            address: lead.address || null,
            city: lead.city || null,
            state: lead.state || null,
            country: lead.country || null,
            description: lead.description || null,
            createdById: ctx.user.id,
          },
        });
      }
    }

    // --- Deal ------------------------------------------------------------
    let deal = null;
    const createdDeal = { value: false };
    if (createDeal) {
      if (lead.convertedDealId) {
        deal = await tx.deal.findFirst({ where: { id: lead.convertedDealId, organizationId: ctx.organizationId } });
      } else {
        let stage = null;
        let pipelineId = input.dealPipelineId || null;
        if (input.dealStageId) {
          stage = await tx.pipelineStage.findUnique({ where: { id: input.dealStageId }, include: { pipeline: true } });
          if (!stage || stage.pipeline.organizationId !== ctx.organizationId) throw new ApiError(422, 'Selected pipeline stage was not found.', { dealStageId: 'Select a valid stage.' });
          if (pipelineId && stage.pipelineId !== pipelineId) throw new ApiError(422, 'The selected stage does not belong to the selected pipeline.', { dealStageId: 'Select a stage from the chosen pipeline.' });
          pipelineId = stage.pipelineId;
        }
        if (!pipelineId) {
          const pipeline = await tx.pipeline.findFirst({ where: { organizationId: ctx.organizationId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
          pipelineId = pipeline?.id ?? null;
        }
        if (!pipelineId) throw new ApiError(422, 'Create a sales pipeline before converting leads into deals.', { dealPipelineId: 'No pipeline exists yet.' });
        if (!stage) {
          stage = await tx.pipelineStage.findFirst({ where: { pipelineId }, orderBy: { position: 'asc' } });
        }
        if (!stage) throw new ApiError(422, 'The selected pipeline has no stages.', { dealPipelineId: 'Add stages to the pipeline first.' });

        const dealNumber = await nextNumber(ctx.organizationId, 'deal', 'DL', tx);
        const now = new Date();
        deal = await tx.deal.create({
          data: {
            organizationId: ctx.organizationId,
            dealNumber,
            name: (input.dealName || '').trim() || `${company?.name || `${contact?.firstName ?? lead.firstName} ${contact?.lastName ?? lead.lastName}`.trim()} — New Opportunity`,
            leadId: lead.id,
            contactId: contact?.id ?? null,
            companyId: company?.id ?? null,
            ownerId,
            pipelineId,
            stageId: stage.id,
            value: input.dealValue ?? lead.estimatedBudget ?? 0,
            currency: org?.currency || 'USD',
            probability: stage.probability,
            expectedCloseDate: input.expectedCloseDate || lead.expectedPurchaseDate || null,
            source: lead.source || null,
            type: 'New Business',
            priority: 'MEDIUM',
            description: lead.description || null,
            wonAt: stage.isWon ? now : null,
            lostAt: stage.isLost ? now : null,
            createdById: ctx.user.id,
          },
        });
        await tx.dealStageHistory.create({
          data: { dealId: deal.id, toStageId: stage.id, toProbability: stage.probability, changedById: ctx.user.id, note: 'Deal created from lead conversion' },
        });
        createdDeal.value = true;
      }
    }

    const updatedLead = await tx.lead.update({
      where: { id: lead.id },
      data: {
        status: 'Converted',
        convertedContactId: contact?.id ?? null,
        convertedCompanyId: company?.id ?? null,
        convertedDealId: deal?.id ?? null,
        convertedAt: new Date(),
        convertedById: ctx.user.id,
      },
    });

    return { lead: updatedLead, contact, company, deal, createdContact: Boolean(contact), createdCompany: Boolean(company), createdDeal: createdDeal.value };
  });

  const actor = actorFromCtx(ctx);
  await writeAudit(actor, {
    action: 'convert',
    module: 'leads',
    recordId: lead.id,
    recordLabel: `${fullName(lead.firstName, lead.lastName)} (${lead.leadNumber})`,
    after: { contactId: result.contact?.id, companyId: result.company?.id, dealId: result.deal?.id },
  });
  if (result.contact) await writeAudit(actor, { action: 'create', module: 'contacts', recordId: result.contact.id, recordLabel: fullName(result.contact.firstName, result.contact.lastName), after: { source: 'lead_conversion' }, });
  if (result.company) await writeAudit(actor, { action: 'create', module: 'companies', recordId: result.company.id, recordLabel: result.company.name, after: { source: 'lead_conversion' } });
  if (result.deal) await writeAudit(actor, { action: 'create', module: 'deals', recordId: result.deal.id, recordLabel: result.deal.name, after: { source: 'lead_conversion' } });

  const notifyIds = new Set<string>();
  if (result.deal && ownerId !== ctx.user.id) notifyIds.add(ownerId);
  await notifyUsers(ctx.organizationId, [...notifyIds], {
    type: 'lead_converted',
    title: `Lead converted: ${fullName(lead.firstName, lead.lastName)}`,
    body: `${fullName(ctx.user.firstName, ctx.user.lastName)} converted this lead${result.deal ? ` into deal "${result.deal.name}"` : ''}.`,
    link: result.deal ? `/deals/${result.deal.id}` : `/leads/${lead.id}`,
  });

  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'lead.converted', entityType: 'lead', recordId: lead.id, actorId: ctx.user.id, meta: { dealId: result.deal?.id ?? '', contactId: result.contact?.id ?? '' } });
  if (result.contact && result.createdContact) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'contact.created', entityType: 'contact', recordId: result.contact.id, actorId: ctx.user.id, meta: { source: 'lead_conversion' } });
  }
  if (result.deal && result.createdDeal) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.created', entityType: 'deal', recordId: result.deal.id, actorId: ctx.user.id, meta: { source: 'lead_conversion' } });
  }

  return {
    lead: await getLead(ctx, lead.id),
    contactId: result.contact?.id ?? null,
    companyId: result.company?.id ?? null,
    dealId: result.deal?.id ?? null,
  };
}
