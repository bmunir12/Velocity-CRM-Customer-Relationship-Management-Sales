import { publicRoute, readJson, ApiError } from '@/lib/api';
import { loginSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/security';
import { getClientIp, getUserAgent, toSessionUser } from '@/lib/auth';
import { startSession, issueTwoFactorChallenge, primaryMembership, lockoutPolicyFor } from '@/lib/auth-service';
import { rateLimit } from '@/lib/rate-limit';

export const POST = publicRoute(async (req) => {
  const ip = getClientIp(req);
  const input = await readJson(req, loginSchema);
  const email = input.email.toLowerCase();
  const userAgent = getUserAgent(req);

  const byIp = rateLimit(`login-ip:${ip ?? 'unknown'}`, 30, 15 * 60 * 1000);
  const byAccount = rateLimit(`login-email:${email}`, 15, 15 * 60 * 1000);
  if (!byIp.allowed || !byAccount.allowed) {
    throw new ApiError(429, 'Too many sign-in attempts. Please wait a few minutes and try again.');
  }

  const logFailure = async (userId: string | null, reason: string) => {
    await prisma.loginHistory.create({ data: { userId, email, success: false, ipAddress: ip, userAgent, reason } }).catch(() => {});
  };

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await logFailure(null, 'unknown_account');
    // Generic message — do not reveal whether the account exists.
    throw new ApiError(401, 'Invalid email or password.');
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minutes = Math.max(1, Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000));
    await logFailure(user.id, 'locked');
    throw new ApiError(423, `Too many failed attempts. This account is temporarily locked — try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    const policy = await lockoutPolicyFor(user.id);
    const attempts = user.failedLoginAttempts + 1;
    const shouldLock = attempts >= policy.maxLoginAttempts;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: shouldLock ? 0 : attempts,
        lockedUntil: shouldLock ? new Date(now.getTime() + policy.lockoutMinutes * 60 * 1000) : null,
      },
    });
    await logFailure(user.id, 'bad_password');
    if (shouldLock) {
      throw new ApiError(423, `Too many failed attempts. This account is locked for ${policy.lockoutMinutes} minutes.`);
    }
    throw new ApiError(401, 'Invalid email or password.');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });

  if (user.twoFactorEnabled && user.twoFactorSecret) {
    const challengeToken = await issueTwoFactorChallenge(user.id);
    await logFailure(user.id, '2fa_challenge');
    return { twoFactorRequired: true, challengeToken };
  }

  const membership = await primaryMembership(user.id);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await prisma.loginHistory.create({ data: { userId: user.id, email, success: true, ipAddress: ip, userAgent, reason: 'password' } }).catch(() => {});
  await startSession(user.id, membership?.organizationId ?? null, {
    ip,
    userAgent,
    rememberMe: input.rememberMe,
    durationHours: membership?.organization.sessionDurationHours,
  });

  return {
    twoFactorRequired: false,
    user: toSessionUser(user),
    organization: membership?.organization ?? null,
    role: membership?.role.name ?? null,
    hasOrganization: Boolean(membership),
  };
});
