import { publicRoute, readJson, ApiError } from '@/lib/api';
import { resetPasswordSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { hashPassword, hashToken } from '@/lib/security';
import { getClientIp } from '@/lib/auth';
import { passwordPolicyFromOrg } from '@/lib/auth-service';
import { rateLimit } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';

export const POST = publicRoute(async (req) => {
  const ip = getClientIp(req);
  const rl = rateLimit(`reset:${ip ?? 'unknown'}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) throw new ApiError(429, 'Too many attempts. Please wait a few minutes and try again.');

  const input = await readJson(req, resetPasswordSchema);
  const tokenHash = hashToken(input.token);
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash }, include: { user: true } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new ApiError(400, 'This password reset link is invalid or has expired. Request a new one.', { token: 'Invalid or expired reset link.' });
  }

  const membership = await prisma.organizationMember.findFirst({
    where: { userId: record.userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    include: { organization: true },
  });
  if (membership) {
    const { validatePasswordPolicy } = await import('@/lib/security');
    const msg = validatePasswordPolicy(input.password, passwordPolicyFromOrg(membership.organization));
    if (msg) throw new ApiError(422, msg, { password: msg });
  }

  const passwordHash = await hashPassword(input.password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null } }),
    prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    prisma.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);

  if (membership) {
    await writeAudit(
      { organizationId: membership.organizationId, userId: record.userId, actorName: `${record.user.firstName} ${record.user.lastName}`, actorEmail: record.user.email, ip },
      { action: 'reset_password', module: 'auth', recordId: record.userId, recordLabel: record.user.email },
    );
  }
  return { success: true, message: 'Your password has been updated. You can now sign in with your new password.' };
});
