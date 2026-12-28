import { protectedRoute } from '@/lib/api';
import { listResponse } from '@/lib/route';
import { prisma } from '@/lib/prisma';
import { parseJson } from '@/lib/utils';
import type { Prisma } from '@prisma/client';

/** Execution history across all automations, newest first. */
export const GET = protectedRoute(
  async (req, ctx) => {
    const q = new URL(req.url).searchParams;
    const page = Math.max(1, Number(q.get('page') || 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.get('pageSize') || 25) || 25));
    const status = q.get('status');
    const automationId = q.get('automationId');
    const where: Prisma.AutomationExecutionWhereInput = {
      organizationId: ctx.organizationId,
      ...(status && status !== 'all' ? { status } : {}),
      ...(automationId ? { automationId } : {}),
    };
    const [total, rows, counts] = await Promise.all([
      prisma.automationExecution.count({ where }),
      prisma.automationExecution.findMany({
        where,
        include: { automation: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.automationExecution.groupBy({ by: ['status'], where: { organizationId: ctx.organizationId }, _count: { _all: true } }),
    ]);
    const statusCounts: Record<string, number> = {};
    for (const c of counts) statusCounts[c.status] = c._count._all;
    return listResponse({
      data: rows.map((r) => ({ ...r, payload: parseJson(r.payload, null), log: parseJson(r.log, []) })),
      meta: { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)), statusCounts },
    });
  },
  { permission: ['automation.view'] },
);
