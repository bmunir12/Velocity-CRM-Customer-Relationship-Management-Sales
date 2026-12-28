import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';

const MEMBER_INCLUDE = {
  user: { select: { ...USER_BRIEF, timezone: true, lastLoginAt: true } },
  role: { select: { id: true, name: true, isSystem: true } },
} as const;

export const GET = protectedRoute(
  async (_req, ctx) => {
    const members = await prisma.organizationMember.findMany({
      where: { organizationId: ctx.organizationId },
      include: MEMBER_INCLUDE,
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    });
    const teams = await prisma.teamMember.findMany({
      where: { team: { organizationId: ctx.organizationId } },
      include: { team: { select: { id: true, name: true } } },
    });
    return members.map((m) => ({
      id: m.id,
      userId: m.userId,
      roleId: m.roleId,
      role: m.role,
      status: m.status,
      title: m.title,
      createdAt: m.createdAt,
      user: m.user,
      teams: teams.filter((t) => t.userId === m.userId).map((t) => t.team),
      isSelf: m.userId === ctx.user.id,
    }));
  },
  { anyPermission: ['users.view', 'team.view'] },
);
