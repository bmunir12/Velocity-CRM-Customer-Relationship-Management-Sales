import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { changePasswordSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { hashPassword, verifyPassword, validatePasswordPolicy } from '@/lib/security';
import { passwordPolicyFromOrg } from '@/lib/auth-service';
import { writeAudit } from '@/lib/audit';

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, changePasswordSchema);
    const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    if (!user) throw new ApiError(404, 'Account not found.');
    const ok = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!ok) throw new ApiError(422, 'Your current password is incorrect.', { currentPassword: 'Incorrect password.' });

    const membership = await prisma.organizationMember.findFirst({
      where: { userId: ctx.user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      include: { organization: true },
    });
    const policyMsg = membership ? validatePasswordPolicy(input.newPassword, passwordPolicyFromOrg(membership.organization)) : null;
    if (policyMsg) throw new ApiError(422, policyMsg, { newPassword: policyMsg });
    if (input.newPassword === input.currentPassword) {
      throw new ApiError(422, 'Choose a new password that is different from your current one.', { newPassword: 'New password must be different.' });
    }

    const passwordHash = await hashPassword(input.newPassword);
    await prisma.$transaction([
      prisma.user.update({ where: { id: ctx.user.id }, data: { passwordHash } }),
      // Sign out every other session; keep the current one active.
      prisma.session.updateMany({ where: { userId: ctx.user.id, id: { not: ctx.sessionId }, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    if (ctx.organizationId) {
      await writeAudit(
        { organizationId: ctx.organizationId, userId: ctx.user.id, actorName: `${ctx.user.firstName} ${ctx.user.lastName}`, actorEmail: ctx.user.email, ip: ctx.ip },
        { action: 'change_password', module: 'auth', recordId: ctx.user.id, recordLabel: ctx.user.email },
      );
    }
    return { success: true, message: 'Password changed. Other sessions have been signed out.' };
  },
  { requireOrg: false },
);
