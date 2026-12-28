import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { sendVerificationEmail } from '@/lib/auth-service';
import { rateLimit } from '@/lib/rate-limit';
import { ApiError } from '@/lib/api';

export const POST = protectedRoute(
  async (req, ctx) => {
    const rl = rateLimit(`resend-verification:${ctx.user.id}`, 3, 15 * 60 * 1000);
    if (!rl.allowed) throw new ApiError(429, 'You have requested several verification emails already. Please wait a few minutes.');
    const user = await prisma.user.findUnique({ where: { id: ctx.user.id }, select: { id: true, email: true, firstName: true, emailVerifiedAt: true } });
    if (!user) throw new ApiError(404, 'Account not found.');
    if (user.emailVerifiedAt) return { verified: true, delivered: false, url: null };
    const verification = await sendVerificationEmail(user, ctx.organizationId || null);
    return { verified: false, ...verification };
  },
  { requireOrg: false },
);
