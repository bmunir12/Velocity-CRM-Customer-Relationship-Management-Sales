import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, diffFields, actorFromCtx } from '@/lib/audit';
import { nextNumber } from '@/lib/numbering';
import { attachTags, setRecordTags, attachCustomFields, saveCustomFieldValues, validateRequiredCustomFields } from '@/lib/records';
import { emitDomainEvent } from '@/lib/events';
import { notifyUsers } from '@/lib/notifications';
import { changeDealStageCore } from '@/lib/deal-stage';
import { round2 } from '@/lib/utils';
import type { dealSchema } from '@/lib/validation';
import {
  USER_BRIEF, normalizeOptional, pickDefined, assertRecordAccess, assertMember, parseDateRange, dateWhere,
  buildPaginationMeta, sortOrder, tagRecordIds,
} from './common';

type DealInput = z.infer<typeof dealSchema>;
type DealUpdateInput = Partial<DealInput>;

const FIELDS = [
  'name', 'leadId', 'contactId', 'companyId', 'ownerId', 'pipelineId', 'stageId', 'value', 'currency', 'probability',
  'expectedCloseDate', 'source', 'type', 'priority', 'description',
];
const SORT_FIELDS: Record<string, string> = {
  createdAt: 'createdAt', updatedAt: 'updatedAt', name: 'name', value: 'value', expectedCloseDate: 'expectedCloseDate',
  probability: 'probability', priority: 'priority', dealNumber: 'dealNumber', stage: 'stageId', owner: 'ownerId',
};

const LIST_INCLUDE = {
  owner: { select: USER_BRIEF },
  company: { select: { id: true, name: true } },
  contact: { select: { id: true, firstName: true, lastName: true, email: true } },
  pipeline: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true, color: true, probability: true, isWon: true, isLost: true } },
} satisfies Prisma.DealInclude;

const DETAIL_INCLUDE = {
  owner: { select: USER_BRIEF },
  createdBy: { select: USER_BRIEF },
  company: { select: { id: true, name: true, industry: true, website: true } },
  contact: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, jobTitle: true } },
  lead: { select: { id: true, leadNumber: true, firstName: true, lastName: true } },
  pipeline: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true, color: true, probability: true, isWon: true, isLost: true, position: true } },
  products: { include: { product: { select: { id: true, name: true, sku: true, unitPrice: true, taxRate: true, currency: true } } } },
  quotes: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, quoteNumber: true, title: true, status: true, grandTotal: true, currency: true, validUntil: true } },
  stageHistory: {
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      fromStage: { select: { id: true, name: true, color: true } },
      toStage: { select: { id: true, name: true, color: true } },
      changedBy: { select: USER_BRIEF },
    },
  },
} satisfies Prisma.DealInclude;

async function buildWhere(ctx: AuthContext, url: URL, search: string | null): Promise<Prisma.DealWhereInput> {
  const base: Prisma.DealWhereInput = { organizationId: ctx.organizationId };
  const deleted = url.searchParams.get('deleted');
  if (deleted === 'only') base.deletedAt = { not: null };
  else if (deleted !== 'true') base.deletedAt = null;

  const and: Prisma.DealWhereInput[] = [];
  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { dealNumber: { contains: search, mode: 'insensitive' } },
        { company: { name: { contains: search, mode: 'insensitive' } } },
        { contact: { firstName: { contains: search, mode: 'insensitive' } } },
        { contact: { lastName: { contains: search, mode: 'insensitive' } } },
        { contact: { email: { contains: search, mode: 'insensitive' } } },
      ],
    });
  }
  const pipelineId = url.searchParams.get('pipelineId');
  if (pipelineId) and.push({ pipelineId });
  const stageId = url.searchParams.get('stageId');
  if (stageId) and.push({ stageId });
  const ownerId = url.searchParams.get('ownerId');
  if (ownerId === 'unassigned') and.push({ ownerId: null });
  else if (ownerId === 'me') and.push({ ownerId: ctx.user.id });
  else if (ownerId) and.push({ ownerId });
  const companyId = url.searchParams.get('companyId');
  if (companyId) and.push({ companyId });
  const status = url.searchParams.get('status');
  if (status === 'open') and.push({ stage: { isWon: false, isLost: false } });
  else if (status === 'won') and.push({ stage: { isWon: true } });
  else if (status === 'lost') and.push({ stage: { isLost: true } });
  const priority = url.searchParams.get('priority');
  if (priority) and.push({ priority: { in: priority.split(',') } });
  const source = url.searchParams.get('source');
  if (source) and.push({ source });
  const range = parseDateRange(url);
  const created = dateWhere(range);
  if (created) and.push({ createdAt: created });
  const closeFrom = url.searchParams.get('closeFrom');
  const closeTo = url.searchParams.get('closeTo');
  if (closeFrom || closeTo) {
    and.push({
      expectedCloseDate: {
        ...(closeFrom ? { gte: new Date(closeFrom) } : {}),
        ...(closeTo ? { lte: new Date(`${closeTo}T23:59:59.999Z`) } : {}),
      },
    });
  }
  const minValue = url.searchParams.get('minValue');
  if (minValue && Number.isFinite(Number(minValue))) and.push({ value: { gte: Number(minValue) } });
  const tag = url.searchParams.get('tag');
  if (tag) {
    const ids = (await tagRecordIds(ctx.organizationId, tag, 'deal')).map((t) => t.recordId);
    and.push({ id: { in: ids } });
  }
  return and.length > 0 ? { AND: [base, ...and] } : base;
}

