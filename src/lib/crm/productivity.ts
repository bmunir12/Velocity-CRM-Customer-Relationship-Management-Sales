import 'server-only';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { notifyUsers } from '@/lib/notifications';
import { putObject, getObject, removeObject, validateUpload } from '@/lib/storage';
import { fullName } from '@/lib/utils';
import { USER_BRIEF } from './common';

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

type NoteEntity = { leadId?: string | null; contactId?: string | null; companyId?: string | null; dealId?: string | null; taskId?: string | null };

async function assertNoteTargets(ctx: AuthContext, entity: NoteEntity) {
  const out: Record<string, string | null> = {};
  let linked = 0;
  for (const [key, model] of [['leadId', 'lead'], ['contactId', 'contact'], ['companyId', 'company'], ['dealId', 'deal'], ['taskId', 'task']] as const) {
    const value = entity[key];
    if (!value) continue;
    const row = await (prisma as unknown as Record<string, { findFirst: (a: unknown) => Promise<unknown> }>)[model].findFirst({ where: { id: value, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
    if (!row) throw new ApiError(422, `The linked ${model} was not found.`, { [key]: `Select an existing ${model}.` });
    out[key] = value;
    linked += 1;
  }
  if (linked === 0) throw new ApiError(422, 'A note must be linked to a record.', { _form: 'Choose a record to attach this note to.' });
  return out;
}

export async function createNote(ctx: AuthContext, input: { body: string } & NoteEntity) {
  const targets = await assertNoteTargets(ctx, input);
  const note = await prisma.note.create({
    data: { organizationId: ctx.organizationId, body: input.body.trim(), authorId: ctx.user.id, ...targets },
    include: { author: { select: USER_BRIEF } },
  });
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'notes', recordId: note.id, recordLabel: input.body.slice(0, 60), after: targets });

  // @mentions notify the mentioned teammates (and link to the record).
  const mentions = Array.from(input.body.matchAll(/@([\w.-]+)/g)).map((m) => m[1].toLowerCase());
  const mentioned = new Set<string>();
  if (mentions.length > 0) {
    const members = await prisma.organizationMember.findMany({
      where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
    });
    for (const m of members) {
      if (m.userId === ctx.user.id) continue;
      const handles = [m.user.email.split('@')[0].toLowerCase(), m.user.firstName.toLowerCase(), `${m.user.firstName}${m.user.lastName}`.toLowerCase()];
      if (mentions.some((n) => handles.includes(n))) {
        mentioned.add(m.userId);
        await notifyUsers(ctx.organizationId, [m.userId], {
          type: 'note_mention',
          title: `${fullName(ctx.user.firstName, ctx.user.lastName)} mentioned you in a note`,
          body: input.body.slice(0, 220),
          link: targets.dealId ? `/deals/${targets.dealId}` : targets.leadId ? `/leads/${targets.leadId}` : targets.contactId ? `/contacts/${targets.contactId}` : targets.companyId ? `/companies/${targets.companyId}` : `/tasks?task=${targets.taskId}`,
        });
      }
    }
  }
  return { ...note, mentionedUserIds: [...mentioned] };
}

export async function updateNote(ctx: AuthContext, id: string, body: string) {
  const existing = await prisma.note.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!existing) throw notFound('Note not found.');
  if (existing.authorId !== ctx.user.id) throw new ApiError(403, 'You can only edit your own notes.');
  const note = await prisma.note.update({ where: { id }, data: { body: body.trim() }, include: { author: { select: USER_BRIEF } } });
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'notes', recordId: id, recordLabel: body.slice(0, 60) });
  return note;
}

export async function deleteNote(ctx: AuthContext, id: string) {
  const existing = await prisma.note.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!existing) throw notFound('Note not found.');
  if (existing.authorId !== ctx.user.id && !ctx.permissions.has('leads.manage_all') && !ctx.permissions.has('deals.manage_all')) throw new ApiError(403, 'You can only delete your own notes.');
  await prisma.note.delete({ where: { id } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'notes', recordId: id, recordLabel: existing.body.slice(0, 60) });
  return { id, deleted: true };
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

type AttachmentEntity = { leadId?: string | null; contactId?: string | null; companyId?: string | null; dealId?: string | null; quoteId?: string | null; taskId?: string | null };

export async function listAttachments(ctx: AuthContext, entity: AttachmentEntity) {
  const where: Record<string, unknown> = { organizationId: ctx.organizationId };
  for (const key of ['leadId', 'contactId', 'companyId', 'dealId', 'quoteId', 'taskId'] as const) {
    if (entity[key]) where[key] = entity[key];
  }
  if (Object.keys(where).length === 1) throw new ApiError(422, 'Specify a record to list attachments for.');
  return prisma.attachment.findMany({ where, include: { uploadedBy: { select: USER_BRIEF } }, orderBy: { createdAt: 'desc' } });
}

