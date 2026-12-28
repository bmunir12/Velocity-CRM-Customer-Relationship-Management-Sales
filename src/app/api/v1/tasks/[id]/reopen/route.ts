import { protectedRoute } from '@/lib/api';
import { reopenTask } from '@/lib/crm/tasks';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => reopenTask(ctx, params.id),
  { permission: ['tasks.update'] },
);
