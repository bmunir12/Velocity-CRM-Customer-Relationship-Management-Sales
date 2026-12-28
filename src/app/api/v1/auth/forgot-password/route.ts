import { publicRoute, readJson, ApiError } from '@/lib/api';
import { forgotPasswordSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { getClientIp } from '@/lib/auth';
import { sendPasswordResetEmail } from '@/lib/auth-service';
import { rateLimit } from '@/lib/rate-limit';

const GENERIC = 'If an account exists for that email, we have sent password reset instructions.';

export const POST = publicRoute(async (req) => {
  const ip = getClientIp(req);
  const input = await readJson(req, forgotPasswordSchema);
  const email = input.email.toLowerCase();
  const rl = rateLimit(`forgot:${ip ?? 'unknown'}:${email}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) throw new ApiError(429, 'Too many reset requests. Please wait a few minutes and try again.');

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, firstName: true } });
  if (!user) return { message: GENERIC, delivered: false, resetUrl: null };

  const membership = await prisma.organizationMember.findFirst({ where: { userId: user.id, status: 'ACTIVE' }, select: { organizationId: true } });
  const result = await sendPasswordResetEmail(user, membership?.organizationId ?? null);
  return {
    message: GENERIC,
    delivered: result.delivered,
    // Only present outside production when SMTP delivery did not happen (see shouldExposeDevLinks).
    resetUrl: result.url,
  };
});
