import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { twoFactorEnableSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { decryptTotpSecret, verifyTotp, encryptTotpSecret, generateRecoveryCodes, hashRecoveryCode } from '@/lib/auth-service';
import { writeAudit } from '@/lib/audit';

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, twoFactorEnableSchema);
    const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    if (!user) throw new ApiError(404, 'Account not found.');
    if (user.twoFactorEnabled) throw new ApiError(409, 'Two-factor authentication is already enabled.');
    const stored = decryptTotpSecret(user.twoFactorSecret);
    if (!stored || stored !== input.secret) {
      throw new ApiError(422, 'Your two-factor setup expired. Start the setup again.', { code: 'Setup session expired â€” restart setup.' });
    }
    if (!verifyTotp(user.email, stored, input.code)) {
      throw new ApiError(422, 'That code is not valid. Check that your device clock is accurate and try again.', { code: 'Invalid code.' });
    }
    const recoveryCodes = generateRecoveryCodes(10);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { twoFactorEnabled: true, twoFactorSecret: encryptTotpSecret(stored) } });
      await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: user.id } });
      await tx.twoFactorRecoveryCode.createMany({ data: recoveryCodes.map((code) => ({ userId: user.id, codeHash: hashRecoveryCode(code) })) });
    });
    if (ctx.organizationId) {
      await writeAudit(
        { organizationId: ctx.organizationId, userId: user.id, actorName: `${user.firstName} ${user.lastName}`, actorEmail: user.email, ip: ctx.ip },
        { action: 'enable_2fa', module: 'auth', recordId: user.id, recordLabel: user.email },
      );
    }
    return { enabled: true, recoveryCodes };
  },
  { requireOrg: false },
);
