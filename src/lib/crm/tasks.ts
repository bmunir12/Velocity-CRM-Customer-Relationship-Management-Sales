import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { emitDomainEvent } from '@/lib/events';
import { notifyUsers } from '@/lib/notifications';
import { addDays, fullName } from '@/lib/utils';
import type { taskSchema } from '@/lib/validation';
import { USER_BRIEF, normalizeOptional, pickDefined, assertMember, parseDateRange, dateWhere, buildPaginationMeta, sortOrder, assertRecordAccess } from './common';

type TaskInput = z.infer<typeof taskSchema>;
type TaskUpdateInput = Partial<TaskInput>;

const FIELDS = [
  'title', 'description', 'status', 'priority', 'dueDate', 'reminderAt', 'assignedToId', 'leadId', 'contactId', 'companyId', 'dealId',
  'recurrence', 'recurrenceUntil',
];

const LIST_INCLUDE = {
  assignedTo: { select: USER_BRIEF },
  createdBy: { select: USER_BRIEF },
  lead: { select: { id: true, firstName: true, lastName: true, leadNumber: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
  company: { select: { id: true, name: true } },
  deal: { select: { id: true, name: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskInclude;

async function buildWhere(ctx: AuthContext, url: URL, search: string | null): Promise<Prisma.TaskWhereInput> {
  const base: Prisma.TaskWhereInput = { organizationId: ctx.organizationId, deletedAt: null };
  const and: Prisma.TaskWhereInput[] = [];
  if (url.searchParams.get('deleted') === 'only') {
    base.deletedAt = { not: null };
  }
  if (search) {
    and.push({
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { lead: { firstName: { contains: search, mode: 'insensitive' } } },
        { lead: { lastName: { contains: search, mode: 'insensitive' } } },
        { contact: { firstName: { contains: search, mode: 'insensitive' } } },
        { contact: { lastName: { contains: search, mode: 'insensitive' } } },
        { deal: { name: { contains: search, mode: 'insensitive' } } },
        { company: { name: { contains: search, mode: 'insensitive' } } },
      ],
    });
  }
  const status = url.searchParams.get('status');
  if (status === 'open') and.push({ status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'WAITING'] } });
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
  if (due) and.push({ dueDate: due });
  if (url.searchParams.get('overdue') === 'true') and.push({ status: { notIn: ['COMPLETED', 'CANCELLED'] }, dueDate: { lt: new Date() } });
  if (url.searchParams.get('due') === 'today') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86_400_000);
    and.push({ dueDate: { gte: start, lt: end } });
  }
  return and.length > 0 ? { AND: [base, ...and] } : base;
}

export async function listTasks(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 25 });
  const where = await buildWhere(ctx, url, list.search);
  const sortField = list.sortBy && ['dueDate', 'priority', 'title', 'status', 'createdAt', 'updatedAt'].includes(list.sortBy) ? list.sortBy : 'dueDate';
  const orderBy: Prisma.TaskOrderByWithRelationInput[] = [{ [sortField]: list.sortBy ? sortOrder(list.sortDir) : 'asc' }, { createdAt: 'desc' }];
  const [total, rows] = await Promise.all([
    prisma.task.count({ where }),
    prisma.task.findMany({ where, include: LIST_INCLUDE, orderBy, skip: list.skip, take: list.pageSize }),
  ]);
  const openWhere: Prisma.TaskWhereInput = { organizationId: ctx.organizationId, deletedAt: null, status: { notIn: ['COMPLETED', 'CANCELLED'] } };
  const [all, overdue, dueToday, completed] = await Promise.all([
    prisma.task.count({ where: { organizationId: ctx.organizationId, deletedAt: null } }),
    prisma.task.count({ where: { ...openWhere, dueDate: { lt: startOfToday() } } }),
    prisma.task.count({ where: { ...openWhere, dueDate: { gte: startOfToday(), lt: addDays(startOfToday(), 1) } } }),
    prisma.task.count({ where: { organizationId: ctx.organizationId, deletedAt: null, status: 'COMPLETED' } }),
  ]);
  return { data: rows, meta: { ...buildPaginationMeta(total, list.page, list.pageSize), summary: { all, overdue, dueToday, completed } } };
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function getTask(ctx: AuthContext, id: string) {
  const task = await prisma.task.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: { ...LIST_INCLUDE, comments: { orderBy: { createdAt: 'asc' }, include: { user: { select: USER_BRIEF } } } },
  });
  if (!task) throw notFound('Task not found.');
  return task;
}