export async function listDeals(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 20 });
  const where = await buildWhere(ctx, url, list.search);
  const sortField = list.sortBy && SORT_FIELDS[list.sortBy] ? SORT_FIELDS[list.sortBy] : 'createdAt';
  const orderBy: Prisma.DealOrderByWithRelationInput[] = [{ [sortField]: sortOrder(list.sortDir) }];
  if (sortField !== 'createdAt') orderBy.push({ createdAt: 'desc' });

  const [total, rows] = await Promise.all([
    prisma.deal.count({ where }),
    prisma.deal.findMany({ where, include: LIST_INCLUDE, orderBy, skip: list.skip, take: list.pageSize }),
  ]);
  const withTags = await attachTags(ctx.organizationId, 'deal', rows);
  const data = await attachCustomFields(ctx.organizationId, 'DEAL', withTags);

  const baseWhere = await buildWhere(ctx, new URL(url.origin + url.pathname + '?' + (() => { const p = new URLSearchParams(url.searchParams); for (const k of ['status', 'stageId', 'q', 'page', 'pageSize', 'tag']) p.delete(k); return p.toString(); })()), null);
  const agg = await prisma.deal.aggregate({ where: baseWhere, _sum: { value: true }, _count: { _all: true } });
  return {
    data,
    meta: { ...buildPaginationMeta(total, list.page, list.pageSize), summary: { count: agg._count._all, totalValue: round2(agg._sum.value ?? 0) } },
  };
}

export async function getDeal(ctx: AuthContext, id: string, opts: { includeDeleted?: boolean } = {}) {
  const deal = await prisma.deal.findFirst({
    where: { id, organizationId: ctx.organizationId, ...(opts.includeDeleted ? {} : { deletedAt: null }) },
    include: DETAIL_INCLUDE,
  });
  if (!deal) throw notFound('Deal not found.');
  const [withTags] = await attachTags(ctx.organizationId, 'deal', [deal]);
  const [withFields] = await attachCustomFields(ctx.organizationId, 'DEAL', [withTags]);
  return withFields;
}

