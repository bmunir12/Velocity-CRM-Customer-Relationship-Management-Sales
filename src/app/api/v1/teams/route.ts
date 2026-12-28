import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { teamSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const TEAM_INCLUDE = {
  manager: { select: USER_BRIEF },
  members: { include: { user: { select: USER_BRIEF } }, orderBy: { joinedAt: 'asc' } },
  _count: { select: { leads: true, targets: true } },
} as const;

function serializeTeam(t: {
  id: string; name: string; description: string | null; managerId: string | null; createdAt: Date; manager: unknown; members: Array<{ userId: string; joinedAt: Date; user: unknown }>; _count: { leads: number; targets: number };
}) {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    managerId: t.managerId,
    manager: t.manager,
    createdAt: t.createdAt,
    members: t.members.map((m) => ({ userId: m.userId, joinedAt: m.joinedAt, user: m.user })),
    memberCount: t.members.length,
    leadCount: t._count.leads,
    targetCount: t._count.targets,
  };
}

async function validateMembers(organizationId: string, ids: string[]) {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return [];
  const found = await prisma.organizationMember.findMany({ where: { organizationId, userId: { in: unique }, status: 'ACTIVE' }, select: { userId: true } });
  const ok = new Set(found.map((f) => f.userId));
  const invalid = unique.filter((id) => !ok.has(id));
  if (invalid.length > 0) throw new ApiError(422, 'One or more selected members are not active members of this organization.', { memberIds: 'Select active organization members.' });
  return unique;
}

export const GET = protectedRoute(
  async (_req, ctx) => {
    const teams = await prisma.team.findMany({ where: { organizationId: ctx.organizationId }, include: TEAM_INCLUDE, orderBy: { name: 'asc' } });
    return teams.map(serializeTeam);
  },
  { permission: ['team.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, teamSchema);
    const existing = await prisma.team.findUnique({ where: { organizationId_name: { organizationId: ctx.organizationId, name: input.name } } });
    if (existing) throw new ApiError(409, 'A team with that name already exists.', { name: 'Choose a different team name.' });
    const memberIds = await validateMembers(ctx.organizationId, [...(input.memberIds ?? []), ...(input.managerId ? [input.managerId] : [])]);
    const team = await prisma.team.create({
      data: {
        organizationId: ctx.organizationId,
        name: input.name,
        description: input.description ?? null,
        managerId: input.managerId ?? null,
        members: { create: memberIds.map((userId) => ({ userId })) },
      },
      include: TEAM_INCLUDE,
    });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'teams', recordId: team.id, recordLabel: team.name, after: { members: memberIds.length } });
    return jsonCreated(serializeTeam(team));
  },
  { permission: ['team.manage'] },
);
