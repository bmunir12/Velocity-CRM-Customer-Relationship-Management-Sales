import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';

/** Mark every unread notification for the current user as read. */
export const POST = protectedRoute(
  async (_req, ctx) => {
    const res = await prisma.notification.updateMany({
      where: { organizationId: ctx.organizationId, userId: ctx.user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: res.count };
  },
  { permission: ['notifications.view'] },
);