async function assertRefs(ctx: AuthContext, input: Partial<TaskInput>) {
  const out: Record<string, unknown> = {};
  const checks: Array<[keyof TaskInput, 'lead' | 'contact' | 'company' | 'deal']> = [
    ['leadId', 'lead'], ['contactId', 'contact'], ['companyId', 'company'], ['dealId', 'deal'],
  ];
  for (const [key, model] of checks) {
    const value = input[key] as string | null | undefined;
    if (value === undefined) continue;
    if (value) {
      const found = await (prisma as unknown as Record<string, { findFirst: (a: unknown) => Promise<unknown> }>)[model].findFirst({ where: { id: value, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!found) throw new ApiError(422, `The linked ${model} was not found.`, { [key]: `Select an existing ${model}.` });
    }
    out[key] = value ?? null;
  }
  return out;
}

export async function createTask(ctx: AuthContext, rawInput: TaskInput, opts: { silent?: boolean } = {}) {
  const input = normalizeOptional(rawInput as Record<string, unknown>) as TaskInput;
  input.title = rawInput.title;
  const refs = await assertRefs(ctx, rawInput);
  let assignedToId: string | null = ctx.user.id;
  if (rawInput.assignedToId !== undefined) assignedToId = await assertMember(ctx.organizationId, rawInput.assignedToId);
  const data = pickDefined(input, FIELDS.filter((f) => !['leadId', 'contactId', 'companyId', 'dealId', 'assignedToId'].includes(f))) as Prisma.TaskUncheckedCreateInput;

  const task = await prisma.task.create({
    data: {
      ...data,
      ...refs,
      organizationId: ctx.organizationId,
      assignedToId,
      createdById: ctx.user.id,
      status: rawInput.status ?? 'NOT_STARTED',
      priority: rawInput.priority ?? 'MEDIUM',
      recurrence: rawInput.recurrence ?? 'NONE',
    },
    include: LIST_INCLUDE,
  });
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'tasks', recordId: task.id, recordLabel: task.title, after: { priority: task.priority, dueDate: task.dueDate } });
  if (assignedToId && assignedToId !== ctx.user.id) {
    await notifyUsers(ctx.organizationId, [assignedToId], {
      type: 'task_assigned',
      title: `New task assigned: ${task.title}`,
      body: `${fullName(ctx.user.firstName, ctx.user.lastName)} assigned this task to you${task.dueDate ? ` — due ${task.dueDate.toISOString().slice(0, 10)}` : ''}.`,
      link: `/tasks?task=${task.id}`,
    });
  }
  if (!opts.silent) await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'task.created', entityType: 'task', recordId: task.id, actorId: ctx.user.id });
  return task;
}

export async function updateTask(ctx: AuthContext, id: string, rawInput: TaskUpdateInput) {
  const existing = await prisma.task.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Task not found.');
  if (existing.createdById !== ctx.user.id) assertRecordAccess(ctx, 'tasks', existing.assignedToId);

  const input = normalizeOptional(rawInput as Record<string, unknown>) as TaskUpdateInput;
  if (rawInput.title !== undefined) input.title = rawInput.title;
  const refs = await assertRefs(ctx, rawInput);
  const data: Record<string, unknown> = pickDefined(input, FIELDS.filter((f) => !['leadId', 'contactId', 'companyId', 'dealId', 'status'].includes(f)));
  Object.assign(data, refs);
  if (rawInput.assignedToId !== undefined) data.assignedToId = await assertMember(ctx.organizationId, rawInput.assignedToId);
  if (rawInput.status !== undefined) {
    data.status = rawInput.status;
    data.completedAt = rawInput.status === 'COMPLETED' ? new Date() : null;
  }

  await prisma.task.update({ where: { id }, data: data as Prisma.TaskUncheckedUpdateInput });
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'tasks', recordId: id, recordLabel: existing.title, before: { status: existing.status, priority: existing.priority }, after: { status: (data.status as string) ?? existing.status } });

  if (rawInput.status === 'COMPLETED' && existing.status !== 'COMPLETED') {
    await spawnNextRecurrence(ctx, { ...existing, dueDate: (data.dueDate as Date | null | undefined) ?? existing.dueDate, recurrence: (data.recurrence as string) ?? existing.recurrence, recurrenceUntil: (data.recurrenceUntil as Date | null | undefined) ?? existing.recurrenceUntil });
  }
  return getTask(ctx, id);
}

