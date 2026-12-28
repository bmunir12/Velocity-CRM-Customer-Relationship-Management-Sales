import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, diffFields, actorFromCtx } from '@/lib/audit';
import { round2 } from '@/lib/utils';
import type { productSchema } from '@/lib/validation';
import { normalizeOptional, pickDefined, buildPaginationMeta, sortOrder } from './common';

type ProductInput = z.infer<typeof productSchema>;
type ProductUpdateInput = Partial<ProductInput>;

const FIELDS = ['name', 'sku', 'description', 'category', 'type', 'unitPrice', 'costPrice', 'currency', 'taxRate', 'status', 'imageUrl'];
const SORT_FIELDS: Record<string, string> = { name: 'name', sku: 'sku', unitPrice: 'unitPrice', costPrice: 'costPrice', category: 'category', createdAt: 'createdAt', status: 'status' };

function buildWhere(ctx: AuthContext, url: URL, search: string | null): Prisma.ProductWhereInput {
  const base: Prisma.ProductWhereInput = { organizationId: ctx.organizationId };
  const deleted = url.searchParams.get('deleted');
  if (deleted === 'only') base.deletedAt = { not: null };
  else if (deleted !== 'true') base.deletedAt = null;
  const and: Prisma.ProductWhereInput[] = [];
  if (search) and.push({ OR: [{ name: { contains: search, mode: 'insensitive' } }, { sku: { contains: search, mode: 'insensitive' } }, { category: { contains: search, mode: 'insensitive' } }, { description: { contains: search, mode: 'insensitive' } }] });
  const type = url.searchParams.get('type');
  if (type) and.push({ type });
  const status = url.searchParams.get('status');
  if (status) and.push({ status });
  const category = url.searchParams.get('category');
  if (category) and.push({ category });
  return and.length ? { AND: [base, ...and] } : base;
}

export async function listProducts(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 20 });
  const where = buildWhere(ctx, url, list.search);
  const sortField = list.sortBy && SORT_FIELDS[list.sortBy] ? SORT_FIELDS[list.sortBy] : 'createdAt';
  const [total, rows, categories, activeCount, inactiveCount] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({ where, orderBy: [{ [sortField]: sortOrder(list.sortDir) }, { createdAt: 'desc' }], skip: list.skip, take: list.pageSize }),
    prisma.product.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null, category: { not: null } }, distinct: ['category'], select: { category: true }, orderBy: { category: 'asc' } }),
    prisma.product.count({ where: { organizationId: ctx.organizationId, deletedAt: null, status: 'ACTIVE' } }),
    prisma.product.count({ where: { organizationId: ctx.organizationId, deletedAt: null, status: 'INACTIVE' } }),
  ]);
  return {
    data: rows,
    meta: { ...buildPaginationMeta(total, list.page, list.pageSize), categories: categories.map((c) => c.category).filter(Boolean), summary: { activeCount, inactiveCount } },
  };
}

export async function getProduct(ctx: AuthContext, id: string) {
  const product = await prisma.product.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!product) throw notFound('Product not found.');
  return product;
}

export async function createProduct(ctx: AuthContext, rawInput: ProductInput) {
  const input = normalizeOptional(rawInput as Record<string, unknown>) as ProductInput;
  input.name = rawInput.name.trim();
  input.sku = rawInput.sku.trim().toUpperCase();
  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { currency: true } });
  const data = pickDefined(input, FIELDS) as Prisma.ProductUncheckedCreateInput;
  const product = await prisma.product.create({
    data: { ...data, organizationId: ctx.organizationId, currency: rawInput.currency || org?.currency || 'USD', type: rawInput.type ?? 'PRODUCT', status: rawInput.status ?? 'ACTIVE' },
  });
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'products', recordId: product.id, recordLabel: `${product.name} (${product.sku})`, after: data });
  return product;
}

export async function updateProduct(ctx: AuthContext, id: string, rawInput: ProductUpdateInput) {
  const existing = await prisma.product.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Product not found.');
  const input = normalizeOptional(rawInput as Record<string, unknown>) as ProductUpdateInput;
  if (rawInput.name !== undefined) input.name = rawInput.name.trim();
  if (rawInput.sku !== undefined) input.sku = rawInput.sku.trim().toUpperCase();
  const data = pickDefined(input, FIELDS) as Prisma.ProductUncheckedUpdateInput;
  const product = await prisma.product.update({ where: { id }, data });
  const diff = diffFields(existing as unknown as Record<string, unknown>, product as unknown as Record<string, unknown>);
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'products', recordId: id, recordLabel: `${product.name} (${product.sku})`, before: diff?.before, after: diff?.after });
  return product;
}

export async function deleteProduct(ctx: AuthContext, id: string) {
  const existing = await prisma.product.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Product not found.');
  await prisma.product.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'products', recordId: id, recordLabel: `${existing.name} (${existing.sku})` });
  return { id, deleted: true };
}

export async function restoreProduct(ctx: AuthContext, id: string) {
  const existing = await prisma.product.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: { not: null } } });
  if (!existing) throw notFound('Deleted product not found.');
  await prisma.product.update({ where: { id }, data: { deletedAt: null } });
  await writeAudit(actorFromCtx(ctx), { action: 'restore', module: 'products', recordId: id, recordLabel: existing.name });
  return getProduct(ctx, id);
}

/** Product catalog stats for the products page header. */
export async function getProductStats(ctx: AuthContext) {
  const products = await prisma.product.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null }, select: { status: true, unitPrice: true, costPrice: true, category: true } });
  const active = products.filter((p) => p.status === 'ACTIVE');
  const avgPrice = active.length ? round2(active.reduce((s, p) => s + p.unitPrice, 0) / active.length) : 0;
  const avgMargin = active.length ? round2(active.reduce((s, p) => s + (p.unitPrice > 0 ? ((p.unitPrice - p.costPrice) / p.unitPrice) * 100 : 0), 0) / active.length) : 0;
  return { total: products.length, active: active.length, inactive: products.length - active.length, avgPrice, avgMargin };
}
