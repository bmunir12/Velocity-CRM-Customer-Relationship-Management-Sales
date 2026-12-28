import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { teamSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const TEAM_INCLUDE = {
  manager: { select: USER_BRIEF },
  members: { include: { user: { select: USER_BRIEF } }, orderBy: { joinedAt: 'asc' } },
  _count: { select: { leads: true, targets: true } },
} as const;

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const team = await prisma.team.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!team) throw notFound('Team not found.');
    const input = await readJson(req, teamSchema.partial());
    if (input.name && input.name !== team.name) {
      const clash = await prisma.team.findUnique({ where: { organizationId_name: { organizationId: ctx.organizationId, name: input.name } } });
      if (clash) throw new ApiError(409, 'A team with that name already exists.', { name: 'Choose a different team name.' });
    }
    let memberIds: string[] | null = null;
    if (input.memberIds !== undefined || input.managerId !== undefined) {
      const existingMembers = await prisma.teamMember.findMany({ where: { teamId: team.id }, select: { userId: true } });
      const base = input.memberIds !== undefined ? input.memberIds : existingMembers.map((m) => m.userId);
      const managerId = input.managerId !== undefined ? input.managerId : team.managerId;
      const candidate = [...base, ...(managerId ? [managerId] : [])];
      if (candidate.length > 0) {
        const valid = await prisma.organizationMember.findMany({ where: { organizationId: ctx.organizationId, status: 'ACTIVE', userId: { in: Array.from(new Set(candidate)) } }, select: { userId: true } });
        const ok = new Set(valid.map((v) => v.userId));
        if (candidate.some((id) => !ok.has(id))) throw new ApiError(422, 'One or more selected members are not active members of this organization.', { memberIds: 'Select active organization members.' });
      }
      memberIds = Array.from(new Set(candidate));
    }
    const updated = await prisma.$transaction(async (tx) => {
      await tx.team.update({
        where: { id: team.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description ?? null } : {}),
          ...(input.managerId !== undefined ? { managerId: input.managerId ?? null } : {}),
        },
      });
      if (memberIds) {
        await tx.teamMember.deleteMany({ where: { teamId: team.id } });
        await tx.teamMember.createMany({ data: memberIds.map((userId) => ({ teamId: team.id, userId })) });
      }
      return tx.team.findUniqueOrThrow({ where: { id: team.id }, include: TEAM_INCLUDE });
    });
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'teams', recordId: team.id, recordLabel: updated.name, before: { name: team.name, managerId: team.managerId }, after: { name: updated.name, managerId: updated.managerId, members: updated.members.length } });
    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      managerId: updated.managerId,
      manager: updated.manager,
      members: updated.members.map((m) => ({ userId: m.userId, joinedAt: m.joinedAt, user: m.user })),
      memberCount: updated.members.length,
      leadCount: updated._count.leads,
      targetCount: updated._count.targets,
    };
  },
  { permission: ['team.manage'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const team = await prisma.team.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, include: { _count: { select: { leads: true } } } });
    if (!team) throw notFound('Team not found.');
    await prisma.team.delete({ where: { id: team.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'teams', recordId: team.id, recordLabel: team.name, before: { leads: team._count.leads } });
    return { id: team.id, deleted: true, unassignedLeads: team._count.leads };
  },
  { permission: ['team.manage'] },
);
