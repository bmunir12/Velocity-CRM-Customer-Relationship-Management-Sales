import { protectedRoute, readJson, notFound } from '@/lib/api';
import { emailTemplateSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.emailTemplate.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Template not found.');
    const input = await readJson(req, emailTemplateSchema.partial());
    const template = await prisma.emailTemplate.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.body !== undefined ? { body: input.body } : {}),
        ...(input.category !== undefined ? { category: input.category ?? null } : {}),
      },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'email_templates', recordId: template.id, recordLabel: template.name });
    return template;
  },
  { permission: ['communications.manage'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.emailTemplate.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Template not found.');
    await prisma.emailTemplate.delete({ where: { id: existing.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'email_templates', recordId: existing.id, recordLabel: existing.name });
    return { id: existing.id, deleted: true };
  },
  { permission: ['communications.manage'] },
);
