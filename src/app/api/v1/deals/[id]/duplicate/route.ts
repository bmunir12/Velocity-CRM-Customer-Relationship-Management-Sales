import { protectedRoute, jsonCreated } from '@/lib/api';
import { duplicateDeal } from '@/lib/crm/deals';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => jsonCreated(await duplicateDeal(ctx, params.id)),
  { permission: ['deals.create'] },
);
