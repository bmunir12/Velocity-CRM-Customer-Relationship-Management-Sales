import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { tagSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.tag.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Tag not found.');
    const input = await readJson(req, tagSchema.partial());
    if (input.name && input.name !== existing.name) {
      const clash = await prisma.tag.findUnique({ where: { organizationId_name: { organizationId: ctx.organizationId, name: input.name } } });
      if (clash) throw new ApiError(409, 'A tag with that name already exists.', { name: 'Already exists.' });
    }
    const tag = await prisma.tag.update({ where: { id: existing.id }, data: { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.color !== undefined ? { color: input.color } : {}) } });
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'tags', recordId: tag.id, recordLabel: tag.name, before: { name: existing.name, color: existing.color }, after: { name: tag.name, color: tag.color } });
    return { id: tag.id, name: tag.name, color: tag.color };
  },
  { permission: ['settings.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.tag.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Tag not found.');
    await prisma.tag.delete({ where: { id: existing.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'tags', recordId: existing.id, recordLabel: existing.name });
    return { id: existing.id, deleted: true };
  },
  { permission: ['settings.update'] },
);
