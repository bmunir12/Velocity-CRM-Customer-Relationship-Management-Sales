import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { roleSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { ALL_PERMISSION_IDS } from '@/lib/constants';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const ROLE_INCLUDE = { permissions: { select: { permissionId: true } }, _count: { select: { members: true, invitations: true } } } as const;

function serializeRole(r: { id: string; name: string; description: string | null; isSystem: boolean; createdAt: Date; updatedAt: Date; permissions: Array<{ permissionId: string }>; _count: { members: number; invitations?: number } }) {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    isSystem: r.isSystem,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    permissions: r.permissions.map((p) => p.permissionId),
    memberCount: r._count.members,
    pendingInvitations: r._count.invitations ?? 0,
    locked: r.name === 'Organization Owner' || r.name === 'Super Administrator',
  };
}

export const GET = protectedRoute(
  async (_req, ctx) => {
    const roles = await prisma.role.findMany({
      where: { organizationId: ctx.organizationId },
      include: ROLE_INCLUDE,
      orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
    });
    return roles.map(serializeRole);
  },
  { permission: ['roles.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, roleSchema);
    const unique = Array.from(new Set(input.permissions)).filter((p) => ALL_PERMISSION_IDS.includes(p));
    if (unique.length === 0) throw new ApiError(422, 'Select at least one valid permission.', { permissions: 'Select at least one valid permission.' });
    const existing = await prisma.role.findUnique({ where: { organizationId_name: { organizationId: ctx.organizationId, name: input.name } } });
    if (existing) throw new ApiError(409, 'A role with that name already exists.', { name: 'Choose a different role name.' });
    const role = await prisma.role.create({
      data: {
        organizationId: ctx.organizationId,
        name: input.name,
        description: input.description ?? null,
        isSystem: false,
        permissions: { create: unique.map((permissionId) => ({ permissionId })) },
      },
      include: ROLE_INCLUDE,
    });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'roles', recordId: role.id, recordLabel: role.name, after: { permissions: unique.length } });
    return jsonCreated(serializeRole(role));
  },
  { permission: ['roles.manage'] },
);
