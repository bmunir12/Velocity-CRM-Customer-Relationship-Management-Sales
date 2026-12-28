import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => {
    const url = new URL(req.url);
    const unreadOnly = url.searchParams.get('unread') === 'true';
    const page = Math.max(1, Number(url.searchParams.get('page') || 1) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize') || 20) || 20));
    const where = { organizationId: ctx.organizationId, userId: ctx.user.id, ...(unreadOnly ? { readAt: null } : {}) };
    const [total, unread, rows] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { organizationId: ctx.organizationId, userId: ctx.user.id, readAt: null } }),
      prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    return listResponse({ data: rows, meta: { total, unread, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) } });
  },
  { permission: ['notifications.view'] },
);