export async function uploadAttachment(ctx: AuthContext, file: File, entity: AttachmentEntity) {
  let linked = 0;
  for (const [key, value] of Object.entries(entity)) {
    if (!value) continue;
    const model = key.replace('Id', '');
    const row = await (prisma as unknown as Record<string, { findFirst: (a: unknown) => Promise<unknown> }>)[model].findFirst({ where: { id: value, organizationId: ctx.organizationId }, select: { id: true } });
    if (!row) throw new ApiError(422, `The linked ${model} was not found.`, { [key]: `Invalid ${model}.` });
    linked += 1;
  }
  if (linked === 0) throw new ApiError(422, 'Attach the file to a record first.');
  if (!(file instanceof File)) throw new ApiError(400, 'No file was uploaded.');

  const error = validateUpload(file.name, file.type, file.size);
  if (error) throw new ApiError(422, error, { file: error });

  const body = Buffer.from(await file.arrayBuffer());
  const stored = await putObject({ organizationId: ctx.organizationId, fileName: file.name, mimeType: file.type, body });

  const attachment = await prisma.attachment.create({
    data: {
      organizationId: ctx.organizationId,
      fileName: file.name.replace(/[<>:"|?*]/g, '_').slice(0, 200),
      mimeType: file.type,
      size: stored.size,
      storageKey: stored.storageKey,
      uploadedById: ctx.user.id,
      ...Object.fromEntries(Object.entries(entity).filter(([, v]) => Boolean(v))),
    },
    include: { uploadedBy: { select: USER_BRIEF } },
  });
  await writeAudit(actorFromCtx(ctx), { action: 'upload', module: 'attachments', recordId: attachment.id, recordLabel: attachment.fileName, after: { size: attachment.size, linked } });
  return attachment;
}

export async function downloadAttachment(ctx: AuthContext, id: string): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
  const attachment = await prisma.attachment.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!attachment) throw notFound('Attachment not found.');
  const buffer = await getObject(attachment.storageKey);
  return { buffer, fileName: attachment.fileName, mimeType: attachment.mimeType };
}

export async function deleteAttachment(ctx: AuthContext, id: string) {
  const attachment = await prisma.attachment.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!attachment) throw notFound('Attachment not found.');
  const canDelete = attachment.uploadedById === ctx.user.id || ctx.permissions.has('leads.manage_all') || ctx.permissions.has('deals.manage_all');
  if (!canDelete) throw new ApiError(403, 'You can only delete files you uploaded.');
  await removeObject(attachment.storageKey);
  await prisma.attachment.delete({ where: { id } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'attachments', recordId: id, recordLabel: attachment.fileName });
  return { id, deleted: true };
}

// ---------------------------------------------------------------------------
// Unified timeline
// ---------------------------------------------------------------------------

export interface TimelineItem {
  id: string;
  kind: 'activity' | 'task' | 'note' | 'email' | 'event' | 'quote' | 'stage' | 'attachment' | 'created' | 'converted';
  title: string;
  description?: string | null;
  timestamp: string;
  user?: { id: string; firstName: string; lastName: string; avatarUrl?: string | null } | null;
  meta?: Record<string, unknown>;
}

type EntityType = 'lead' | 'contact' | 'company' | 'deal';

