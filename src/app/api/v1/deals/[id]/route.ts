import { protectedRoute, readJson, queryParam } from '@/lib/api';
import { dealUpdateSchema } from '@/lib/validation';
import { getDeal, updateDeal, deleteDeal } from '@/lib/crm/deals';

export const GET = protectedRoute<{ id: string }>(
  async (req, ctx, params) => getDeal(ctx, params.id, { includeDeleted: queryParam(req, 'includeDeleted') === 'true' }),
  { permission: ['deals.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateDeal(ctx, params.id, await readJson(req, dealUpdateSchema)),
  { permission: ['deals.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteDeal(ctx, params.id),
  { permission: ['deals.delete'] },
);
