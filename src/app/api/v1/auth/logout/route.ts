import { publicRoute } from '@/lib/api';
import { getAuthContextFromRequest } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { clearSessionCookie } from '@/lib/auth-service';

export const POST = publicRoute(async (req) => {
  const ctx = await getAuthContextFromRequest(req).catch(() => null);
  if (ctx?.sessionId) {
    await prisma.session.updateMany({ where: { id: ctx.sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  await clearSessionCookie();
  return { success: true };
});
