import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { roleSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { ALL_PERMISSION_IDS } from '@/lib/constants';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const ROLE_INCLUDE = { permissions: { select: { permissionId: true } }, _count: { select: { members: true, invitations: true } } } as const;
const LOCKED_ROLES = ['Organization Owner', 'Super Administrator'];

function serializeRole(r: { id: string; name: string; description: string | null; isSystem: boolean; createdAt: Date; updatedAt: Date; permissions: Array<{ permissionId: string }>; _count: { members: number; invitations: number } }) {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    isSystem: r.isSystem,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    permissions: r.permissions.map((p) => p.permissionId),
    memberCount: r._count.members,
    pendingInvitations: r._count.invitations,
    locked: LOCKED_ROLES.includes(r.name),
  };
}

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const role = await prisma.role.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, include: ROLE_INCLUDE });
    if (!role) throw notFound('Role not found.');
    return serializeRole(role);
  },
  { permission: ['roles.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const role = await prisma.role.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, include: { _count: { select: { members: true } } } });
    if (!role) throw notFound('Role not found.');
    if (LOCKED_ROLES.includes(role.name)) throw new ApiError(409, `The ${role.name} role always has full access and cannot be modified.`);
    const input = await readJson(req, roleSchema.partial());
    const unique = input.permissions ? Array.from(new Set(input.permissions)).filter((p) => ALL_PERMISSION_IDS.includes(p)) : null;
    if (unique && unique.length === 0) throw new ApiError(422, 'Select at least one valid permission.', { permissions: 'Select at least one valid permission.' });
    if (input.name && input.name !== role.name) {
      const clash = await prisma.role.findUnique({ where: { organizationId_name: { organizationId: ctx.organizationId, name: input.name } } });
      if (clash) throw new ApiError(409, 'A role with that name already exists.', { name: 'Choose a different role name.' });
    }
    const updated = await prisma.$transaction(async (tx) => {
      await tx.role.update({
        where: { id: role.id },
        data: { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.description !== undefined ? { description: input.description ?? null } : {}) },
      });
      if (unique) {
        await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
        await tx.rolePermission.createMany({ data: unique.map((permissionId) => ({ roleId: role.id, permissionId })) });
      }
      return tx.role.findUniqueOrThrow({ where: { id: role.id }, include: ROLE_INCLUDE });
    });
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'roles', recordId: role.id, recordLabel: updated.name, before: { name: role.name, members: role._count.members }, after: { name: updated.name, permissions: unique?.length } });
    return serializeRole(updated);
  },
  { permission: ['roles.manage'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const role = await prisma.role.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, include: { _count: { select: { members: true, invitations: true } } } });
    if (!role) throw notFound('Role not found.');
    if (role.isSystem) throw new ApiError(409, 'System roles cannot be deleted. You can edit their permissions instead.');
    if (role._count.members > 0) throw new ApiError(409, `This role is assigned to ${role._count.members} member(s). Reassign them before deleting the role.`);
    if (role._count.invitations > 0) {
      const pending = await prisma.invitation.count({ where: { roleId: role.id, status: 'PENDING' } });
      if (pending > 0) throw new ApiError(409, `This role is used by ${pending} pending invitation(s). Revoke them first.`);
    }
    await prisma.role.delete({ where: { id: role.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'roles', recordId: role.id, recordLabel: role.name });
    return { id: role.id, deleted: true };
  },
  { permission: ['roles.manage'] },
);
