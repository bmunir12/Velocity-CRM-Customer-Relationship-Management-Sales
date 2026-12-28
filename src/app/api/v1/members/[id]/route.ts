import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { memberUpdateSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const OWNER_ROLE = 'Organization Owner';

async function countOtherActiveOwners(organizationId: string, excludeMemberId: string): Promise<number> {
  return prisma.organizationMember.count({
    where: { organizationId, status: 'ACTIVE', id: { not: excludeMemberId }, role: { name: OWNER_ROLE } },
  });
}

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const member = await prisma.organizationMember.findFirst({
      where: { id: params.id, organizationId: ctx.organizationId },
      include: { role: true, user: { select: { id: true, email: true, firstName: true, lastName: true } } },
    });
    if (!member) throw notFound('Member not found.');
    const input = await readJson(req, memberUpdateSchema);

    const nextRoleId = input.roleId ?? member.roleId;
    const nextStatus = input.status ?? member.status;
    const roleChanging = nextRoleId !== member.roleId;
    const deactivating = member.status === 'ACTIVE' && nextStatus !== 'ACTIVE';

    if (member.userId === ctx.user.id && (roleChanging || deactivating)) {
      throw new ApiError(409, 'You cannot change your own role or deactivate your own account. Ask another owner or administrator.');
    }
    if (roleChanging) {
      const role = await prisma.role.findFirst({ where: { id: nextRoleId, organizationId: ctx.organizationId } });
      if (!role) throw new ApiError(422, 'Select a valid role.', { roleId: 'Role not found.' });
      if (role.name === OWNER_ROLE && !ctx.permissions.has('settings.update')) {
        throw new ApiError(403, 'Only an organization owner or administrator can grant the Organization Owner role.');
      }
    }
    const wasActiveOwner = member.role.name === OWNER_ROLE && member.status === 'ACTIVE';
    const staysActiveOwner = wasActiveOwner && nextStatus === 'ACTIVE' && nextRoleId === member.roleId;
    if (wasActiveOwner && !staysActiveOwner) {
      const others = await countOtherActiveOwners(ctx.organizationId, member.id);
      if (others === 0) throw new ApiError(409, 'The organization must keep at least one active Organization Owner.');
    }

    const updated = await prisma.organizationMember.update({
      where: { id: member.id },
      data: {
        ...(input.roleId !== undefined ? { roleId: input.roleId } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.title !== undefined ? { title: input.title ?? null } : {}),
      },
      include: { role: { select: { id: true, name: true } }, user: { select: { id: true, email: true, firstName: true, lastName: true } } },
    });
    // Deactivating a member signs them out everywhere.
    if (deactivating) {
      await prisma.session.updateMany({ where: { userId: member.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await writeAudit(actorFromCtx(ctx), {
      action: 'update',
      module: 'users',
      recordId: member.id,
      recordLabel: member.user.email,
      before: { role: member.role.name, status: member.status, title: member.title },
      after: { role: updated.role.name, status: updated.status, title: updated.title },
    });
    return { id: updated.id, roleId: updated.roleId, role: updated.role, status: updated.status, title: updated.title, user: updated.user };
  },
  { permission: ['users.manage'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const member = await prisma.organizationMember.findFirst({
      where: { id: params.id, organizationId: ctx.organizationId },
      include: { role: true, user: { select: { email: true } } },
    });
    if (!member) throw notFound('Member not found.');
    if (member.userId === ctx.user.id) throw new ApiError(409, 'You cannot remove yourself from the organization.');
    if (member.role.name === OWNER_ROLE && member.status === 'ACTIVE') {
      const others = await countOtherActiveOwners(ctx.organizationId, member.id);
      if (others === 0) throw new ApiError(409, 'The organization must keep at least one active Organization Owner.');
    }
    await prisma.$transaction([
      prisma.teamMember.deleteMany({ where: { userId: member.userId, team: { organizationId: ctx.organizationId } } }),
      prisma.organizationMember.delete({ where: { id: member.id } }),
    ]);
    await prisma.session.updateMany({ where: { userId: member.userId, activeOrganizationId: ctx.organizationId }, data: { activeOrganizationId: null } });
    await writeAudit(actorFromCtx(ctx), { action: 'remove_member', module: 'users', recordId: member.id, recordLabel: member.user.email, before: { role: member.role.name } });
    return { id: member.id, removed: true };
  },
  { permission: ['users.manage'] },
);
