import { protectedRoute } from '@/lib/api';
import { getLeadScoreBreakdown } from '@/lib/crm/leads';

/** Full scoring breakdown for a lead, including engagement inputs and thresholds. */
export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getLeadScoreBreakdown(ctx, params.id),
  { permission: ['leads.view'] },
);
