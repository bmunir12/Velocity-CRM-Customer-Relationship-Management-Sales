import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { emitDomainEvent } from '@/lib/events';
import { notifyUsers } from '@/lib/notifications';
import { recomputeLeadScore } from '@/lib/scoring';
import { fullName } from '@/lib/utils';
import type { activitySchema } from '@/lib/validation';
import { USER_BRIEF, normalizeOptional, pickDefined, assertMember, parseDateRange, dateWhere, buildPaginationMeta, sortOrder, assertRecordAccess } from './common';

type ActivityInput = z.infer<typeof activitySchema>;
type ActivityUpdateInput = Partial<ActivityInput>;

const FIELDS = [
  'type', 'title', 'description', 'leadId', 'contactId', 'companyId', 'dealId', 'assignedToId', 'startAt', 'dueAt',
  'priority', 'status', 'reminderAt', 'outcome', 'durationMinutes', 'direction', 'callResult',
];

const LIST_INCLUDE = {
  assignedTo: { select: USER_BRIEF },
  lead: { select: { id: true, firstName: true, lastName: true, leadNumber: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
  company: { select: { id: true, name: true } },
  deal: { select: { id: true, name: true } },
} satisfies Prisma.ActivityInclude;

async function buildWhere(ctx: AuthContext, url: URL, search: string | null): Promise<Prisma.ActivityWhereInput> {
  const base: Prisma.ActivityWhereInput = { organizationId: ctx.organizationId };
  const and: Prisma.ActivityWhereInput[] = [];
  if (search) {
    and.push({
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { outcome: { contains: search, mode: 'insensitive' } },
        { lead: { firstName: { contains: search, mode: 'insensitive' } } },
        { lead: { lastName: { contains: search, mode: 'insensitive' } } },
        { contact: { firstName: { contains: search, mode: 'insensitive' } } },
        { contact: { lastName: { contains: search, mode: 'insensitive' } } },
        { company: { name: { contains: search, mode: 'insensitive' } } },
        { deal: { name: { contains: search, mode: 'insensitive' } } },
      ],
    });
  }
  const type = url.searchParams.get('type');
  if (type) and.push({ type: { in: type.split(',').filter(Boolean) } });
  const status = url.searchParams.get('status');
  if (status === 'open') and.push({ status: { in: ['PENDING', 'IN_PROGRESS'] } });
  else if (status) and.push({ status: { in: status.split(',').filter(Boolean) } });
  const priority = url.searchParams.get('priority');
  if (priority) and.push({ priority: { in: priority.split(',').filter(Boolean) } });
  const assignedToId = url.searchParams.get('assignedToId');
  if (assignedToId === 'me') and.push({ assignedToId: ctx.user.id });
  else if (assignedToId === 'unassigned') and.push({ assignedToId: null });
  else if (assignedToId) and.push({ assignedToId });
  for (const key of ['leadId', 'contactId', 'companyId', 'dealId'] as const) {
    const v = url.searchParams.get(key);
    if (v) and.push({ [key]: v });
  }
  const range = parseDateRange(url);
  const due = dateWhere(range);
  if (due) and.push({ OR: [{ dueAt: due }, { AND: [{ dueAt: null }, { startAt: due }] }, { AND: [{ dueAt: null }, { startAt: null }, { createdAt: due }] }] });
  const overdue = url.searchParams.get('overdue');
  if (overdue === 'true') and.push({ status: { in: ['PENDING', 'IN_PROGRESS'] }, dueAt: { lt: new Date() } });
  return and.length > 0 ? { AND: [base, ...and] } : base;
}

export async function listActivities(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 20 });
  const where = await buildWhere(ctx, url, list.search);
  const sortField = list.sortBy === 'dueAt' ? 'dueAt' : list.sortBy === 'type' ? 'type' : list.sortBy === 'status' ? 'status' : 'createdAt';
  const [total, rows, counts] = await Promise.all([
    prisma.activity.count({ where }),
    prisma.activity.findMany({ where, include: LIST_INCLUDE, orderBy: [{ [sortField]: sortField === 'dueAt' ? list.sortDir : sortOrder(list.sortDir) }, { createdAt: 'desc' }], skip: list.skip, take: list.pageSize }),
    prisma.activity.groupBy({ by: ['type'], where: { organizationId: ctx.organizationId, status: { in: ['PENDING', 'IN_PROGRESS'] } }, _count: { _all: true } }),
  ]);
  const typeCounts: Record<string, number> = {};
  for (const c of counts) typeCounts[c.type] = c._count._all;
  return { data: rows, meta: { ...buildPaginationMeta(total, list.page, list.pageSize), typeCounts } };
}

export async function getActivity(ctx: AuthContext, id: string) {
  const activity = await prisma.activity.findFirst({ where: { id, organizationId: ctx.organizationId }, include: LIST_INCLUDE });
  if (!activity) throw notFound('Activity not found.');
  return activity;
}

