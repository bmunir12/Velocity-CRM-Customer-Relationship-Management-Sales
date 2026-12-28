import { protectedRoute, readJson, notFound } from '@/lib/api';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { USER_BRIEF } from '@/lib/crm/common';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const updateSchema = z.object({ amount: z.coerce.number().min(0, 'Target must be zero or more') });

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.salesTarget.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Target not found.');
    const input = await readJson(req, updateSchema);
    const target = await prisma.salesTarget.update({ where: { id: existing.id }, data: { amount: input.amount }, include: { user: { select: USER_BRIEF }, team: { select: { id: true, name: true } } } });
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'targets', recordId: target.id, recordLabel: `${target.period}`, before: { amount: existing.amount }, after: { amount: target.amount } });
    return target;
  },
  { permission: ['team.manage'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.salesTarget.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Target not found.');
    await prisma.salesTarget.delete({ where: { id: existing.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'targets', recordId: existing.id, recordLabel: `${existing.period}` });
    return { id: existing.id, deleted: true };
  },
  { permission: ['team.manage'] },
);
