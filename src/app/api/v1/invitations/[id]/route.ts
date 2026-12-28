import { protectedRoute, notFound, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const invitation = await prisma.invitation.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!invitation) throw notFound('Invitation not found.');
    if (invitation.status !== 'PENDING') throw new ApiError(409, `This invitation is already ${invitation.status.toLowerCase()}.`);
    await prisma.invitation.update({ where: { id: invitation.id }, data: { status: 'REVOKED' } });
    await writeAudit(actorFromCtx(ctx), { action: 'revoke_invitation', module: 'users', recordId: invitation.id, recordLabel: invitation.email });
    return { id: invitation.id, status: 'REVOKED' };
  },
  { permission: 'users.manage' },
);
