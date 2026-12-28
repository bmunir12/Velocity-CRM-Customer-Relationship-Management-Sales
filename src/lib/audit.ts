import 'server-only';
import { prisma } from '@/lib/prisma';

export interface AuditActor {
  organizationId: string;
  userId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditEntry {
  action: string;
  module: string;
  recordId?: string | null;
  recordLabel?: string | null;
  before?: unknown;
  after?: unknown;
}

function serialize(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    const s = JSON.stringify(value);
    return s.length > 8000 ? `${s.slice(0, 8000)}…` : s;
  } catch {
    return null;
  }
}

/**
 * Append an audit log entry. Audit logs are append-only: there is no update or
 * delete API anywhere in the application.
 */
export async function writeAudit(actor: AuditActor, entry: AuditEntry): Promise<void> {
  if (!actor.organizationId) return;
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        userId: actor.userId ?? null,
        actorName: actor.actorName ?? null,
        actorEmail: actor.actorEmail ?? null,
        action: entry.action,
        module: entry.module,
        recordId: entry.recordId ?? null,
        recordLabel: entry.recordLabel ?? null,
        before: serialize(entry.before),
        after: serialize(entry.after),
        ipAddress: actor.ip ?? null,
        userAgent: actor.userAgent ?? null,
      },
    });
  } catch (err) {
    // Audit logging must never break the primary operation, but failures are logged.
    console.error(JSON.stringify({ level: 'error', scope: 'audit', message: err instanceof Error ? err.message : String(err) }));
  }
}

/** Extract only the fields that changed between two plain objects. */
export function diffFields<T extends Record<string, unknown>>(before: T, after: T): { before: Partial<T>; after: Partial<T> } | null {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  let changed = false;
  for (const key of keys) {
    const bv = before[key] instanceof Date ? before[key].toISOString() : before[key];
    const av = after[key] instanceof Date ? after[key].toISOString() : after[key];
    if (JSON.stringify(bv) !== JSON.stringify(av)) {
      changed = true;
      b[key] = bv ?? null;
      a[key] = av ?? null;
    }
  }
  return changed ? { before: b as Partial<T>, after: a as Partial<T> } : null;
}

export function actorFromCtx(ctx: { organizationId: string; user: { id: string; firstName: string; lastName: string; email: string }; ip?: string | null }): AuditActor {
  return {
    organizationId: ctx.organizationId,
    userId: ctx.user.id,
    actorName: `${ctx.user.firstName} ${ctx.user.lastName}`.trim(),
    actorEmail: ctx.user.email,
    ip: ctx.ip ?? null,
  };
}
