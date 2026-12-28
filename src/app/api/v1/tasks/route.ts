import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { taskSchema } from '@/lib/validation';
import { listTasks, createTask } from '@/lib/crm/tasks';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listTasks(ctx, new URL(req.url))),
  { permission: ['tasks.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createTask(ctx, await readJson(req, taskSchema))),
  { permission: ['tasks.create'] },
);
