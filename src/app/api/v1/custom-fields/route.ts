import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { customFieldSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { parseCustomFieldDef } from '@/lib/records';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { CUSTOM_FIELD_MODULES } from '@/lib/constants';

const OPTION_TYPES = ['DROPDOWN', 'MULTI_SELECT', 'RADIO'];

export const GET = protectedRoute(
  async (req, ctx) => {
    const url = new URL(req.url);
    const moduleFilter = url.searchParams.get('module');
    if (moduleFilter && !(CUSTOM_FIELD_MODULES as readonly string[]).includes(moduleFilter)) throw new ApiError(400, 'Unknown module.');
    const fields = await prisma.customField.findMany({
      where: { organizationId: ctx.organizationId, ...(moduleFilter ? { module: moduleFilter } : {}) },
      orderBy: [{ module: 'asc' }, { position: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { values: true } } },
    });
    return fields.map((f) => ({ ...parseCustomFieldDef(f), valueCount: f._count.values }));
  },
  { permission: ['custom_fields.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, customFieldSchema);
    const options = (input.options ?? []).map((o) => o.trim()).filter(Boolean);
    if (OPTION_TYPES.includes(input.fieldType) && options.length === 0) {
      throw new ApiError(422, 'Add at least one option for this field type.', { options: 'Add at least one option.' });
    }
    const exists = await prisma.customField.findUnique({ where: { organizationId_module_name: { organizationId: ctx.organizationId, module: input.module, name: input.name } } });
    if (exists) throw new ApiError(409, `A field with the key "${input.name}" already exists for this module.`, { name: 'Key already in use.' });
    const max = await prisma.customField.aggregate({ where: { organizationId: ctx.organizationId, module: input.module }, _max: { position: true } });
    const field = await prisma.customField.create({
      data: {
        organizationId: ctx.organizationId,
        module: input.module,
        name: input.name,
        label: input.label,
        fieldType: input.fieldType,
        options: JSON.stringify(OPTION_TYPES.includes(input.fieldType) ? options : []),
        isRequired: input.isRequired ?? false,
        defaultValue: input.defaultValue ?? null,
        position: input.position ?? (max._max.position ?? -1) + 1,
        isVisible: input.isVisible ?? true,
      },
      include: { _count: { select: { values: true } } },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'custom_fields', recordId: field.id, recordLabel: `${input.module}.${input.name}`, after: { fieldType: input.fieldType, isRequired: field.isRequired } });
    return jsonCreated({ ...parseCustomFieldDef(field), valueCount: 0 });
  },
  { permission: ['custom_fields.manage'] },
);
