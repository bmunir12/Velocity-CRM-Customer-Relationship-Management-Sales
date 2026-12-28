import { protectedRoute } from '@/lib/api';
import { recomputeAllLeadScores } from '@/lib/scoring';
import { writeAudit, actorFromCtx } from '@/lib/audit';

/** Recalculate every lead's score from the current rules. Returns the number of leads evaluated. */
export const POST = protectedRoute(
  async (_req, ctx) => {
    const leads = await recomputeAllLeadScores(ctx.organizationId);
    await writeAudit(actorFromCtx(ctx), { action: 'recompute', module: 'scoring', recordId: ctx.organizationId, recordLabel: 'All lead scores', after: { leads } });
    return { recomputed: leads };
  },
  { permission: ['scoring.manage'] },
);
