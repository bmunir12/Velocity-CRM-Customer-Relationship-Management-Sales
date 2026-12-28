import { protectedRoute } from '@/lib/api';
import { restoreProduct } from '@/lib/crm/products';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => restoreProduct(ctx, params.id),
  { permission: ['products.delete'] },
);
