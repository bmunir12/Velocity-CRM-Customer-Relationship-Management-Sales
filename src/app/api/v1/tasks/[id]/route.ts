import { protectedRoute, readJson } from '@/lib/api';
import { taskUpdateSchema } from '@/lib/validation';
import { getTask, updateTask, deleteTask } from '@/lib/crm/tasks';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getTask(ctx, params.id),
  { permission: ['tasks.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateTask(ctx, params.id, await readJson(req, taskUpdateSchema)),
  { permission: ['tasks.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteTask(ctx, params.id),
  { permission: ['tasks.delete'] },
);
