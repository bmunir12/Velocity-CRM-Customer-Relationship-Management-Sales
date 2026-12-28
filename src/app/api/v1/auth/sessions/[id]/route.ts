import { protectedRoute, notFound } from '@/lib/api';
import { prisma } from '@/lib/prisma';

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const session = await prisma.session.findFirst({ where: { id: params.id, userId: ctx.user.id } });
    if (!session) throw notFound('Session not found.');
    await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    return { id: session.id, revoked: true, wasCurrent: session.id === ctx.sessionId };
  },
  { requireOrg: false },
);
