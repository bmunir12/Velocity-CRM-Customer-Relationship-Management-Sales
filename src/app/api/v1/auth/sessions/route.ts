import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const sessions = await prisma.session.findMany({
      where: { userId: ctx.user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, ipAddress: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true, activeOrganizationId: true },
    });
    return sessions.map((s) => ({ ...s, current: s.id === ctx.sessionId }));
  },
  { requireOrg: false },
);

/** Revoke every other session for the current user. */
export const DELETE = protectedRoute(
  async (_req, ctx) => {
    const result = await prisma.session.updateMany({
      where: { userId: ctx.user.id, id: { not: ctx.sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revoked: result.count };
  },
  { requireOrg: false },
);
