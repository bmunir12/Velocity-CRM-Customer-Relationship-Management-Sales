import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { switchOrganizationSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, switchOrganizationSchema);
    const membership = await prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: input.organizationId, userId: ctx.user.id } },
      include: { organization: { select: { id: true, name: true, slug: true } }, role: { select: { name: true } } },
    });
    if (!membership || membership.status !== 'ACTIVE') {
      throw new ApiError(403, 'You are not an active member of that organization.');
    }
    await prisma.session.update({ where: { id: ctx.sessionId }, data: { activeOrganizationId: membership.organizationId } });
    return { organization: membership.organization, role: membership.role.name };
  },
  { requireOrg: false },
);
