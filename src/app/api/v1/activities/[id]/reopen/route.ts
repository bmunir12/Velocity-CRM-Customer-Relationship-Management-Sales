import { protectedRoute } from '@/lib/api';
import { reopenActivity } from '@/lib/crm/activities';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => reopenActivity(ctx, params.id),
  { permission: ['activities.update'] },
);
