import { protectedRoute, readJson, notFound } from '@/lib/api';
import { emailSignatureSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.emailSignature.findFirst({ where: { id: params.id, organizationId: ctx.organizationId, userId: ctx.user.id } });
    if (!existing) throw notFound('Signature not found.');
    const input = await readJson(req, emailSignatureSchema.partial());
    if (input.isDefault) await prisma.emailSignature.updateMany({ where: { organizationId: ctx.organizationId, userId: ctx.user.id, id: { not: existing.id } }, data: { isDefault: false } });
    return prisma.emailSignature.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.body !== undefined ? { body: input.body } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      },
    });
  },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.emailSignature.findFirst({ where: { id: params.id, organizationId: ctx.organizationId, userId: ctx.user.id } });
    if (!existing) throw notFound('Signature not found.');
    await prisma.emailSignature.delete({ where: { id: existing.id } });
    if (existing.isDefault) {
      const next = await prisma.emailSignature.findFirst({ where: { organizationId: ctx.organizationId, userId: ctx.user.id }, orderBy: { createdAt: 'asc' } });
      if (next) await prisma.emailSignature.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return { id: existing.id, deleted: true };
  },
);
