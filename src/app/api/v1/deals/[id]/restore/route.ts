import { protectedRoute } from '@/lib/api';
import { restoreDeal } from '@/lib/crm/deals';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => restoreDeal(ctx, params.id),
  { permission: ['deals.delete'] },
);
