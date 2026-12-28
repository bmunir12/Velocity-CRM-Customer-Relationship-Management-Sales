import { protectedRoute, readJson } from '@/lib/api';
import { productUpdateSchema } from '@/lib/validation';
import { getProduct, updateProduct, deleteProduct } from '@/lib/crm/products';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getProduct(ctx, params.id),
  { permission: ['products.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateProduct(ctx, params.id, await readJson(req, productUpdateSchema)),
  { permission: ['products.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteProduct(ctx, params.id),
  { permission: ['products.delete'] },
);
