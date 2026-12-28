import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { twoFactorDisableSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/security';
import { decryptTotpSecret, verifyTotp, consumeRecoveryCode } from '@/lib/auth-service';
import { writeAudit } from '@/lib/audit';

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, twoFactorDisableSchema);
    const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    if (!user) throw new ApiError(404, 'Account not found.');
    if (!user.twoFactorEnabled) throw new ApiError(400, 'Two-factor authentication is not enabled.');
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      throw new ApiError(422, 'Your password is incorrect.', { password: 'Incorrect password.' });
    }
    const secret = decryptTotpSecret(user.twoFactorSecret);
    const totpOk = secret ? verifyTotp(user.email, secret, input.code) : false;
    const recoveryOk = totpOk ? false : await consumeRecoveryCode(user.id, input.code);
    if (!totpOk && !recoveryOk) {
      throw new ApiError(422, 'That authentication code is not valid.', { code: 'Enter a valid authenticator or recovery code.' });
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { twoFactorEnabled: false, twoFactorSecret: null } }),
      prisma.twoFactorRecoveryCode.deleteMany({ where: { userId: user.id } }),
      prisma.twoFactorChallenge.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
    ]);
    if (ctx.organizationId) {
      await writeAudit(
        { organizationId: ctx.organizationId, userId: user.id, actorName: `${user.firstName} ${user.lastName}`, actorEmail: user.email, ip: ctx.ip },
        { action: 'disable_2fa', module: 'auth', recordId: user.id, recordLabel: user.email },
      );
    }
    return { enabled: false };
  },
  { requireOrg: false },
);
