import { publicRoute, readJson, ApiError } from '@/lib/api';
import { verifyEmailSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { hashToken } from '@/lib/security';

export const POST = publicRoute(async (req) => {
  const input = await readJson(req, verifyEmailSchema);
  const record = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(input.token) }, include: { user: true } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new ApiError(400, 'This verification link is invalid or has expired. Request a new verification email from your account.', {
      token: 'Invalid or expired verification link.',
    });
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: record.user.emailVerifiedAt ?? new Date() } }),
    prisma.emailVerificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
  ]);
  return { verified: true, email: record.user.email };
});
