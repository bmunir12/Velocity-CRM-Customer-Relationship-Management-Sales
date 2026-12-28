import { protectedRoute } from '@/lib/api';
import { deleteTaskComment } from '@/lib/crm/tasks';

export const DELETE = protectedRoute<{ id: string; commentId: string }>(
  async (_req, ctx, params) => deleteTaskComment(ctx, params.id, params.commentId),
  { permission: ['tasks.update'] },
);
