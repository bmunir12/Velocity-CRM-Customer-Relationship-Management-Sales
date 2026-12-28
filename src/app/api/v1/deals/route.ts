import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { dealSchema } from '@/lib/validation';
import { listDeals, createDeal } from '@/lib/crm/deals';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listDeals(ctx, new URL(req.url))),
  { permission: ['deals.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createDeal(ctx, await readJson(req, dealSchema))),
  { permission: ['deals.create'] },
);