/** When a recurring task is completed, create the next occurrence until the recurrence end date. */
export async function spawnNextRecurrence(
  ctx: AuthContext,
  task: { id: string; title: string; description: string | null; priority: string; dueDate: Date | null; assignedToId: string | null; leadId: string | null; contactId: string | null; companyId: string | null; dealId: string | null; recurrence: string; recurrenceUntil: Date | null },
): Promise<string | null> {
  if (!['DAILY', 'WEEKLY', 'MONTHLY'].includes(task.recurrence)) return null;
  const base = task.dueDate ?? new Date();
  let next: Date;
  if (task.recurrence === 'DAILY') next = addDays(base, 1);
  else if (task.recurrence === 'WEEKLY') next = addDays(base, 7);
  else {
    next = new Date(base);
    next.setMonth(next.getMonth() + 1);
  }
  if (task.recurrenceUntil) {
    const until = new Date(task.recurrenceUntil);
    until.setHours(23, 59, 59, 999);
    if (next.getTime() > until.getTime()) return null;
  }
  const created = await prisma.task.create({
    data: {
      organizationId: ctx.organizationId,
      title: task.title,
      description: task.description,
      status: 'NOT_STARTED',
      priority: task.priority,
      dueDate: next,
      assignedToId: task.assignedToId,
      createdById: ctx.user.id,
      leadId: task.leadId,
      contactId: task.contactId,
      companyId: task.companyId,
      dealId: task.dealId,
      recurrence: task.recurrence,
      recurrenceUntil: task.recurrenceUntil,
    },
  });
  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'task.created', entityType: 'task', recordId: created.id, actorId: ctx.user.id, meta: { source: 'recurrence', previousTaskId: task.id } });
  return created.id;
}

export async function completeTask(ctx: AuthContext, id: string) {
  const existing = await prisma.task.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Task not found.');
  const updated = await prisma.task.update({ where: { id }, data: { status: 'COMPLETED', completedAt: new Date() }, include: LIST_INCLUDE });
  await writeAudit(actorFromCtx(ctx), { action: 'complete', module: 'tasks', recordId: id, recordLabel: existing.title });
  const nextId = existing.status !== 'COMPLETED' ? await spawnNextRecurrence(ctx, existing) : null;
  return { task: updated, nextTaskId: nextId };
}

export async function reopenTask(ctx: AuthContext, id: string) {
  const existing = await prisma.task.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Task not found.');
  const updated = await prisma.task.update({ where: { id }, data: { status: 'NOT_STARTED', completedAt: null }, include: LIST_INCLUDE });
  await writeAudit(actorFromCtx(ctx), { action: 'reopen', module: 'tasks', recordId: id, recordLabel: existing.title });
  return updated;
}

export async function deleteTask(ctx: AuthContext, id: string) {
  const existing = await prisma.task.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Task not found.');
  if (existing.createdById !== ctx.user.id) assertRecordAccess(ctx, 'tasks', existing.assignedToId);
  await prisma.task.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'tasks', recordId: id, recordLabel: existing.title });
  return { id, deleted: true };
}

export async function restoreTask(ctx: AuthContext, id: string) {
  const existing = await prisma.task.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: { not: null } } });
  if (!existing) throw notFound('Deleted task not found.');
  await prisma.task.update({ where: { id }, data: { deletedAt: null } });
  await writeAudit(actorFromCtx(ctx), { action: 'restore', module: 'tasks', recordId: id, recordLabel: existing.title });
  return getTask(ctx, id);
}

