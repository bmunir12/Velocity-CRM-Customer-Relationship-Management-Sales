import { protectedRoute, readJson } from '@/lib/api';
import { bulkActionSchema } from '@/lib/validation';
import { bulkDeals } from '@/lib/crm/deals';

export const POST = protectedRoute(
  async (req, ctx) => bulkDeals(ctx, await readJson(req, bulkActionSchema)),
  { permission: ['deals.update'] },
);
