import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { emailTemplateSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const templates = await prisma.emailTemplate.findMany({ where: { organizationId: ctx.organizationId }, orderBy: [{ category: 'asc' }, { name: 'asc' }] });
    return templates;
  },
  { permission: ['communications.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, emailTemplateSchema);
    const template = await prisma.emailTemplate.create({
      data: { organizationId: ctx.organizationId, name: input.name, subject: input.subject, body: input.body, category: input.category ?? null, createdById: ctx.user.id },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'email_templates', recordId: template.id, recordLabel: template.name });
    return jsonCreated(template);
  },
  { permission: ['communications.manage'] },
);
