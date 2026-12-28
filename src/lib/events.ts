import 'server-only';
import type { Prisma } from '@prisma/client';
import type { AutomationTrigger } from '@/lib/constants';

/**
 * Thin domain-event bridge. Service modules call `emitDomainEvent` after a
 * mutation; the automation engine listens for matching active automations.
 * Failures inside automations are recorded in AutomationExecution and must
 * never break the originating operation.
 */
export interface DomainEvent {
  organizationId: string;
  trigger: AutomationTrigger;
  entityType: 'lead' | 'contact' | 'deal' | 'task' | 'activity';
  recordId: string;
  actorId?: string | null;
  /** Internal: loop-prevention depth & automation chain. */
  depth?: number;
  chain?: string[];
  /** Extra context for condition evaluation (e.g. previous status). */
  meta?: Record<string, unknown>;
}

type Tx = Prisma.TransactionClient;

export async function emitDomainEvent(event: DomainEvent): Promise<void> {
  try {
    const { runAutomationsForEvent } = await import('@/lib/automation');
    await runAutomationsForEvent(event);
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        scope: 'automation-dispatch',
        trigger: event.trigger,
        recordId: event.recordId,
        message: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

/** Run a callback after the current transaction commits (simple immediate execution). */
export async function afterCommit<T>(_tx: Tx | null, fn: () => Promise<T>): Promise<T> {
  return fn();
}
