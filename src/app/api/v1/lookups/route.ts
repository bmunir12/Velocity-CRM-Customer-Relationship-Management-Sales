import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { lookupSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { LOOKUP_TYPES } from '@/lib/constants';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const GET = protectedRoute(async (_req, ctx) => {
  const rows = await prisma.lookupOption.findMany({ where: { organizationId: ctx.organizationId }, orderBy: [{ type: 'asc' }, { position: 'asc' }, { name: 'asc' }] });
  const grouped: Record<string, Array<{ id: string; name: string; color: string | null; position: number; isDefault: boolean }>> = {};
  for (const t of LOOKUP_TYPES) grouped[t] = [];
  for (const r of rows) {
    if (!grouped[r.type]) grouped[r.type] = [];
    grouped[r.type].push({ id: r.id, name: r.name, color: r.color, position: r.position, isDefault: r.isDefault });
  }
  return grouped;
});

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, lookupSchema);
    if (!(LOOKUP_TYPES as readonly string[]).includes(input.type)) throw new ApiError(422, 'Unknown lookup type.', { type: 'Choose a valid lookup type.' });
    const exists = await prisma.lookupOption.findUnique({ where: { organizationId_type_name: { organizationId: ctx.organizationId, type: input.type, name: input.name } } });
    if (exists) throw new ApiError(409, `"${input.name}" already exists in this list.`, { name: 'Already exists.' });
    const max = await prisma.lookupOption.aggregate({ where: { organizationId: ctx.organizationId, type: input.type }, _max: { position: true } });
    const option = await prisma.lookupOption.create({
      data: { organizationId: ctx.organizationId, type: input.type, name: input.name, color: input.color ?? null, position: input.position ?? (max._max.position ?? -1) + 1 },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'lookups', recordId: option.id, recordLabel: `${input.type}: ${option.name}` });
    return jsonCreated({ id: option.id, name: option.name, color: option.color, position: option.position, isDefault: option.isDefault });
  },
  { permission: ['settings.update'] },
);
