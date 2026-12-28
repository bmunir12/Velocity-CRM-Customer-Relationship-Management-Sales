import { protectedRoute, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { generateTotpSecret, buildTotpUri, encryptTotpSecret } from '@/lib/auth-service';

export const POST = protectedRoute(
  async (_req, ctx) => {
    if (ctx.user.twoFactorEnabled) throw new ApiError(409, 'Two-factor authentication is already enabled. Disable it first to set it up again.');
    const secret = generateTotpSecret();
    await prisma.user.update({ where: { id: ctx.user.id }, data: { twoFactorSecret: encryptTotpSecret(secret) } });
    return { secret, otpauthUri: buildTotpUri(ctx.user.email, secret), issuer: 'Velocity CRM', account: ctx.user.email };
  },
  { requireOrg: false },
);
