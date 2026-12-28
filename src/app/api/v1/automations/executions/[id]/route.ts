import { protectedRoute, notFound } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { parseJson } from '@/lib/utils';

/** A single automation execution with its parsed payload and action log. */
export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const execution = await prisma.automationExecution.findFirst({
      where: { id: params.id, organizationId: ctx.organizationId },
      include: { automation: { select: { id: true, name: true, triggerType: true } } },
    });
    if (!execution) throw notFound('Execution not found.');
    return {
      ...execution,
      payload: parseJson(execution.payload, null),
      log: parseJson(execution.log, []),
    };
  },
  { permission: ['automation.view'] },
);
