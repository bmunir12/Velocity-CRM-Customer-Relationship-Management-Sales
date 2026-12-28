import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, diffFields, actorFromCtx } from '@/lib/audit';
import { nextNumber } from '@/lib/numbering';
import { attachTags, setRecordTags, attachCustomFields, saveCustomFieldValues, validateRequiredCustomFields } from '@/lib/records';
import type { companySchema } from '@/lib/validation';
import {
  USER_BRIEF, normalizeOptional, pickDefined, assertRecordAccess, assertMember, parseDateRange, dateWhere,
  buildPaginationMeta, sortOrder, tagRecordIds,
} from './common';

type CompanyInput = z.infer<typeof companySchema>;
type CompanyUpdateInput = Partial<CompanyInput>;

const FIELDS = [
  'name', 'website', 'industry', 'size', 'annualRevenue', 'phone', 'email', 'address', 'city', 'state', 'country',
  'taxNumber', 'ownerId', 'description',
];
const SORT_FIELDS: Record<string, string> = {
  createdAt: 'createdAt', updatedAt: 'updatedAt', name: 'name', industry: 'industry', size: 'size',
  annualRevenue: 'annualRevenue', companyNumber: 'companyNumber',
};

const LIST_INCLUDE = {
  owner: { select: USER_BRIEF },
  _count: { select: { contacts: true, deals: true } },
} satisfies Prisma.CompanyInclude;

const DETAIL_INCLUDE = {
  owner: { select: USER_BRIEF },
  createdBy: { select: USER_BRIEF },
  contacts: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, firstName: true, lastName: true, email: true, phone: true, jobTitle: true, owner: { select: USER_BRIEF } } },
  deals: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, value: true, currency: true, expectedCloseDate: true, stage: { select: { id: true, name: true, color: true, isWon: true, isLost: true } } } },
  quotes: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, quoteNumber: true, title: true, status: true, grandTotal: true, currency: true } },
  convertedFromLead: { select: { id: true, leadNumber: true, firstName: true, lastName: true, status: true } },
} satisfies Prisma.CompanyInclude;

async function buildWhere(ctx: AuthContext, url: URL, search: string | null): Promise<Prisma.CompanyWhereInput> {
  const base: Prisma.CompanyWhereInput = { organizationId: ctx.organizationId };
  const deleted = url.searchParams.get('deleted');
  if (deleted === 'only') base.deletedAt = { not: null };
  else if (deleted !== 'true') base.deletedAt = null;

  const and: Prisma.CompanyWhereInput[] = [];
  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { website: { contains: search, mode: 'insensitive' } },
        { industry: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { companyNumber: { contains: search, mode: 'insensitive' } },
        { taxNumber: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  const ownerId = url.searchParams.get('ownerId');
  if (ownerId === 'unassigned') and.push({ ownerId: null });
  else if (ownerId === 'me') and.push({ ownerId: ctx.user.id });
  else if (ownerId) and.push({ ownerId });
  const industry = url.searchParams.get('industry');
  if (industry) and.push({ industry });
  const size = url.searchParams.get('size');
  if (size) and.push({ size });
  const country = url.searchParams.get('country');
  if (country) and.push({ country });
  const created = dateWhere(parseDateRange(url));
  if (created) and.push({ createdAt: created });
  const tag = url.searchParams.get('tag');
  if (tag) {
    const ids = (await tagRecordIds(ctx.organizationId, tag, 'company')).map((t) => t.recordId);
    and.push({ id: { in: ids } });
  }
  return and.length > 0 ? { AND: [base, ...and] } : base;
}

export async function listCompanies(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 20 });
  const where = await buildWhere(ctx, url, list.search);
  const sortField = list.sortBy && SORT_FIELDS[list.sortBy] ? SORT_FIELDS[list.sortBy] : 'createdAt';
  const orderBy: Prisma.CompanyOrderByWithRelationInput[] = [{ [sortField]: sortOrder(list.sortDir) }];
  if (sortField !== 'createdAt') orderBy.push({ createdAt: 'desc' });

  const [total, rows] = await Promise.all([
    prisma.company.count({ where }),
    prisma.company.findMany({ where, include: LIST_INCLUDE, orderBy, skip: list.skip, take: list.pageSize }),
  ]);
  const withTags = await attachTags(ctx.organizationId, 'company', rows);
  const data = await attachCustomFields(ctx.organizationId, 'COMPANY', withTags);
  return { data, meta: buildPaginationMeta(total, list.page, list.pageSize) };
}

export async function getCompany(ctx: AuthContext, id: string, opts: { includeDeleted?: boolean } = {}) {
  const company = await prisma.company.findFirst({
    where: { id, organizationId: ctx.organizationId, ...(opts.includeDeleted ? {} : { deletedAt: null }) },
    include: DETAIL_INCLUDE,
  });
  if (!company) throw notFound('Company not found.');
  const [withTags] = await attachTags(ctx.organizationId, 'company', [company]);
  const [withFields] = await attachCustomFields(ctx.organizationId, 'COMPANY', [withTags]);
  return withFields;
}

