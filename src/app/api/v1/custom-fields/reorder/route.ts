import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { parseCustomFieldDef } from '@/lib/records';

const reorderSchema = z.object({ module: z.enum(['LEAD', 'CONTACT', 'COMPANY', 'DEAL']), ids: z.array(z.string().min(1)).min(1).max(200) });

/** Persist the display order of a module's custom fields. */
export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, reorderSchema);
    const fields = await prisma.customField.findMany({ where: { organizationId: ctx.organizationId, module: input.module, id: { in: input.ids } }, select: { id: true } });
    if (fields.length !== input.ids.length) throw new ApiError(422, 'One or more fields do not belong to this module.');
    await prisma.$transaction(input.ids.map((id, i) => prisma.customField.update({ where: { id }, data: { position: i } })));
    const updated = await prisma.customField.findMany({ where: { organizationId: ctx.organizationId, module: input.module }, orderBy: [{ position: 'asc' }] });
    return updated.map((f) => parseCustomFieldDef(f));
  },
  { permission: ['custom_fields.manage'] },
);
