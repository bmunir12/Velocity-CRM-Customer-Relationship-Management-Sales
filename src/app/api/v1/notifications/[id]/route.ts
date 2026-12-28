import { protectedRoute, notFound } from '@/lib/api';
import { prisma } from '@/lib/prisma';

export const PATCH = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.notification.findFirst({ where: { id: params.id, organizationId: ctx.organizationId, userId: ctx.user.id } });
    if (!existing) throw notFound('Notification not found.');
    const updated = await prisma.notification.update({ where: { id: existing.id }, data: { readAt: existing.readAt ?? new Date() } });
    return updated;
  },
  { permission: ['notifications.view'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.notification.findFirst({ where: { id: params.id, organizationId: ctx.organizationId, userId: ctx.user.id } });
    if (!existing) throw notFound('Notification not found.');
    await prisma.notification.delete({ where: { id: existing.id } });
    return { id: existing.id, deleted: true };
  },
  { permission: ['notifications.view'] },
);