async function resolvePipelineStage(organizationId: string, pipelineId?: string | null, stageId?: string | null) {
  let pipeline = null;
  let stage = null;
  if (stageId) {
    stage = await prisma.pipelineStage.findUnique({ where: { id: stageId }, include: { pipeline: true } });
    if (!stage || stage.pipeline.organizationId !== organizationId) {
      throw new ApiError(422, 'The selected stage was not found.', { stageId: 'Select a valid stage.' });
    }
    if (pipelineId && stage.pipelineId !== pipelineId) {
      throw new ApiError(422, 'The selected stage does not belong to the selected pipeline.', { stageId: 'Choose a stage in this pipeline.' });
    }
    pipeline = stage.pipeline;
  }
  if (!pipeline) {
    if (pipelineId) {
      pipeline = await prisma.pipeline.findFirst({ where: { id: pipelineId, organizationId } });
      if (!pipeline) throw new ApiError(422, 'The selected pipeline was not found.', { pipelineId: 'Select a valid pipeline.' });
    } else {
      pipeline = await prisma.pipeline.findFirst({ where: { organizationId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
    }
    if (!pipeline) throw new ApiError(422, 'No sales pipeline exists yet. Create a pipeline in Settings → Pipelines.', { pipelineId: 'No pipeline found.' });
    stage = await prisma.pipelineStage.findFirst({ where: { pipelineId: pipeline.id }, orderBy: { position: 'asc' } });
    if (!stage) throw new ApiError(422, 'The selected pipeline has no stages yet.', { pipelineId: 'Add at least one stage to the pipeline.' });
  }
  if (!pipeline || !stage) throw new ApiError(422, 'No sales pipeline stage could be resolved.');
  return { pipeline, stage };
}

async function assertDealRefs(ctx: AuthContext, input: { contactId?: string | null; companyId?: string | null; leadId?: string | null }) {
  const out: Record<string, string | null> = {};
  if (input.contactId !== undefined) {
    if (input.contactId) {
      const c = await prisma.contact.findFirst({ where: { id: input.contactId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!c) throw new ApiError(422, 'The selected contact was not found.', { contactId: 'Select an existing contact.' });
    }
    out.contactId = input.contactId ?? null;
  }
  if (input.companyId !== undefined) {
    if (input.companyId) {
      const c = await prisma.company.findFirst({ where: { id: input.companyId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!c) throw new ApiError(422, 'The selected company was not found.', { companyId: 'Select an existing company.' });
    }
    out.companyId = input.companyId ?? null;
  }
  if (input.leadId !== undefined) {
    if (input.leadId) {
      const l = await prisma.lead.findFirst({ where: { id: input.leadId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!l) throw new ApiError(422, 'The selected lead was not found.', { leadId: 'Select an existing lead.' });
    }
    out.leadId = input.leadId ?? null;
  }
  return out;
}

function parsePriority(value: string | null | undefined): string | null {
  if (!value) return null;
  const upper = value.toString().trim().toUpperCase();
  return ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(upper) ? upper : null;
}

export async function createDeal(ctx: AuthContext, rawInput: DealInput) {
  const input = normalizeOptional(rawInput);
  await validateRequiredCustomFields(ctx.organizationId, 'DEAL', input.customFields);
  const { pipeline, stage } = await resolvePipelineStage(ctx.organizationId, rawInput.pipelineId, rawInput.stageId);
  const refs = await assertDealRefs(ctx, { contactId: rawInput.contactId, companyId: rawInput.companyId, leadId: rawInput.leadId });
  let ownerId: string | null = ctx.user.id;
  if (rawInput.ownerId !== undefined) ownerId = await assertMember(ctx.organizationId, rawInput.ownerId);

  const data = pickDefined(input, FIELDS.filter((f) => !['pipelineId', 'stageId', 'priority'].includes(f))) as Prisma.DealUncheckedCreateInput;
  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { currency: true } });
  const dealNumber = await nextNumber(ctx.organizationId, 'deal', 'DL');
  const now = new Date();

  const { deal } = await prisma.$transaction(async (tx) => {
    const created = await tx.deal.create({
      data: {
        ...data,
        ...refs,
        organizationId: ctx.organizationId,
        dealNumber,
        pipelineId: pipeline.id,
        stageId: stage.id,
        ownerId,
        value: input.value ?? 0,
        currency: input.currency || org?.currency || 'USD',
        probability: rawInput.probability !== undefined ? rawInput.probability : stage.probability,
        priority: parsePriority(rawInput.priority) ?? 'MEDIUM',
        wonAt: stage.isWon ? now : null,
        lostAt: stage.isLost ? now : null,
        createdById: ctx.user.id,
      },
    });
    const h = await tx.dealStageHistory.create({
      data: { dealId: created.id, toStageId: stage.id, toProbability: stage.probability, changedById: ctx.user.id, note: 'Deal created' },
    });
    return { deal: created, history: h };
  });

  await setRecordTags(ctx.organizationId, 'deal', deal.id, input.tags);
  await saveCustomFieldValues(ctx.organizationId, 'DEAL', deal.id, input.customFields);
  if (rawInput.products) await saveDealProducts(ctx, deal.id, rawInput.products);

  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'deals', recordId: deal.id, recordLabel: `${deal.name} (${deal.dealNumber})`, after: { ...data, stage: stage.name, value: deal.value } });

  if (ownerId && ownerId !== ctx.user.id) {
    await notifyUsers(ctx.organizationId, [ownerId], {
      type: 'deal_assigned',
      title: `New deal assigned to you: ${deal.name}`,
      body: `${ctx.user.firstName} ${ctx.user.lastName} assigned this deal to you.`,
      link: `/deals/${deal.id}`,
    });
  }

  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.created', entityType: 'deal', recordId: deal.id, actorId: ctx.user.id });
  if (ownerId && ownerId !== ctx.user.id) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.updated', entityType: 'deal', recordId: deal.id, actorId: ctx.user.id, meta: { assigned: true, from: null, to: ownerId } });
  }
  if (stage.isWon) await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.won', entityType: 'deal', recordId: deal.id, actorId: ctx.user.id });
  if (stage.isLost) await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.lost', entityType: 'deal', recordId: deal.id, actorId: ctx.user.id });
  return getDeal(ctx, deal.id);
}

async function saveDealProducts(ctx: AuthContext, dealId: string, products: Array<{ productId: string; quantity: number; unitPrice: number; discountPercent?: number; taxRate?: number }>): Promise<void> {
  const productIds = products.map((p) => p.productId);
  const valid = await prisma.product.findMany({ where: { organizationId: ctx.organizationId, id: { in: productIds }, deletedAt: null }, select: { id: true } });
  const validIds = new Set(valid.map((v) => v.id));
  for (const p of products) {
    if (!validIds.has(p.productId)) throw new ApiError(422, 'One or more selected products were not found.', { products: 'Select products from your catalog.' });
  }
  await prisma.$transaction([
    prisma.dealProduct.deleteMany({ where: { dealId } }),
    ...products.map((p) =>
      prisma.dealProduct.create({
        data: { dealId, productId: p.productId, quantity: p.quantity, unitPrice: p.unitPrice, discountPercent: p.discountPercent ?? 0, taxRate: p.taxRate ?? 0 },
      }),
    ),
  ]);
}

export async function updateDeal(ctx: AuthContext, id: string, rawInput: DealUpdateInput) {
  const existing = await prisma.deal.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null }, include: { stage: true } });
  if (!existing) throw notFound('Deal not found.');
  assertRecordAccess(ctx, 'deals', existing.ownerId);

  const input = normalizeOptional(rawInput as Record<string, unknown>) as DealUpdateInput;
  const data: Record<string, unknown> = pickDefined(input, FIELDS.filter((f) => !['pipelineId', 'stageId', 'priority'].includes(f)));
  if (input.priority !== undefined) {
    const p = parsePriority(input.priority);
    if (!p) throw new ApiError(422, 'Select a valid priority.', { priority: 'Invalid priority.' });
    data.priority = p;
  }
  Object.assign(data, await assertDealRefs(ctx, { contactId: rawInput.contactId, companyId: rawInput.companyId, leadId: rawInput.leadId }));

  let newOwnerId: string | null | undefined;
  if (rawInput.ownerId !== undefined) {
    newOwnerId = await assertMember(ctx.organizationId, rawInput.ownerId);
    data.ownerId = newOwnerId;
  }

  // Pipeline/stage change via update
  let stageChange: Awaited<ReturnType<typeof changeDealStageCore>> | null = null;
  if (rawInput.stageId !== undefined || rawInput.pipelineId !== undefined) {
    const { pipeline, stage } = await resolvePipelineStage(ctx.organizationId, rawInput.pipelineId, rawInput.stageId);
    if (pipeline.id !== existing.pipelineId || stage.id !== existing.stageId) {
      stageChange = await changeDealStageCore({ organizationId: ctx.organizationId, dealId: id, stageId: stage.id, actorId: ctx.user.id, value: rawInput.value ?? undefined, db: undefined });
      delete data.stageId;
      if (rawInput.value === undefined) delete data.value;
      if (pipeline.id !== existing.pipelineId) {
        data.pipelineId = pipeline.id;
        data.probability = stage.probability;
        data.wonAt = stage.isWon ? new Date() : null;
        data.lostAt = stage.isLost ? new Date() : null;
      }
    }
  }

  if (Object.keys(data).length > 0) {
    await prisma.deal.update({ where: { id }, data: data as Prisma.DealUncheckedUpdateInput });
  } else if (stageChange) {
    // stage change already persisted
  }
  if (rawInput.products !== undefined) await saveDealProducts(ctx, id, rawInput.products ?? []);
  if (input.tags !== undefined) await setRecordTags(ctx.organizationId, 'deal', id, input.tags);
  if (input.customFields !== undefined) await saveCustomFieldValues(ctx.organizationId, 'DEAL', id, input.customFields);

  const after = await prisma.deal.findUnique({ where: { id } });
  const diff = after ? diffFields(existing as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>) : null;
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'deals', recordId: id, recordLabel: `${existing.name} (${existing.dealNumber})`, before: diff?.before, after: diff?.after });

  const ownerChanged = newOwnerId !== undefined && newOwnerId !== existing.ownerId;
  if (ownerChanged && newOwnerId) {
    await notifyUsers(ctx.organizationId, [newOwnerId], {
      type: 'deal_assigned',
      title: `Deal assigned to you: ${existing.name}`,
      body: `${ctx.user.firstName} ${ctx.user.lastName} assigned this deal to you.`,
      link: `/deals/${id}`,
    });
  }
  if (stageChange?.changed) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.stage_changed', entityType: 'deal', recordId: id, actorId: ctx.user.id, meta: { fromStageId: stageChange.previousStage.id, toStageId: stageChange.newStage.id } });
    if (stageChange.newStage.isWon && !stageChange.previousStage.isWon) await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.won', entityType: 'deal', recordId: id, actorId: ctx.user.id });
    if (stageChange.newStage.isLost && !stageChange.previousStage.isLost) await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.lost', entityType: 'deal', recordId: id, actorId: ctx.user.id });
  }
  if (ownerChanged) {
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.updated', entityType: 'deal', recordId: id, actorId: ctx.user.id, meta: { assigned: true, from: existing.ownerId, to: newOwnerId } });
  }
  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.updated', entityType: 'deal', recordId: id, actorId: ctx.user.id });
  return getDeal(ctx, id);
}

