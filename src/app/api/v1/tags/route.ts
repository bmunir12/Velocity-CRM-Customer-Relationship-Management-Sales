import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { tagSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const GET = protectedRoute(async (_req, ctx) => {
  const tags = await prisma.tag.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { name: 'asc' }, include: { _count: { select: { recordTags: true } } } });
  return tags.map((t) => ({ id: t.id, name: t.name, color: t.color, usageCount: t._count.recordTags }));
});

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, tagSchema);
    const exists = await prisma.tag.findUnique({ where: { organizationId_name: { organizationId: ctx.organizationId, name: input.name } } });
    if (exists) throw new ApiError(409, 'A tag with that name already exists.', { name: 'Already exists.' });
    const tag = await prisma.tag.create({ data: { organizationId: ctx.organizationId, name: input.name, color: input.color ?? '#7657F6' } });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'tags', recordId: tag.id, recordLabel: tag.name });
    return jsonCreated({ id: tag.id, name: tag.name, color: tag.color, usageCount: 0 });
  },
  { permission: ['settings.update'] },
);
