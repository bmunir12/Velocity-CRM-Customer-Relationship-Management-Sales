import { protectedRoute, notFound, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { retryAutomationExecution } from '@/lib/automation';
import { writeAudit, actorFromCtx } from '@/lib/audit';

/** Re-run the actions of a failed or partially failed execution. */
export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const execution = await prisma.automationExecution.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!execution) throw notFound('Execution not found.');
    if (execution.status === 'SUCCESS') throw new ApiError(409, 'This execution already succeeded; there is nothing to retry.');
    if (!execution.triggerRecordId || !execution.triggerRecordType) throw new ApiError(422, 'This execution has no trigger record to retry against.');
    const result = await retryAutomationExecution(execution.id, ctx.organizationId);
    if (!result) throw new ApiError(422, 'The trigger record no longer exists, so this execution cannot be retried.');
    await writeAudit(actorFromCtx(ctx), { action: 'retry', module: 'automation', recordId: result.id, recordLabel: execution.triggerType, after: { status: result.status, originalExecutionId: execution.id } });
    return result;
  },
  { permission: ['automation.update'] },
);