export async function moveDealStage(ctx: AuthContext, id: string, input: { stageId: string; note?: string | null; lostReason?: string | null; value?: number | null }) {
  const existing = await prisma.deal.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Deal not found.');
  assertRecordAccess(ctx, 'deals', existing.ownerId);

  const result = await changeDealStageCore({
    organizationId: ctx.organizationId,
    dealId: id,
    stageId: input.stageId,
    actorId: ctx.user.id,
    note: input.note ?? null,
    lostReason: input.lostReason ?? null,
    value: input.value ?? null,
  });

  if (result.changed) {
    await writeAudit(actorFromCtx(ctx), {
      action: 'stage_change',
      module: 'deals',
      recordId: id,
      recordLabel: `${existing.name} (${existing.dealNumber})`,
      before: { stage: result.previousStage.name, probability: result.previousStage.probability },
      after: { stage: result.newStage.name, probability: result.newStage.probability },
    });
    const wasWon = result.previousStage.isWon;
    const wasLost = result.previousStage.isLost;
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.stage_changed', entityType: 'deal', recordId: id, actorId: ctx.user.id, meta: { fromStageId: result.previousStage.id, toStageId: result.newStage.id, from: result.previousStage.name, to: result.newStage.name } });
    if (result.newStage.isWon && !wasWon) {
      await notifyUsers(ctx.organizationId, [result.deal.ownerId], {
        type: 'deal_won',
        title: `Deal won: ${result.deal.name}`,
        body: `Congratulations! ${result.deal.name} was marked as won.`,
        link: `/deals/${id}`,
      });
      await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.won', entityType: 'deal', recordId: id, actorId: ctx.user.id });
    }
    if (result.newStage.isLost && !wasLost) {
      await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.lost', entityType: 'deal', recordId: id, actorId: ctx.user.id, meta: { lostReason: input.lostReason ?? '' } });
    }
    await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'deal.updated', entityType: 'deal', recordId: id, actorId: ctx.user.id });
  }

  return { deal: await getDeal(ctx, id), changed: result.changed };
}

