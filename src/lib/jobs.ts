import 'server-only';
import { prisma } from '@/lib/prisma';
import { parseJson } from '@/lib/utils';
import { emitDomainEvent } from '@/lib/events';
import { notifyUsers } from '@/lib/notifications';
import { sendTrackedEmail, type TrackedEmailInput } from '@/lib/email-service';
import { fullName } from '@/lib/utils';

export type JobType = 'email.send' | 'scan.task_due_soon' | 'scan.task_overdue' | 'scan.meeting_approaching' | 'scan.deal_close_approaching';

export interface EnqueueJobInput {
  organizationId?: string | null;
  type: JobType;
  payload?: Record<string, unknown>;
  runAt?: Date;
  maxAttempts?: number;
}

/** Queue a background job (processed by the worker or the /api/v1/jobs/tick endpoint). */
export async function enqueueJob(input: EnqueueJobInput) {
  return prisma.job.create({
    data: {
      organizationId: input.organizationId ?? null,
      type: input.type,
      payload: JSON.stringify(input.payload ?? {}),
      runAt: input.runAt ?? new Date(),
      maxAttempts: input.maxAttempts ?? 3,
    },
  });
}

async function executeJob(type: string, payload: Record<string, unknown>): Promise<string> {
  if (type === 'email.send') {
    const email = payload as unknown as TrackedEmailInput;
    if (!email.organizationId || !email.userId || !email.to) throw new Error('email.send job is missing required fields.');
    const result = await sendTrackedEmail(email);
    if (result.status !== 'SENT') throw new Error(result.error || 'Email delivery failed.');
    return `sent:${result.id}`;
  }
  if (type === 'scan.task_due_soon') return runTaskDueSoonScan();
  if (type === 'scan.task_overdue') return runTaskOverdueScan();
  if (type === 'scan.meeting_approaching') return runMeetingApproachingScan();
  if (type === 'scan.deal_close_approaching') return runDealCloseApproachingScan();
  throw new Error(`Unknown job type: ${type}`);
}

/** Claim and run jobs whose runAt has passed. Returns a summary for logging / the tick endpoint. */
export async function runDueJobs(limit = 20) {
  const now = new Date();
  const due = await prisma.job.findMany({
    where: { status: { in: ['PENDING', 'RETRY'] }, runAt: { lte: now } },
    orderBy: { runAt: 'asc' },
    take: limit,
  });
  const summary = { processed: 0, succeeded: 0, failed: 0, results: [] as Array<{ id: string; type: string; status: string; detail?: string }> };
  for (const job of due) {
    // Optimistic claim to avoid duplicate processing across workers.
    const claimed = await prisma.job.updateMany({ where: { id: job.id, status: job.status }, data: { status: 'RUNNING', lockedAt: new Date() } });
    if (claimed.count === 0) continue;
    summary.processed += 1;
    try {
      const detail = await executeJob(job.type, parseJson<Record<string, unknown>>(job.payload, {}));
      await prisma.job.update({ where: { id: job.id }, data: { status: 'COMPLETED', attempts: job.attempts + 1, lastError: null } });
      summary.succeeded += 1;
      summary.results.push({ id: job.id, type: job.type, status: 'COMPLETED', detail });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Job failed';
      const attempts = job.attempts + 1;
      const exhausted = attempts >= job.maxAttempts;
      const backoffMs = Math.min(60 * 60 * 1000, 30_000 * 2 ** (attempts - 1));
      await prisma.job.update({
        where: { id: job.id },
        data: { status: exhausted ? 'FAILED' : 'RETRY', attempts, lastError: message.slice(0, 1000), runAt: new Date(Date.now() + backoffMs) },
      });
      summary.failed += 1;
      summary.results.push({ id: job.id, type: job.type, status: exhausted ? 'FAILED' : 'RETRY', detail: message });
    }
  }
  return summary;
}

/** Create a notification at most once per day per (user, type, link) to keep scans idempotent. */
async function notifyOnce(organizationId: string, userId: string, payload: { type: string; title: string; body?: string | null; link?: string | null }) {
  if (!userId) return;
  const since = new Date(Date.now() - 20 * 60 * 60 * 1000);
  const existing = await prisma.notification.findFirst({
    where: { organizationId, userId, type: payload.type, link: payload.link ?? null, createdAt: { gte: since } },
    select: { id: true },
  });
  if (existing) return;
  await notifyUsers(organizationId, [userId], payload);
}

// ---------------------------------------------------------------------------
// Scheduled scans — each returns a short human-readable summary.
// ---------------------------------------------------------------------------

/** Tasks due within the next 24 hours → task_due_soon notification. */
export async function runTaskDueSoonScan(now = new Date()): Promise<string> {
  const until = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tasks = await prisma.task.findMany({
    where: { deletedAt: null, status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'WAITING'] }, dueDate: { gte: now, lte: until }, assignedToId: { not: null } },
    select: { id: true, title: true, dueDate: true, organizationId: true, assignedToId: true },
  });
  for (const t of tasks) {
    await notifyOnce(t.organizationId, t.assignedToId!, {
      type: 'task_due_soon',
      title: `Task due soon: ${t.title}`,
      body: `Due ${t.dueDate ? t.dueDate.toISOString().slice(0, 16).replace('T', ' ') : ''} UTC`,
      link: `/tasks?task=${t.id}`,
    });
  }
  return `task_due_soon: ${tasks.length} task(s) notified`;
}

