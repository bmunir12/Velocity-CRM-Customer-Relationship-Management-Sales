import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/security';
import { generateRecoveryCodes, hashRecoveryCode } from '@/lib/auth-service';

const schema = z.object({ password: z.string().min(1, 'Password is required') });

/** Regenerate two-factor recovery codes (invalidates all previous codes). Requires the account password. */
export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, schema);
    const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    if (!user) throw new ApiError(404, 'Account not found.');
    if (!user.twoFactorEnabled) throw new ApiError(400, 'Enable two-factor authentication first.');
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      throw new ApiError(422, 'Your password is incorrect.', { password: 'Incorrect password.' });
    }
    const recoveryCodes = generateRecoveryCodes(10);
    await prisma.$transaction(async (tx) => {
      await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: user.id } });
      await tx.twoFactorRecoveryCode.createMany({ data: recoveryCodes.map((code) => ({ userId: user.id, codeHash: hashRecoveryCode(code) })) });
    });
    return { recoveryCodes };
  },
  { requireOrg: false },
);
