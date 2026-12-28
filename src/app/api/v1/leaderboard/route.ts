import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';
import { round2 } from '@/lib/utils';

function monthRange(period: string): { start: Date; end: Date } | null {
  if (!/^\d{4}-\d{2}$/.test(period)) return null;
  const [y, m] = period.split('-').map(Number);
  return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
}

/** Sales leaderboard for a calendar month (defaults to the current month). All values are computed live from deals & targets. */
export const GET = protectedRoute(
  async (req, ctx) => {
    const url = new URL(req.url);
    const now = new Date();
    const period = url.searchParams.get('period') || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const range = monthRange(period) ?? monthRange(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)!;
    const orgId = ctx.organizationId;

    const [members, wonDeals, lostDeals, openDeals, targets, activities, tasksCompleted, leadsWon] = await Promise.all([
      prisma.organizationMember.findMany({ where: { organizationId: orgId, status: 'ACTIVE' }, include: { user: { select: USER_BRIEF }, role: { select: { name: true } } } }),
      prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: { gte: range.start, lt: range.end } }, select: { ownerId: true, value: true, createdAt: true } }),
      prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, lostAt: { gte: range.start, lt: range.end } }, select: { ownerId: true, value: true } }),
      prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: null, lostAt: null }, select: { ownerId: true, value: true } }),
      prisma.salesTarget.findMany({ where: { organizationId: orgId, period, userId: { not: null } }, select: { userId: true, amount: true } }),
      prisma.activity.count({ where: { organizationId: orgId, status: 'COMPLETED', completedAt: { gte: range.start, lt: range.end } } }),
      prisma.task.findMany({ where: { organizationId: orgId, deletedAt: null, completedAt: { gte: range.start, lt: range.end } }, select: { assignedToId: true } }),
      prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null, convertedAt: { gte: range.start, lt: range.end } }, select: { ownerId: true } }),
    ]);

    const targetByUser = new Map(targets.map((t) => [t.userId!, t.amount]));
    const rows = members.map((m) => {
      const won = wonDeals.filter((d) => d.ownerId === m.userId);
      const lost = lostDeals.filter((d) => d.ownerId === m.userId);
      const open = openDeals.filter((d) => d.ownerId === m.userId);
      const revenue = round2(won.reduce((s, d) => s + d.value, 0));
      const target = targetByUser.get(m.userId) ?? 0;
      return {
        userId: m.userId,
        user: m.user,
        role: m.role.name,
        title: m.title,
        revenue,
        dealsWon: won.length,
        dealsLost: lost.length,
        winRate: won.length + lost.length > 0 ? round2((won.length / (won.length + lost.length)) * 100) : 0,
        avgDealSize: won.length ? round2(revenue / won.length) : 0,
        openPipeline: round2(open.reduce((s, d) => s + d.value, 0)),
        openDeals: open.length,
        tasksCompleted: tasksCompleted.filter((t) => t.assignedToId === m.userId).length,
        leadsConverted: leadsWon.filter((l) => l.ownerId === m.userId).length,
        target: target > 0 ? round2(target) : null,
        attainment: target > 0 ? round2((revenue / target) * 100) : null,
        gap: target > 0 ? round2(Math.max(0, target - revenue)) : null,
        rank: 0,
      };
    });
    rows.sort((a, b) => b.revenue - a.revenue || b.dealsWon - a.dealsWon || b.openPipeline - a.openPipeline);
    rows.forEach((r, i) => { r.rank = i + 1; });

    const totalRevenue = round2(rows.reduce((s, r) => s + r.revenue, 0));
    const totalTarget = round2(rows.reduce((s, r) => s + (r.target ?? 0), 0));
    return {
      period,
      rows,
      totals: {
        revenue: totalRevenue,
        dealsWon: rows.reduce((s, r) => s + r.dealsWon, 0),
        openPipeline: round2(rows.reduce((s, r) => s + r.openPipeline, 0)),
        target: totalTarget || null,
        attainment: totalTarget > 0 ? round2((totalRevenue / totalTarget) * 100) : null,
        tasksCompleted: tasksCompleted.length,
        activitiesCompleted: activities,
      },
      currency: ctx.organization?.currency || 'USD',
    };
  },
  { permission: ['team.view'] },
);