/** Overdue open tasks → task_overdue notification + task.overdue automation event. */
export async function runTaskOverdueScan(now = new Date()): Promise<string> {
  const tasks = await prisma.task.findMany({
    where: { deletedAt: null, status: { notIn: ['COMPLETED', 'CANCELLED'] }, dueDate: { lt: now } },
    select: { id: true, title: true, dueDate: true, organizationId: true, assignedToId: true },
    take: 500,
  });
  let notified = 0;
  for (const t of tasks) {
    if (t.assignedToId) {
      const before = await prisma.notification.count({
        where: { organizationId: t.organizationId, userId: t.assignedToId, type: 'task_overdue', link: `/tasks?task=${t.id}`, createdAt: { gte: new Date(now.getTime() - 20 * 60 * 60 * 1000) } },
      });
      if (before === 0) {
        await notifyUsers(t.organizationId, [t.assignedToId], {
          type: 'task_overdue',
          title: `Task overdue: ${t.title}`,
          body: `This task was due ${t.dueDate ? t.dueDate.toISOString().slice(0, 10) : ''}.`,
          link: `/tasks?task=${t.id}`,
        });
        notified += 1;
      }
    }
    // Automations dedupe time-based triggers once per day, so emitting on each scan is safe.
    await emitDomainEvent({ organizationId: t.organizationId, trigger: 'task.overdue', entityType: 'task', recordId: t.id, actorId: null });
  }
  return `task_overdue: ${tasks.length} overdue task(s), ${notified} reminder(s) sent`;
}

/** Calendar events starting within the next hour → meeting_approaching notification. */
export async function runMeetingApproachingScan(now = new Date()): Promise<string> {
  const until = new Date(now.getTime() + 60 * 60 * 1000);
  const events = await prisma.calendarEvent.findMany({
    where: { startAt: { gte: now, lte: until }, recurrence: 'NONE' },
    select: { id: true, title: true, startAt: true, organizationId: true, ownerId: true, location: true, meetingUrl: true },
  });
  let count = 0;
  for (const ev of events) {
    const before = await prisma.notification.count({
      where: { organizationId: ev.organizationId, userId: ev.ownerId, type: 'meeting_approaching', link: `/calendar?event=${ev.id}`, createdAt: { gte: new Date(now.getTime() - 20 * 60 * 60 * 1000) } },
    });
    if (before > 0) continue;
    await notifyUsers(ev.organizationId, [ev.ownerId], {
      type: 'meeting_approaching',
      title: `Starting soon: ${ev.title}`,
      body: `${ev.startAt.toISOString().slice(11, 16)} UTC${ev.location ? ` · ${ev.location}` : ''}`,
      link: `/calendar?event=${ev.id}`,
    });
    count += 1;
  }
  return `meeting_approaching: ${count} reminder(s) sent`;
}

/** Open deals whose expected close date falls within the next 7 days → deal.close_date_approaching automation event (+ owner nudge). */
export async function runDealCloseApproachingScan(now = new Date()): Promise<string> {
  const until = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const deals = await prisma.deal.findMany({
    where: { deletedAt: null, wonAt: null, lostAt: null, expectedCloseDate: { gte: now, lte: until } },
    select: { id: true, name: true, expectedCloseDate: true, organizationId: true, ownerId: true },
  });
  for (const d of deals) {
    await emitDomainEvent({ organizationId: d.organizationId, trigger: 'deal.close_date_approaching', entityType: 'deal', recordId: d.id, actorId: null });
  }
  return `deal_close_approaching: ${deals.length} deal(s) evaluated`;
}

export interface TickSummary {
  ok: boolean;
  at: string;
  enqueued: number;
  jobs: Awaited<ReturnType<typeof runDueJobs>>;
  scans: Record<string, string>;
}

/**
 * Run the worker cycle once: ensure the four recurring scans are queued, then
 * process every due job (including scans and any user-scheduled emails). Safe to
 * call repeatedly — scans are idempotent per day via notification de-duplication
 * and automation dedupe keys.
 */
export async function runTick(): Promise<TickSummary> {
  let enqueued = 0;
  const scans: JobType[] = ['scan.task_due_soon', 'scan.task_overdue', 'scan.meeting_approaching', 'scan.deal_close_approaching'];
  for (const type of scans) {
    const pending = await prisma.job.findFirst({ where: { type, status: { in: ['PENDING', 'RETRY', 'RUNNING'] }, organizationId: null } });
    if (!pending) {
      await enqueueJob({ type, organizationId: null, payload: {} });
      enqueued += 1;
    }
  }
  const jobs = await runDueJobs(50);
  const scansResult: Record<string, string> = {};
  for (const r of jobs.results) {
    if (r.type.startsWith('scan.')) scansResult[r.type] = `${r.status}${r.detail ? ` — ${r.detail}` : ''}`;
  }
  return { ok: true, at: new Date().toISOString(), enqueued, jobs, scans: scansResult };
}

/** Scheduler e-mail helper used by automation send_email action when a delay/delivery is queued (kept for API parity). */
export async function queueEmail(input: TrackedEmailInput & { sendAt?: Date }) {
  const { sendAt, ...rest } = input;
  return enqueueJob({ type: 'email.send', organizationId: input.organizationId, payload: rest as unknown as Record<string, unknown>, runAt: sendAt ?? new Date() });
}

export function jobActorName(first?: string | null, last?: string | null): string {
  return fullName(first, last);
}