export async function createCompany(ctx: AuthContext, rawInput: CompanyInput) {
  const input = normalizeOptional(rawInput);
  await validateRequiredCustomFields(ctx.organizationId, 'COMPANY', input.customFields);
  let ownerId: string | null = ctx.user.id;
  if (rawInput.ownerId !== undefined) ownerId = await assertMember(ctx.organizationId, rawInput.ownerId);

  const data = pickDefined(input, FIELDS) as Prisma.CompanyUncheckedCreateInput;
  const companyNumber = await nextNumber(ctx.organizationId, 'company', 'CO');
  const company = await prisma.company.create({
    data: { ...data, organizationId: ctx.organizationId, companyNumber, ownerId: ownerId ?? null, createdById: ctx.user.id },
  });
  await setRecordTags(ctx.organizationId, 'company', company.id, input.tags);
  await saveCustomFieldValues(ctx.organizationId, 'COMPANY', company.id, input.customFields);
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'companies', recordId: company.id, recordLabel: `${company.name} (${company.companyNumber})`, after: data });
  return getCompany(ctx, company.id);
}

export async function updateCompany(ctx: AuthContext, id: string, rawInput: CompanyUpdateInput) {
  const existing = await prisma.company.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Company not found.');
  assertRecordAccess(ctx, 'companies', existing.ownerId);
  const input = normalizeOptional(rawInput as Record<string, unknown>) as CompanyUpdateInput;
  const data: Record<string, unknown> = pickDefined(input, FIELDS);
  if (rawInput.ownerId !== undefined) data.ownerId = await assertMember(ctx.organizationId, rawInput.ownerId);

  await prisma.company.update({ where: { id }, data: data as Prisma.CompanyUncheckedUpdateInput });
  if (input.tags !== undefined) await setRecordTags(ctx.organizationId, 'company', id, input.tags);
  if (input.customFields !== undefined) await saveCustomFieldValues(ctx.organizationId, 'COMPANY', id, input.customFields);
  const diff = diffFields(existing as unknown as Record<string, unknown>, { ...existing, ...data } as Record<string, unknown>);
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'companies', recordId: id, recordLabel: `${existing.name} (${existing.companyNumber})`, before: diff?.before, after: diff?.after });
  return getCompany(ctx, id);
}

export async function deleteCompany(ctx: AuthContext, id: string) {
  const existing = await prisma.company.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Company not found.');
  assertRecordAccess(ctx, 'companies', existing.ownerId);
  await prisma.company.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'companies', recordId: id, recordLabel: `${existing.name} (${existing.companyNumber})` });
  return { id, deleted: true };
}

export async function restoreCompany(ctx: AuthContext, id: string) {
  const existing = await prisma.company.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: { not: null } } });
  if (!existing) throw notFound('Deleted company not found.');
  await prisma.company.update({ where: { id }, data: { deletedAt: null } });
  await writeAudit(actorFromCtx(ctx), { action: 'restore', module: 'companies', recordId: id, recordLabel: existing.name });
  return getCompany(ctx, id);
}

export async function bulkCompanies(
  ctx: AuthContext,
  input: { ids: string[]; action: 'delete' | 'restore' | 'assign' | 'update' | 'add_tag'; ownerId?: string | null; tag?: string | null; fields?: Record<string, string | number | null> },
) {
  const companies = await prisma.company.findMany({
    where: { organizationId: ctx.organizationId, id: { in: input.ids }, ...(input.action === 'restore' ? { deletedAt: { not: null } } : { deletedAt: null }) },
  });
  let affected = 0;
  let skipped = input.ids.length - companies.length;
  for (const c of companies) {
    try {
      if (input.action !== 'restore') assertRecordAccess(ctx, 'companies', c.ownerId);
    } catch {
      skipped += 1;
      continue;
    }
    if (input.action === 'delete') await prisma.company.update({ where: { id: c.id }, data: { deletedAt: new Date() } });
    else if (input.action === 'restore') await prisma.company.update({ where: { id: c.id }, data: { deletedAt: null } });
    else if (input.action === 'assign') await prisma.company.update({ where: { id: c.id }, data: { ownerId: await assertMember(ctx.organizationId, input.ownerId ?? null) } });
    else if (input.action === 'update') {
      const allowed = ['industry', 'size', 'country', 'city'];
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.fields ?? {})) if (allowed.includes(k) && v !== null && v !== '') data[k] = v;
      if (Object.keys(data).length === 0) {
        skipped += 1;
        continue;
      }
      await prisma.company.update({ where: { id: c.id }, data });
    } else if (input.action === 'add_tag') {
      const tag = input.tag?.trim();
      if (!tag) {
        skipped += 1;
        continue;
      }
      const tagRow = await prisma.tag.upsert({ where: { organizationId_name: { organizationId: ctx.organizationId, name: tag } }, update: {}, create: { organizationId: ctx.organizationId, name: tag, color: '#7657F6' } });
      await prisma.recordTag.upsert({ where: { tagId_recordType_recordId: { tagId: tagRow.id, recordType: 'company', recordId: c.id } }, update: {}, create: { tagId: tagRow.id, recordType: 'company', recordId: c.id } });
    }
    affected += 1;
  }
  await writeAudit(actorFromCtx(ctx), { action: `bulk_${input.action}`, module: 'companies', after: { ids: input.ids, affected, skipped } });
  return { affected, skipped };
}