/** Aggregate every interaction linked to a record into one reverse-chronological timeline. */
export async function getTimeline(ctx: AuthContext, entityType: EntityType, id: string): Promise<TimelineItem[]> {
  const link = { [`${entityType}Id`]: id };
  const orgId = ctx.organizationId;

  const [record, activities, tasks, notes, emails, events, quotes, attachments] = await Promise.all([
    (prisma as unknown as Record<string, { findFirst: (a: unknown) => Promise<any> }>)[entityType].findFirst({
      where: { id, organizationId: orgId },
      include: { createdBy: { select: USER_BRIEF }, owner: { select: USER_BRIEF } },
    }),
    prisma.activity.findMany({ where: { organizationId: orgId, ...link }, include: { assignedTo: { select: USER_BRIEF }, createdBy: { select: USER_BRIEF } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.task.findMany({ where: { organizationId: orgId, deletedAt: null, ...link }, include: { assignedTo: { select: USER_BRIEF }, createdBy: { select: USER_BRIEF } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.note.findMany({ where: { organizationId: orgId, ...link }, include: { author: { select: USER_BRIEF } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.email.findMany({ where: { organizationId: orgId, ...link }, include: { user: { select: USER_BRIEF } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.calendarEvent.findMany({ where: { organizationId: orgId, ...link }, include: { owner: { select: USER_BRIEF } }, orderBy: { startAt: 'desc' }, take: 60 }),
    prisma.quote.findMany({ where: { organizationId: orgId, deletedAt: null, ...link }, include: { owner: { select: USER_BRIEF } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.attachment.findMany({ where: { organizationId: orgId, ...link }, include: { uploadedBy: { select: USER_BRIEF } }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);
  if (!record) throw notFound('Record not found.');

  const items: TimelineItem[] = [];

  if (record.createdAt) {
    items.push({
      id: `created-${id}`,
      kind: 'created',
      title: `${entityType[0].toUpperCase()}${entityType.slice(1)} created`,
      description: record.createdBy ? `Created by ${fullName(record.createdBy.firstName, record.createdBy.lastName)}` : null,
      timestamp: new Date(record.createdAt).toISOString(),
      user: record.createdBy ?? null,
    });
  }
  if (entityType === 'lead' && record.convertedAt) {
    items.push({
      id: `converted-${id}`,
      kind: 'converted',
      title: 'Lead converted',
      description: record.status === 'Converted' ? 'Converted into a contact, company and deal.' : null,
      timestamp: new Date(record.convertedAt).toISOString(),
      meta: { contactId: record.convertedContactId, companyId: record.convertedCompanyId, dealId: record.convertedDealId },
    });
  }
  for (const a of activities) {
    items.push({
      id: `activity-${a.id}`,
      kind: 'activity',
      title: `${a.type.replace('_', ' ')} · ${a.title}`,
      description: [a.description, a.outcome ? `Outcome: ${a.outcome}` : null].filter(Boolean).join('\n') || null,
      timestamp: (a.completedAt ?? a.dueAt ?? a.startAt ?? a.createdAt).toISOString(),
      user: a.assignedTo ?? a.createdBy,
      meta: { status: a.status, type: a.type, priority: a.priority, activityId: a.id },
    });
  }
  for (const t of tasks) {
    items.push({
      id: `task-${t.id}`,
      kind: 'task',
      title: `Task · ${t.title}`,
      description: t.description,
      timestamp: (t.completedAt ?? t.createdAt).toISOString(),
      user: t.assignedTo ?? t.createdBy,
      meta: { status: t.status, priority: t.priority, dueDate: t.dueDate, taskId: t.id },
    });
  }
  for (const n of notes) {
    items.push({
      id: `note-${n.id}`,
      kind: 'note',
      title: 'Note',
      description: n.body,
      timestamp: n.createdAt.toISOString(),
      user: n.author,
      meta: { noteId: n.id, authorId: n.authorId },
    });
  }
  for (const e of emails) {
    items.push({
      id: `email-${e.id}`,
      kind: 'email',
      title: `Email · ${e.subject}`,
      description: e.bodyText || e.bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400),
      timestamp: (e.sentAt ?? e.createdAt).toISOString(),
      user: e.user,
      meta: { status: e.status, to: e.to, error: e.error, emailId: e.id },
    });
  }
  for (const ev of events) {
    items.push({
      id: `event-${ev.id}`,
      kind: 'event',
      title: `Event · ${ev.title}`,
      description: [ev.location, ev.outcome].filter(Boolean).join(' · ') || ev.description,
      timestamp: ev.startAt.toISOString(),
      user: ev.owner,
      meta: { endAt: ev.endAt, type: ev.type, eventId: ev.id },
    });
  }
  for (const q of quotes) {
    items.push({
      id: `quote-${q.id}`,
      kind: 'quote',
      title: `Quote ${q.quoteNumber} · ${q.title}`,
      description: `${q.status} · ${q.currency} ${q.grandTotal.toFixed(2)}`,
      timestamp: q.createdAt.toISOString(),
      user: q.owner,
      meta: { status: q.status, quoteId: q.id, grandTotal: q.grandTotal, currency: q.currency },
    });
  }
  for (const f of attachments) {
    items.push({
      id: `attachment-${f.id}`,
      kind: 'attachment',
      title: `File · ${f.fileName}`,
      description: `${Math.max(1, Math.round(f.size / 1024))} KB`,
      timestamp: f.createdAt.toISOString(),
      user: f.uploadedBy,
      meta: { attachmentId: f.id, mimeType: f.mimeType },
    });
  }

  if (entityType === 'deal') {
    const history = await prisma.dealStageHistory.findMany({
      where: { dealId: id },
      include: { fromStage: { select: { name: true, color: true } }, toStage: { select: { name: true, color: true } }, changedBy: { select: USER_BRIEF } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    for (const h of history) {
      items.push({
        id: `stage-${h.id}`,
        kind: 'stage',
        title: h.fromStage ? `Stage: ${h.fromStage.name} → ${h.toStage.name}` : `Stage set to ${h.toStage.name}`,
        description: h.note,
        timestamp: h.createdAt.toISOString(),
        user: h.changedBy,
        meta: { from: h.fromStage, to: h.toStage },
      });
    }
  }

  return items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}
