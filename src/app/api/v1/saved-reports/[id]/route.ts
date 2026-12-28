import { protectedRoute, readJson, notFound } from '@/lib/api';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { parseJson } from '@/lib/utils';

const renameSchema = z.object({ name: z.string().trim().min(1, 'Report name is required').max(100) });

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.savedReport.findFirst({ where: { id: params.id, organizationId: ctx.organizationId, userId: ctx.user.id } });
    if (!existing) throw notFound('Saved report not found.');
    const input = await readJson(req, renameSchema);
    const updated = await prisma.savedReport.update({ where: { id: existing.id }, data: { name: input.name } });
    return { ...updated, filters: parseJson<Record<string, string>>(updated.filters, {}) };
  },
  { permission: ['reports.view'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.savedReport.findFirst({ where: { id: params.id, organizationId: ctx.organizationId, userId: ctx.user.id } });
    if (!existing) throw notFound('Saved report not found.');
    await prisma.savedReport.delete({ where: { id: existing.id } });
    return { id: existing.id, deleted: true };
  },
  { permission: ['reports.view'] },
);