export async function findCompanyDuplicates(ctx: AuthContext, params: { name?: string | null; website?: string | null; excludeId?: string | null }) {
  const or: Prisma.CompanyWhereInput[] = [];
  if (params.name) or.push({ name: { equals: params.name, mode: 'insensitive' } }, { name: { contains: params.name, mode: 'insensitive' } });
  if (params.website) {
    const domain = params.website.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '');
    if (domain) or.push({ website: { contains: domain, mode: 'insensitive' } });
  }
  if (or.length === 0) return [];
  const rows = await prisma.company.findMany({
    where: { organizationId: ctx.organizationId, deletedAt: null, ...(params.excludeId ? { id: { not: params.excludeId } } : {}), OR: or },
    include: LIST_INCLUDE,
    orderBy: { createdAt: 'desc' },
    take: 25,
  });
  return attachTags(ctx.organizationId, 'company', rows);
}

export async function mergeCompanies(ctx: AuthContext, primaryId: string, duplicateIds: string[]) {
  const ids = Array.from(new Set([primaryId, ...duplicateIds]));
  const companies = await prisma.company.findMany({ where: { organizationId: ctx.organizationId, id: { in: ids }, deletedAt: null } });
  const primary = companies.find((c) => c.id === primaryId);
  if (!primary) throw notFound('Primary company not found.');
  const duplicates = companies.filter((c) => c.id !== primaryId);
  if (duplicates.length === 0) throw new ApiError(422, 'Select at least one duplicate company to merge.');
  if (duplicates.length !== duplicateIds.length) throw new ApiError(422, 'Some of the selected companies could not be found.');
  assertRecordAccess(ctx, 'companies', primary.ownerId);

  const fillFields: Array<keyof typeof primary> = [
    'website', 'industry', 'size', 'annualRevenue', 'phone', 'email', 'address', 'city', 'state', 'country', 'taxNumber', 'ownerId', 'description',
  ];
  const updates: Record<string, unknown> = {};
  const existingTagIds = new Set((await prisma.recordTag.findMany({ where: { recordType: 'company', recordId: primaryId }, select: { tagId: true } })).map((t) => t.tagId));

  for (const dup of duplicates) {
    for (const field of fillFields) {
      const current = updates[field] !== undefined ? updates[field] : primary[field];
      if ((current === null || current === undefined || current === '') && dup[field] !== null && dup[field] !== undefined && dup[field] !== '') {
        updates[field] = dup[field];
      }
    }
    const dupTags = await prisma.recordTag.findMany({ where: { recordType: 'company', recordId: dup.id }, select: { tagId: true } });
    for (const t of dupTags) {
      if (!existingTagIds.has(t.tagId)) {
        existingTagIds.add(t.tagId);
        await prisma.recordTag.create({ data: { tagId: t.tagId, recordType: 'company', recordId: primaryId } }).catch(() => {});
      }
    }
    await prisma.$transaction([
      prisma.contact.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.deal.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.quote.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.activity.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.task.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.note.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.attachment.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.email.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.calendarEvent.updateMany({ where: { organizationId: ctx.organizationId, companyId: dup.id }, data: { companyId: primaryId } }),
      prisma.lead.updateMany({ where: { organizationId: ctx.organizationId, convertedCompanyId: dup.id }, data: { convertedCompanyId: primaryId } }),
      prisma.company.update({
        where: { id: dup.id },
        data: { deletedAt: new Date(), description: `${dup.description ? `${dup.description}\n\n` : ''}[Merged into ${primary.companyNumber} on ${new Date().toISOString().slice(0, 10)}]` },
      }),
    ]);
  }
  if (Object.keys(updates).length > 0) await prisma.company.update({ where: { id: primaryId }, data: updates as Prisma.CompanyUncheckedUpdateInput });
  await writeAudit(actorFromCtx(ctx), { action: 'merge', module: 'companies', recordId: primaryId, recordLabel: `${primary.name} (${primary.companyNumber})`, after: { mergedIds: duplicateIds } });
  return getCompany(ctx, primaryId);
}
