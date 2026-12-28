import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { addDays, addMonths, addWeeks } from 'date-fns';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { notifyUsers } from '@/lib/notifications';
import { fullName } from '@/lib/utils';
import type { eventSchema } from '@/lib/validation';
import { USER_BRIEF, normalizeOptional, pickDefined } from './common';

type EventInput = z.infer<typeof eventSchema>;
type EventUpdateInput = Partial<EventInput>;

const FIELDS = ['title', 'description', 'type', 'startAt', 'endAt', 'allDay', 'location', 'meetingUrl', 'recurrence', 'recurrenceUntil', 'notes', 'outcome', 'leadId', 'contactId', 'companyId', 'dealId'];

const LIST_INCLUDE = {
  owner: { select: USER_BRIEF },
  attendees: { include: { user: { select: USER_BRIEF } } },
  lead: { select: { id: true, firstName: true, lastName: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
  company: { select: { id: true, name: true } },
  deal: { select: { id: true, name: true } },
} satisfies Prisma.CalendarEventInclude;

/**
 * Expand recurring events into occurrences that overlap [from, to].
 * Recurrence never mutates stored rows — occurrences are derived on read.
 */
export function expandEventOccurrences<T extends { id: string; startAt: Date; endAt: Date; recurrence: string; recurrenceUntil: Date | null }>(events: T[], from: Date, to: Date): Array<T & { occurrenceStart: Date; occurrenceEnd: Date; isRecurring: boolean }> {
  const out: Array<T & { occurrenceStart: Date; occurrenceEnd: Date; isRecurring: boolean }> = [];
  for (const ev of events) {
    const duration = ev.endAt.getTime() - ev.startAt.getTime();
    if (ev.recurrence === 'NONE' || !['DAILY', 'WEEKLY', 'MONTHLY'].includes(ev.recurrence)) {
      if (ev.startAt <= to && ev.endAt >= from) out.push({ ...ev, occurrenceStart: ev.startAt, occurrenceEnd: ev.endAt, isRecurring: false });
      continue;
    }
    const limit = ev.recurrenceUntil ? new Date(ev.recurrenceUntil.getTime() + 86_400_000) : to;
    let cursor = ev.startAt;
    let guard = 0;
    while (cursor <= to && cursor <= limit && guard < 800) {
      const occurrenceEnd = new Date(cursor.getTime() + duration);
      if (occurrenceEnd >= from && cursor >= ev.startAt) {
        out.push({ ...ev, occurrenceStart: cursor, occurrenceEnd, isRecurring: true });
      }
      cursor = ev.recurrence === 'DAILY' ? addDays(cursor, 1) : ev.recurrence === 'WEEKLY' ? addWeeks(cursor, 1) : addMonths(cursor, 1);
      guard += 1;
    }
  }
  return out.sort((a, b) => a.occurrenceStart.getTime() - b.occurrenceStart.getTime());
}

export async function listEvents(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 500 });
  const fromRaw = url.searchParams.get('from');
  const toRaw = url.searchParams.get('to');
  const now = new Date();
  const from = fromRaw ? new Date(fromRaw) : addDays(now, -30);
  const to = toRaw ? new Date(toRaw) : addDays(now, 60);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new ApiError(422, 'Invalid date range.');

  const and: Prisma.CalendarEventWhereInput[] = [];
  if (list.search) {
    and.push({
      OR: [
        { title: { contains: list.search, mode: 'insensitive' } },
        { description: { contains: list.search, mode: 'insensitive' } },
        { location: { contains: list.search, mode: 'insensitive' } },
      ],
    });
  }
  const type = url.searchParams.get('type');
  if (type) and.push({ type: { in: type.split(',').filter(Boolean) } });
  const scope = url.searchParams.get('scope');
  if (scope === 'mine') and.push({ OR: [{ ownerId: ctx.user.id }, { attendees: { some: { userId: ctx.user.id } } }] });
  for (const key of ['leadId', 'contactId', 'companyId', 'dealId'] as const) {
    const v = url.searchParams.get(key);
    if (v) and.push({ [key]: v });
  }
  // Recurring events may have started before the window, so widen the start bound.
  and.push({
    OR: [
      { AND: [{ startAt: { lte: to } }, { endAt: { gte: from } }] },
      { AND: [{ recurrence: { not: 'NONE' } }, { startAt: { lte: to } }, { OR: [{ recurrenceUntil: null }, { recurrenceUntil: { gte: from } }] }] },
    ],
  });

  const rows = await prisma.calendarEvent.findMany({
    where: { AND: [{ organizationId: ctx.organizationId }, ...and] },
    include: LIST_INCLUDE,
    orderBy: { startAt: 'asc' },
    take: 1000,
  });
  const expanded = expandEventOccurrences(rows, from, to);
  return {
    data: expanded.map((e) => ({ ...e, startAt: e.occurrenceStart, endAt: e.occurrenceEnd, seriesStartAt: e.startAt, isRecurring: e.isRecurring })),
    meta: { from: from.toISOString(), to: to.toISOString(), total: expanded.length, page: 1, pageSize: expanded.length, totalPages: 1 },
  };
}

export async function getEvent(ctx: AuthContext, id: string) {
  const ev = await prisma.calendarEvent.findFirst({ where: { id, organizationId: ctx.organizationId }, include: LIST_INCLUDE });
  if (!ev) throw notFound('Event not found.');
  return ev;
}

