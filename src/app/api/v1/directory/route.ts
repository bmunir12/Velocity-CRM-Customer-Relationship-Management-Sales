import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';

/** Lightweight member directory for owner/assignee pickers (available to every signed-in member). */
export const GET = protectedRoute(async (_req, ctx) => {
  const members = await prisma.organizationMember.findMany({
    where: { organizationId: ctx.organizationId, status: 'ACTIVE' },
    select: { userId: true, user: { select: USER_BRIEF }, role: { select: { id: true, name: true } } },
    orderBy: { user: { firstName: 'asc' } },
  });
  const teams = await prisma.team.findMany({
    where: { organizationId: ctx.organizationId },
    select: { id: true, name: true, members: { select: { userId: true } } },
    orderBy: { name: 'asc' },
  });
  return {
    members: members.map((m) => ({ ...m.user, id: m.userId, roleId: m.role.id, roleName: m.role.name })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, memberIds: t.members.map((x) => x.userId) })),
  };
});
