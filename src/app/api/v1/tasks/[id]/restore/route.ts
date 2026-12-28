import { protectedRoute } from '@/lib/api';
import { restoreTask } from '@/lib/crm/tasks';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => restoreTask(ctx, params.id),
  { permission: ['tasks.delete'] },
);