export async function bulkTasks(ctx: AuthContext, input: { ids: string[]; action: 'delete' | 'restore' | 'assign' | 'update' | 'complete'; ownerId?: string | null; fields?: Record<string, string | number | null> }) {
  const tasks = await prisma.task.findMany({
    where: { organizationId: ctx.organizationId, id: { in: input.ids }, ...(input.action === 'restore' ? { deletedAt: { not: null } } : { deletedAt: null }) },
  });
  let affected = 0;
  let skipped = input.ids.length - tasks.length;
  for (const t of tasks) {
    if (input.action === 'delete') await prisma.task.update({ where: { id: t.id }, data: { deletedAt: new Date() } });
    else if (input.action === 'restore') await prisma.task.update({ where: { id: t.id }, data: { deletedAt: null } });
    else if (input.action === 'assign') await prisma.task.update({ where: { id: t.id }, data: { assignedToId: await assertMember(ctx.organizationId, input.ownerId ?? null) } });
    else if (input.action === 'complete') {
      await prisma.task.update({ where: { id: t.id }, data: { status: 'COMPLETED', completedAt: new Date() } });
      if (t.status !== 'COMPLETED') await spawnNextRecurrence(ctx, t);
    } else if (input.action === 'update') {
      const allowed = ['status', 'priority'];
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.fields ?? {})) if (allowed.includes(k) && v !== null && v !== '') data[k] = String(v).toUpperCase();
      if (Object.keys(data).length === 0) {
        skipped += 1;
        continue;
      }
      if (data.status === 'COMPLETED') data.completedAt = new Date();
      await prisma.task.update({ where: { id: t.id }, data });
    }
    affected += 1;
  }
  await writeAudit(actorFromCtx(ctx), { action: `bulk_${input.action}`, module: 'tasks', after: { ids: input.ids, affected, skipped } });
  return { affected, skipped };
}

export async function addTaskComment(ctx: AuthContext, taskId: string, body: string) {
  const task = await prisma.task.findFirst({ where: { id: taskId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true, title: true, assignedToId: true, createdById: true } });
  if (!task) throw notFound('Task not found.');
  const comment = await prisma.taskComment.create({ data: { taskId, userId: ctx.user.id, body }, include: { user: { select: USER_BRIEF } } });
  // Notify the task's assignee/creator and any @mentioned members.
  const notifyIds = new Set<string>();
  if (task.assignedToId && task.assignedToId !== ctx.user.id) notifyIds.add(task.assignedToId);
  if (task.createdById && task.createdById !== ctx.user.id) notifyIds.add(task.createdById);
  const mentionNames = Array.from(body.matchAll(/@([\w.-]+)/g)).map((m) => m[1].toLowerCase());
  if (mentionNames.length > 0) {
    const members = await prisma.organizationMember.findMany({
      where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
    });
    for (const m of members) {
      if (m.userId === ctx.user.id) continue;
      const handles = [m.user.email.split('@')[0].toLowerCase(), m.user.firstName.toLowerCase(), `${m.user.firstName}${m.user.lastName}`.toLowerCase()];
      if (mentionNames.some((n) => handles.includes(n))) {
        notifyIds.add(m.userId);
        await notifyUsers(ctx.organizationId, [m.userId], { type: 'note_mention', title: `${fullName(ctx.user.firstName, ctx.user.lastName)} mentioned you on a task`, body: `${task.title}: ${body.slice(0, 200)}`, link: `/tasks?task=${taskId}` });
      }
    }
  }
  notifyIds.delete(ctx.user.id);
  await notifyUsers(ctx.organizationId, [...notifyIds], {
    type: 'task_assigned',
    title: `New comment on task: ${task.title}`,
    body: `${fullName(ctx.user.firstName, ctx.user.lastName)}: ${body.slice(0, 200)}`,
    link: `/tasks?task=${taskId}`,
  });
  return comment;
}

export async function deleteTaskComment(ctx: AuthContext, taskId: string, commentId: string) {
  const comment = await prisma.taskComment.findFirst({ where: { id: commentId, taskId, task: { organizationId: ctx.organizationId } } });
  if (!comment) throw notFound('Comment not found.');
  if (comment.userId !== ctx.user.id && !ctx.permissions.has('tasks.manage_all')) throw new ApiError(403, 'You can only delete your own comments.');
  await prisma.taskComment.delete({ where: { id: commentId } });
  return { id: commentId, deleted: true };
}
