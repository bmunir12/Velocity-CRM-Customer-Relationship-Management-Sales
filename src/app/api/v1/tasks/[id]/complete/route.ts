import { protectedRoute } from '@/lib/api';
import { completeTask } from '@/lib/crm/tasks';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => completeTask(ctx, params.id),
  { permission: ['tasks.update'] },
);