export async function deleteDeal(ctx: AuthContext, id: string) {
  const existing = await prisma.deal.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Deal not found.');
  assertRecordAccess(ctx, 'deals', existing.ownerId);
  await prisma.deal.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'deals', recordId: id, recordLabel: `${existing.name} (${existing.dealNumber})` });
  return { id, deleted: true };
}

export async function restoreDeal(ctx: AuthContext, id: string) {
  const existing = await prisma.deal.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: { not: null } } });
  if (!existing) throw notFound('Deleted deal not found.');
  await prisma.deal.update({ where: { id }, data: { deletedAt: null } });
  await writeAudit(actorFromCtx(ctx), { action: 'restore', module: 'deals', recordId: id, recordLabel: `${existing.name} (${existing.dealNumber})` });
  return getDeal(ctx, id);
}

export async function duplicateDeal(ctx: AuthContext, id: string) {
  const source = await prisma.deal.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null }, include: { products: true } });
  if (!source) throw notFound('Deal not found.');
  const stage = await prisma.pipelineStage.findFirst({ where: { pipelineId: source.pipelineId }, orderBy: { position: 'asc' } });
  if (!stage) throw new ApiError(422, 'The pipeline has no stages.');
  const dealNumber = await nextNumber(ctx.organizationId, 'deal', 'DL');
  const copy = await prisma.$transaction(async (tx) => {
    const created = await tx.deal.create({
      data: {
        organizationId: ctx.organizationId,
        dealNumber,
        name: `${source.name} (copy)`,
        leadId: null,
        contactId: source.contactId,
        companyId: source.companyId,
        ownerId: ctx.user.id,
        pipelineId: source.pipelineId,
        stageId: stage.id,
        value: source.value,
        currency: source.currency,
        probability: stage.probability,
        expectedCloseDate: source.expectedCloseDate,
        source: source.source,
        type: source.type,
        priority: source.priority,
        description: source.description,
        wonAt: stage.isWon ? new Date() : null,
        lostAt: stage.isLost ? new Date() : null,
        createdById: ctx.user.id,
      },
    });
    await tx.dealStageHistory.create({ data: { dealId: created.id, toStageId: stage.id, toProbability: stage.probability, changedById: ctx.user.id, note: `Duplicated from ${source.dealNumber}` } });
    for (const p of source.products) {
      await tx.dealProduct.create({ data: { dealId: created.id, productId: p.productId, quantity: p.quantity, unitPrice: p.unitPrice, discountPercent: p.discountPercent, taxRate: p.taxRate } });
    }
    return created;
  });
  await writeAudit(actorFromCtx(ctx), { action: 'duplicate', module: 'deals', recordId: copy.id, recordLabel: `${copy.name} (${copy.dealNumber})`, after: { sourceId: source.id } });
  return getDeal(ctx, copy.id);
}

