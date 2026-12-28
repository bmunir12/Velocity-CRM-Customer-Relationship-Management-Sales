import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { productSchema } from '@/lib/validation';
import { listProducts, createProduct } from '@/lib/crm/products';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listProducts(ctx, new URL(req.url))),
  { permission: ['products.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createProduct(ctx, await readJson(req, productSchema))),
  { permission: ['products.create'] },
);
