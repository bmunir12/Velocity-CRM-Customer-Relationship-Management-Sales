import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { lookupSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.lookupOption.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Option not found.');
    const input = await readJson(req, lookupSchema.partial());
    if (input.name && input.name !== existing.name) {
      const clash = await prisma.lookupOption.findUnique({ where: { organizationId_type_name: { organizationId: ctx.organizationId, type: existing.type, name: input.name } } });
      if (clash) throw new ApiError(409, `"${input.name}" already exists in this list.`, { name: 'Already exists.' });
    }
    const option = await prisma.lookupOption.update({
      where: { id: existing.id },
      data: { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.color !== undefined ? { color: input.color ?? null } : {}), ...(input.position !== undefined ? { position: input.position } : {}) },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'lookups', recordId: option.id, recordLabel: option.name, before: { name: existing.name }, after: { name: option.name } });
    return { id: option.id, name: option.name, color: option.color, position: option.position, isDefault: option.isDefault };
  },
  { permission: ['settings.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.lookupOption.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Option not found.');
    await prisma.lookupOption.delete({ where: { id: existing.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'lookups', recordId: existing.id, recordLabel: `${existing.type}: ${existing.name}` });
    return { id: existing.id, deleted: true };
  },
  { permission: ['settings.update'] },
);