export async function bulkDeals(
  ctx: AuthContext,
  input: { ids: string[]; action: 'delete' | 'restore' | 'assign' | 'update' | 'add_tag'; ownerId?: string | null; tag?: string | null; fields?: Record<string, string | number | null> },
) {
  const deals = await prisma.deal.findMany({
    where: { organizationId: ctx.organizationId, id: { in: input.ids }, ...(input.action === 'restore' ? { deletedAt: { not: null } } : { deletedAt: null }) },
  });
  let affected = 0;
  let skipped = input.ids.length - deals.length;
  for (const d of deals) {
    try {
      if (input.action !== 'restore') assertRecordAccess(ctx, 'deals', d.ownerId);
    } catch {
      skipped += 1;
      continue;
    }
    if (input.action === 'delete') await prisma.deal.update({ where: { id: d.id }, data: { deletedAt: new Date() } });
    else if (input.action === 'restore') await prisma.deal.update({ where: { id: d.id }, data: { deletedAt: null } });
    else if (input.action === 'assign') await prisma.deal.update({ where: { id: d.id }, data: { ownerId: await assertMember(ctx.organizationId, input.ownerId ?? null) } });
    else if (input.action === 'update') {
      const allowed = ['priority', 'source', 'type'];
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.fields ?? {})) {
        if (!allowed.includes(k) || v === null || v === '') continue;
        data[k] = k === 'priority' ? parsePriority(String(v)) : v;
        if (data[k] === null) delete data[k];
      }
      if (Object.keys(data).length === 0) {
        skipped += 1;
        continue;
      }
      await prisma.deal.update({ where: { id: d.id }, data });
    } else if (input.action === 'add_tag') {
      const tag = input.tag?.trim();
      if (!tag) {
        skipped += 1;
        continue;
      }
      const tagRow = await prisma.tag.upsert({ where: { organizationId_name: { organizationId: ctx.organizationId, name: tag } }, update: {}, create: { organizationId: ctx.organizationId, name: tag, color: '#7657F6' } });
      await prisma.recordTag.upsert({ where: { tagId_recordType_recordId: { tagId: tagRow.id, recordType: 'deal', recordId: d.id } }, update: {}, create: { tagId: tagRow.id, recordType: 'deal', recordId: d.id } });
    }
    affected += 1;
  }
  await writeAudit(actorFromCtx(ctx), { action: `bulk_${input.action}`, module: 'deals', after: { ids: input.ids, affected, skipped } });
  return { affected, skipped };
}
