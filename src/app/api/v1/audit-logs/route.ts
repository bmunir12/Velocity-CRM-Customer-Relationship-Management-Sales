import { protectedRoute, parseListParams } from '@/lib/api';
import { listResponse } from '@/lib/route';
import { prisma } from '@/lib/prisma';
import { parseJson } from '@/lib/utils';
import type { Prisma } from '@prisma/client';

export const GET = protectedRoute(
  async (req, ctx) => {
    const url = new URL(req.url);
    const list = parseListParams(req, { defaultPageSize: 25, maxPageSize: 100 });
    const where: Prisma.AuditLogWhereInput = { organizationId: ctx.organizationId };
    const and: Prisma.AuditLogWhereInput[] = [];
    const moduleFilter = url.searchParams.get('module');
    const action = url.searchParams.get('action');
    const userId = url.searchParams.get('userId');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (moduleFilter && moduleFilter !== 'all') and.push({ module: moduleFilter });
    if (action && action !== 'all') and.push({ action });
    if (userId && userId !== 'all') and.push({ userId });
    if (from && !Number.isNaN(new Date(from).getTime())) and.push({ createdAt: { gte: new Date(from) } });
    if (to && !Number.isNaN(new Date(to).getTime())) and.push({ createdAt: { lte: new Date(new Date(to).getTime() + (to.length <= 10 ? 86_399_000 : 0)) } });
    if (list.search) {
      and.push({ OR: [{ actorName: { contains: list.search, mode: 'insensitive' } }, { actorEmail: { contains: list.search, mode: 'insensitive' } }, { recordLabel: { contains: list.search, mode: 'insensitive' } }, { action: { contains: list.search, mode: 'insensitive' } }, { module: { contains: list.search, mode: 'insensitive' } }] });
    }
    if (and.length) where.AND = and;
    const [total, rows, modules, actions] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } } },
        orderBy: { createdAt: 'desc' },
        skip: list.skip,
        take: list.pageSize,
      }),
      prisma.auditLog.findMany({ where: { organizationId: ctx.organizationId }, select: { module: true }, distinct: ['module'], orderBy: { module: 'asc' } }),
      prisma.auditLog.findMany({ where: { organizationId: ctx.organizationId }, select: { action: true }, distinct: ['action'], orderBy: { action: 'asc' } }),
    ]);
    return listResponse({
      data: rows.map((r) => ({ ...r, before: parseJson(r.before, null), after: parseJson(r.after, null) })),
      meta: {
        page: list.page, pageSize: list.pageSize, total, totalPages: Math.max(1, Math.ceil(total / list.pageSize)),
        modules: modules.map((m) => m.module), actions: actions.map((a) => a.action),
      },
    });
  },
  { permission: ['audit.view'] },
);
