import { protectedRoute, parseListParams } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';
import { listResponse } from '@/lib/route';
import type { Prisma } from '@prisma/client';

export const GET = protectedRoute(
  async (req, ctx) => {
    const url = new URL(req.url);
    const list = parseListParams(req, { defaultPageSize: 25 });
    const where: Prisma.EmailWhereInput = { organizationId: ctx.organizationId };
    const and: Prisma.EmailWhereInput[] = [];
    const status = url.searchParams.get('status');
    if (status && status !== 'all') and.push({ status });
    for (const key of ['leadId', 'contactId', 'companyId', 'dealId', 'quoteId'] as const) {
      const v = url.searchParams.get(key);
      if (v) and.push({ [key]: v });
    }
    if (url.searchParams.get('mine') === 'true') and.push({ userId: ctx.user.id });
    if (list.search) {
      and.push({ OR: [{ subject: { contains: list.search, mode: 'insensitive' } }, { to: { contains: list.search, mode: 'insensitive' } }, { bodyText: { contains: list.search, mode: 'insensitive' } }] });
    }
    if (and.length) where.AND = and;
    const [total, rows] = await Promise.all([
      prisma.email.count({ where }),
      prisma.email.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: list.skip,
        take: list.pageSize,
        select: {
          id: true, to: true, cc: true, bcc: true, subject: true, status: true, error: true, messageId: true, sentAt: true, createdAt: true,
          leadId: true, contactId: true, companyId: true, dealId: true, quoteId: true,
          user: { select: USER_BRIEF },
          contact: { select: { id: true, firstName: true, lastName: true, email: true } },
          company: { select: { id: true, name: true } },
          lead: { select: { id: true, firstName: true, lastName: true } },
          deal: { select: { id: true, name: true } },
        },
      }),
    ]);
    return listResponse({ data: rows, meta: { page: list.page, pageSize: list.pageSize, total, totalPages: Math.max(1, Math.ceil(total / list.pageSize)) } });
  },
  { permission: ['communications.view'] },
);
