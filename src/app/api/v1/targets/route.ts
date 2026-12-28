import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { targetSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const TARGET_INCLUDE = { user: { select: USER_BRIEF }, team: { select: { id: true, name: true } } } as const;

export const GET = protectedRoute(
  async (req, ctx) => {
    const url = new URL(req.url);
    const period = url.searchParams.get('period');
    const targets = await prisma.salesTarget.findMany({
      where: { organizationId: ctx.organizationId, ...(period ? { period } : {}) },
      include: TARGET_INCLUDE,
      orderBy: [{ period: 'desc' }, { amount: 'desc' }],
    });
    const periods = await prisma.salesTarget.findMany({ where: { organizationId: ctx.organizationId }, select: { period: true }, distinct: ['period'], orderBy: { period: 'desc' }, take: 24 });
    return { targets, periods: periods.map((p) => p.period) };
  },
  { permission: ['team.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, targetSchema);
    if (input.userId && input.teamId) throw new ApiError(422, 'Choose either a team member or a team, not both.', { userId: 'Choose either a user or a team.' });
    if (input.userId) {
      const member = await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: ctx.organizationId, userId: input.userId } } });
      if (!member || member.status !== 'ACTIVE') throw new ApiError(422, 'Select an active member of this organization.', { userId: 'Member not found.' });
    }
    if (input.teamId) {
      const team = await prisma.team.findFirst({ where: { id: input.teamId, organizationId: ctx.organizationId } });
      if (!team) throw new ApiError(422, 'Select a valid team.', { teamId: 'Team not found.' });
    }
    const existing = await prisma.salesTarget.findFirst({
      where: { organizationId: ctx.organizationId, period: input.period, userId: input.userId ?? null, teamId: input.teamId ?? null },
    });
    const target = existing
      ? await prisma.salesTarget.update({ where: { id: existing.id }, data: { amount: input.amount }, include: TARGET_INCLUDE })
      : await prisma.salesTarget.create({
          data: { organizationId: ctx.organizationId, period: input.period, amount: input.amount, userId: input.userId ?? null, teamId: input.teamId ?? null },
          include: TARGET_INCLUDE,
        });
    await writeAudit(actorFromCtx(ctx), { action: existing ? 'update' : 'create', module: 'targets', recordId: target.id, recordLabel: `${input.period} · ${input.amount}`, before: existing ? { amount: existing.amount } : undefined, after: { amount: target.amount } });
    return jsonCreated({ target, updated: Boolean(existing) });
  },
  { permission: ['team.manage'] },
);
