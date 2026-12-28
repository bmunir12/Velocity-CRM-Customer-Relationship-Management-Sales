import { publicRoute, ApiError, readJson } from '@/lib/api';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { hashToken } from '@/lib/security';
import { getClientIp, getUserAgent, toSessionUser } from '@/lib/auth';
import { consumeRecoveryCode, startSession, primaryMembership } from '@/lib/auth-service';
import { rateLimit } from '@/lib/rate-limit';

const schema = z.object({
  challengeToken: z.string().min(10),
  recoveryCode: z.string().trim().min(6).max(40),
  rememberMe: z.boolean().optional(),
});

/** Complete a two-factor sign-in using a one-time recovery code. */
export const POST = publicRoute(async (req) => {
  const ip = getClientIp(req);
  const input = await readJson(req, schema);
  const rl = rateLimit(`2fa-recovery:${ip ?? 'unknown'}`, 10, 10 * 60 * 1000);
  if (!rl.allowed) throw new ApiError(429, 'Too many attempts. Please wait a few minutes.');

  const challenge = await prisma.twoFactorChallenge.findUnique({ where: { tokenHash: hashToken(input.challengeToken) }, include: { user: true } });
  if (!challenge || challenge.usedAt || challenge.expiresAt < new Date()) {
    throw new ApiError(401, 'Your verification session has expired. Please sign in again.');
  }
  const ok = await consumeRecoveryCode(challenge.userId, input.recoveryCode);
  if (!ok) {
    throw new ApiError(401, 'That recovery code is invalid or has already been used.', { recoveryCode: 'Invalid recovery code.' });
  }
  const claimed = await prisma.twoFactorChallenge.updateMany({ where: { id: challenge.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count === 0) throw new ApiError(401, 'This verification session was already used. Please sign in again.');

  const membership = await primaryMembership(challenge.userId);
  await prisma.user.update({ where: { id: challenge.userId }, data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null } });
  await prisma.loginHistory.create({ data: { userId: challenge.userId, email: challenge.user.email, success: true, ipAddress: ip, userAgent: getUserAgent(req), reason: '2fa_recovery' } }).catch(() => {});
  await startSession(challenge.userId, membership?.organizationId ?? null, {
    ip,
    userAgent: getUserAgent(req),
    rememberMe: input.rememberMe,
    durationHours: membership?.organization.sessionDurationHours,
  });
  const remaining = await prisma.twoFactorRecoveryCode.count({ where: { userId: challenge.userId, usedAt: null } });
  return {
    user: toSessionUser(challenge.user),
    organization: membership?.organization ?? null,
    role: membership?.role.name ?? null,
    remainingRecoveryCodes: remaining,
  };
});
