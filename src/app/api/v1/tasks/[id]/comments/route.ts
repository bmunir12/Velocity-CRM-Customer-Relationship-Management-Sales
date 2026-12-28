import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { z } from 'zod';
import { addTaskComment } from '@/lib/crm/tasks';
import { prisma } from '@/lib/prisma';
import { notFound } from '@/lib/api';
import { USER_BRIEF } from '@/lib/crm/common';

const schema = z.object({ body: z.string().trim().min(1, 'Comment is required').max(2000, 'Comment must be 2000 characters or fewer') });

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const task = await prisma.task.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, select: { id: true } });
    if (!task) throw notFound('Task not found.');
    return prisma.taskComment.findMany({ where: { taskId: params.id }, orderBy: { createdAt: 'asc' }, include: { user: { select: USER_BRIEF } } });
  },
  { permission: ['tasks.view'] },
);

export const POST = protectedRoute<{ id: string }>(
  async (req, ctx, params) => jsonCreated(await addTaskComment(ctx, params.id, (await readJson(req, schema)).body)),
  { permission: ['tasks.update'] },
);
