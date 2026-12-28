import { protectedRoute } from '@/lib/api';
import { getProductStats } from '@/lib/crm/products';

export const GET = protectedRoute(
  async (_req, ctx) => getProductStats(ctx),
  { permission: ['products.view'] },
);