async function assertRefs(ctx: AuthContext, input: Partial<ActivityInput>) {
  const out: Record<string, unknown> = {};
  const checks: Array<[keyof ActivityInput, 'lead' | 'contact' | 'company' | 'deal']> = [
    ['leadId', 'lead'], ['contactId', 'contact'], ['companyId', 'company'], ['dealId', 'deal'],
  ];
  for (const [key, model] of checks) {
    const value = input[key] as string | null | undefined;
    if (value === undefined) continue;
    if (value) {
      const found = await (prisma as unknown as Record<string, { findFirst: (a: unknown) => Promise<unknown> }>)[model].findFirst({ where: { id: value, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!found) throw new (await import('@/lib/api')).ApiError(422, `The linked ${model} was not found.`, { [key]: `Select an existing ${model}.` });
    }
    out[key] = value ?? null;
  }
  return out;
}

export async function createActivity(ctx: AuthContext, rawInput: ActivityInput) {
  const input = normalizeOptional(rawInput as Record<string, unknown>) as ActivityInput;
  // type is required and must not be nulled by normalizeOptional
  input.type = rawInput.type;
  input.title = rawInput.title;
  const refs = await assertRefs(ctx, rawInput);
  let assignedToId: string | null = ctx.user.id;
  if (rawInput.assignedToId !== undefined) assignedToId = await assertMember(ctx.organizationId, rawInput.assignedToId);

  const data = pickDefined(input, FIELDS.filter((f) => !['leadId', 'contactId', 'companyId', 'dealId', 'assignedToId'].includes(f))) as Prisma.ActivityUncheckedCreateInput;
  const activity = await prisma.activity.create({
    data: {
      ...data,
      ...refs,
      organizationId: ctx.organizationId,
      assignedToId,
      createdById: ctx.user.id,
      priority: rawInput.priority ?? 'MEDIUM',
      status: rawInput.status ?? 'PENDING',
    },
    include: LIST_INCLUDE,
  });
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'activities', recordId: activity.id, recordLabel: activity.title, after: { type: activity.type, status: activity.status } });

  if (assignedToId && assignedToId !== ctx.user.id) {
    await notifyUsers(ctx.organizationId, [assignedToId], {
      type: 'system',
      title: `New ${activity.type.toLowerCase().replace('_', ' ')} assigned: ${activity.title}`,
      body: `${fullName(ctx.user.firstName, ctx.user.lastName)} assigned this activity to you${activity.dueAt ? ` — due ${activity.dueAt.toISOString().slice(0, 10)}` : ''}.`,
      link: activity.leadId ? `/leads/${activity.leadId}` : activity.dealId ? `/deals/${activity.dealId}` : `/activities?activity=${activity.id}`,
    });
  }
  if (rawInput.leadId) await recomputeLeadScore(ctx.organizationId, rawInput.leadId);
  return activity;
}

export async function updateActivity(ctx: AuthContext, id: string, rawInput: ActivityUpdateInput) {
  const existing = await prisma.activity.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!existing) throw notFound('Activity not found.');
  if (existing.assignedToId && existing.assignedToId !== ctx.user.id) assertRecordAccess(ctx, 'activities', existing.assignedToId);

  const input = normalizeOptional(rawInput as Record<string, unknown>) as ActivityUpdateInput;
  if (rawInput.type !== undefined) input.type = rawInput.type;
  if (rawInput.title !== undefined) input.title = rawInput.title;
  const refs = await assertRefs(ctx, rawInput);
  const data: Record<string, unknown> = pickDefined(input, FIELDS.filter((f) => !['leadId', 'contactId', 'companyId', 'dealId'].includes(f)));
  Object.assign(data, refs);
  if (rawInput.assignedToId !== undefined) data.assignedToId = await assertMember(ctx.organizationId, rawInput.assignedToId);

  await prisma.activity.update({ where: { id }, data: data as Prisma.ActivityUncheckedUpdateInput });
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'activities', recordId: id, recordLabel: existing.title, before: { status: existing.status, type: existing.type }, after: { status: (data.status as string) ?? existing.status } });
  if (existing.leadId) await recomputeLeadScore(ctx.organizationId, existing.leadId);
  return getActivity(ctx, id);
}

export async function completeActivity(ctx: AuthContext, id: string, input: { outcome?: string | null; durationMinutes?: number | null; callResult?: string | null } = {}) {
  const existing = await prisma.activity.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!existing) throw notFound('Activity not found.');
  const updated = await prisma.activity.update({
    where: { id },
    data: {
      status: 'COMPLETED',
      completedAt: new Date(),
      outcome: input.outcome ?? existing.outcome,
      durationMinutes: input.durationMinutes ?? existing.durationMinutes,
      callResult: input.callResult ?? existing.callResult,
    },
    include: LIST_INCLUDE,
  });
  await writeAudit(actorFromCtx(ctx), { action: 'complete', module: 'activities', recordId: id, recordLabel: existing.title });
  if (existing.leadId) await recomputeLeadScore(ctx.organizationId, existing.leadId);
  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'activity.completed', entityType: 'activity', recordId: id, actorId: ctx.user.id });
  return updated;
}

export async function reopenActivity(ctx: AuthContext, id: string) {
  const existing = await prisma.activity.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!existing) throw notFound('Activity not found.');
  const updated = await prisma.activity.update({ where: { id }, data: { status: 'PENDING', completedAt: null }, include: LIST_INCLUDE });
  await writeAudit(actorFromCtx(ctx), { action: 'reopen', module: 'activities', recordId: id, recordLabel: existing.title });
  if (existing.leadId) await recomputeLeadScore(ctx.organizationId, existing.leadId);
  return updated;
}

export async function deleteActivity(ctx: AuthContext, id: string) {
  const existing = await prisma.activity.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!existing) throw notFound('Activity not found.');
  await prisma.activity.delete({ where: { id } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'activities', recordId: id, recordLabel: existing.title });
  if (existing.leadId) await recomputeLeadScore(ctx.organizationId, existing.leadId);
  return { id, deleted: true };
}
