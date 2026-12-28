import { publicRoute, readJson, ApiError } from '@/lib/api';
import { twoFactorVerifySchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { hashToken } from '@/lib/security';
import { getClientIp, getUserAgent, toSessionUser } from '@/lib/auth';
import { verifyTotp, decryptTotpSecret, startSession, primaryMembership } from '@/lib/auth-service';
import { rateLimit } from '@/lib/rate-limit';

export const POST = publicRoute(async (req) => {
  const ip = getClientIp(req);
  const input = await readJson(req, twoFactorVerifySchema);
  const rl = rateLimit(`2fa:${ip ?? 'unknown'}:${hashToken(input.challengeToken).slice(0, 12)}`, 8, 10 * 60 * 1000);
  if (!rl.allowed) throw new ApiError(429, 'Too many verification attempts. Please wait a few minutes.');

  const challenge = await prisma.twoFactorChallenge.findUnique({ where: { tokenHash: hashToken(input.challengeToken) }, include: { user: true } });
  if (!challenge || challenge.usedAt || challenge.expiresAt < new Date()) {
    throw new ApiError(401, 'Your verification session has expired. Please sign in again.', { code: 'Challenge expired.' });
  }
  const secret = decryptTotpSecret(challenge.user.twoFactorSecret);
  if (!secret || !verifyTotp(challenge.user.email, secret, input.code)) {
    await prisma.loginHistory.create({ data: { userId: challenge.userId, email: challenge.user.email, success: false, ipAddress: ip, userAgent: getUserAgent(req), reason: '2fa_failed' } }).catch(() => {});
    throw new ApiError(401, 'Invalid verification code. Open your authenticator app and try the latest code.', { code: 'Invalid code.' });
  }

  const claimed = await prisma.twoFactorChallenge.updateMany({ where: { id: challenge.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count === 0) throw new ApiError(401, 'This verification session was already used. Please sign in again.');

  const membership = await primaryMembership(challenge.userId);
  await prisma.user.update({ where: { id: challenge.userId }, data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null } });
  await prisma.loginHistory.create({ data: { userId: challenge.userId, email: challenge.user.email, success: true, ipAddress: ip, userAgent: getUserAgent(req), reason: '2fa' } }).catch(() => {});
  await startSession(challenge.userId, membership?.organizationId ?? null, {
    ip,
    userAgent: getUserAgent(req),
    rememberMe: input.rememberMe,
    durationHours: membership?.organization.sessionDurationHours,
  });

  return {
    twoFactorRequired: false,
    user: toSessionUser(challenge.user),
    organization: membership?.organization ?? null,
    role: membership?.role.name ?? null,
    hasOrganization: Boolean(membership),
  };
});
