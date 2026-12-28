import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { emailSignatureSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';

export const GET = protectedRoute(async (_req, ctx) => {
  return prisma.emailSignature.findMany({ where: { organizationId: ctx.organizationId, userId: ctx.user.id }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
});

export const POST = protectedRoute(async (req, ctx) => {
  const input = await readJson(req, emailSignatureSchema);
  const existingCount = await prisma.emailSignature.count({ where: { organizationId: ctx.organizationId, userId: ctx.user.id } });
  const isDefault = input.isDefault ?? existingCount === 0;
  if (isDefault) await prisma.emailSignature.updateMany({ where: { organizationId: ctx.organizationId, userId: ctx.user.id }, data: { isDefault: false } });
  const signature = await prisma.emailSignature.create({
    data: { organizationId: ctx.organizationId, userId: ctx.user.id, name: input.name, body: input.body, isDefault },
  });
  return jsonCreated(signature);
});