async function assertRefs(ctx: AuthContext, input: Partial<EventInput>) {
  const out: Record<string, unknown> = {};
  for (const [key, model] of [['leadId', 'lead'], ['contactId', 'contact'], ['companyId', 'company'], ['dealId', 'deal']] as const) {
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

function validateTimes(startAt: Date | string | null | undefined, endAt: Date | string | null | undefined) {
  const s = startAt ? new Date(startAt) : null;
  const e = endAt ? new Date(endAt) : null;
  if (!s || !e || Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) throw new ApiError(422, 'Start and end times are required.', { startAt: 'Enter a valid start and end time.' });
  if (e.getTime() <= s.getTime()) throw new ApiError(422, 'The end time must be after the start time.', { endAt: 'End time must be after the start time.' });
}

async function syncAttendees(ctx: AuthContext, eventId: string, eventTitle: string, startAt: Date, attendees: NonNullable<EventInput['attendees']> | undefined, previousIds: string[] = []) {
  if (attendees === undefined) return;
  const clean = attendees.filter((a) => a.userId || a.name || a.email);
  const validUserIds = new Set<string>();
  if (clean.some((a) => a.userId)) {
    const members = await prisma.organizationMember.findMany({ where: { organizationId: ctx.organizationId, status: 'ACTIVE', userId: { in: clean.map((a) => a.userId).filter((v): v is string => Boolean(v)) } }, select: { userId: true } });
    for (const m of members) validUserIds.add(m.userId);
  }
  await prisma.eventAttendee.deleteMany({ where: { eventId } });
  for (const a of clean) {
    await prisma.eventAttendee.create({
      data: {
        eventId,
        userId: a.userId && validUserIds.has(a.userId) ? a.userId : null,
        name: a.name || null,
        email: a.email || null,
        status: a.userId && validUserIds.has(a.userId) ? 'ACCEPTED' : 'PENDING',
      },
    });
  }
  const newIds = [...validUserIds].filter((id) => id !== ctx.user.id && !previousIds.includes(id));
  if (newIds.length > 0) {
    await notifyUsers(ctx.organizationId, newIds, {
      type: 'meeting_approaching',
      title: `You're invited: ${eventTitle}`,
      body: `${fullName(ctx.user.firstName, ctx.user.lastName)} invited you to an event on ${startAt.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
      link: `/calendar?event=${eventId}`,
    });
  }
}

export async function createEvent(ctx: AuthContext, rawInput: EventInput) {
  const input = normalizeOptional(rawInput as Record<string, unknown>) as EventInput;
  input.title = rawInput.title;
  validateTimes(rawInput.startAt, rawInput.endAt);
  const refs = await assertRefs(ctx, rawInput);
  const data = pickDefined(input, FIELDS.filter((f) => !['leadId', 'contactId', 'companyId', 'dealId', 'startAt', 'endAt'].includes(f))) as Prisma.CalendarEventUncheckedCreateInput;
  const event = await prisma.calendarEvent.create({
    data: {
      ...data,
      ...refs,
      organizationId: ctx.organizationId,
      startAt: new Date(rawInput.startAt),
      endAt: new Date(rawInput.endAt),
      ownerId: ctx.user.id,
      type: rawInput.type ?? 'MEETING',
      recurrence: rawInput.recurrence ?? 'NONE',
    },
    include: LIST_INCLUDE,
  });
  await syncAttendees(ctx, event.id, event.title, event.startAt, rawInput.attendees);
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'calendar', recordId: event.id, recordLabel: event.title });
  return getEvent(ctx, event.id);
}

export async function updateEvent(ctx: AuthContext, id: string, rawInput: EventUpdateInput) {
  const existing = await prisma.calendarEvent.findFirst({ where: { id, organizationId: ctx.organizationId }, include: { attendees: true } });
  if (!existing) throw notFound('Event not found.');
  const input = normalizeOptional(rawInput as Record<string, unknown>) as EventUpdateInput;
  if (rawInput.title !== undefined) input.title = rawInput.title;
  const startAt = rawInput.startAt !== undefined ? new Date(rawInput.startAt as Date | string) : existing.startAt;
  const endAt = rawInput.endAt !== undefined ? new Date(rawInput.endAt as Date | string) : existing.endAt;
  validateTimes(startAt, endAt);
  const refs = await assertRefs(ctx, rawInput);
  const data: Record<string, unknown> = pickDefined(input, FIELDS.filter((f) => !['leadId', 'contactId', 'companyId', 'dealId', 'startAt', 'endAt'].includes(f)));
  Object.assign(data, refs);
  if (rawInput.startAt !== undefined) data.startAt = startAt;
  if (rawInput.endAt !== undefined) data.endAt = endAt;

  await prisma.calendarEvent.update({ where: { id }, data: data as Prisma.CalendarEventUncheckedUpdateInput });
  const prevUserIds = existing.attendees.map((a) => a.userId).filter((v): v is string => Boolean(v));
  await syncAttendees(ctx, id, (data.title as string) || existing.title, startAt, rawInput.attendees, prevUserIds);
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'calendar', recordId: id, recordLabel: existing.title });
  return getEvent(ctx, id);
}

export async function deleteEvent(ctx: AuthContext, id: string) {
  const existing = await prisma.calendarEvent.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!existing) throw notFound('Event not found.');
  await prisma.calendarEvent.delete({ where: { id } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'calendar', recordId: id, recordLabel: existing.title });
  return { id, deleted: true };
}
