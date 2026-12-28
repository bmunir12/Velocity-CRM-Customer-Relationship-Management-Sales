import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { customFieldSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { parseCustomFieldDef } from '@/lib/records';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const OPTION_TYPES = ['DROPDOWN', 'MULTI_SELECT', 'RADIO'];

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.customField.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Custom field not found.');
    const input = await readJson(req, customFieldSchema.partial().omit({ module: true }));
    const nextType = input.fieldType ?? existing.fieldType;
    const nextOptions = (input.options ?? JSON.parse(existing.options || '[]')).map((o: string) => o.trim()).filter(Boolean);
    if (OPTION_TYPES.includes(nextType) && nextOptions.length === 0) {
      throw new ApiError(422, 'Add at least one option for this field type.', { options: 'Add at least one option.' });
    }
    const field = await prisma.customField.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.fieldType !== undefined ? { fieldType: input.fieldType } : {}),
        options: JSON.stringify(OPTION_TYPES.includes(nextType) ? nextOptions : []),
        ...(input.isRequired !== undefined ? { isRequired: input.isRequired } : {}),
        ...(input.defaultValue !== undefined ? { defaultValue: input.defaultValue ?? null } : {}),
        ...(input.position !== undefined ? { position: input.position } : {}),
        ...(input.isVisible !== undefined ? { isVisible: input.isVisible } : {}),
      },
      include: { _count: { select: { values: true } } },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'custom_fields', recordId: field.id, recordLabel: `${field.module}.${field.name}`, before: { label: existing.label, isRequired: existing.isRequired }, after: { label: field.label, isRequired: field.isRequired } });
    return { ...parseCustomFieldDef(field), valueCount: field._count.values };
  },
  { permission: ['custom_fields.manage'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.customField.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, include: { _count: { select: { values: true } } } });
    if (!existing) throw notFound('Custom field not found.');
    await prisma.customField.delete({ where: { id: existing.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'custom_fields', recordId: existing.id, recordLabel: `${existing.module}.${existing.name}`, before: { valuesDeleted: existing._count.values } });
    return { id: existing.id, deleted: true, valuesDeleted: existing._count.values };
  },
  { permission: ['custom_fields.manage'] },
);
