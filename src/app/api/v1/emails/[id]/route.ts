import { protectedRoute, notFound } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const email = await prisma.email.findFirst({
      where: { id: params.id, organizationId: ctx.organizationId },
      include: {
        user: { select: USER_BRIEF },
        contact: { select: { id: true, firstName: true, lastName: true, email: true } },
        company: { select: { id: true, name: true } },
        lead: { select: { id: true, firstName: true, lastName: true } },
        deal: { select: { id: true, name: true } },
        quote: { select: { id: true, quoteNumber: true, title: true } },
      },
    });
    if (!email) throw notFound('Email not found.');
    return email;
  },
  { permission: ['communications.view'] },
);
