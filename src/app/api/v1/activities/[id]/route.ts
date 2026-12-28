import { protectedRoute, readJson } from '@/lib/api';
import { activityUpdateSchema } from '@/lib/validation';
import { getActivity, updateActivity, deleteActivity } from '@/lib/crm/activities';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getActivity(ctx, params.id),
  { permission: ['activities.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateActivity(ctx, params.id, await readJson(req, activityUpdateSchema)),
  { permission: ['activities.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteActivity(ctx, params.id),
  { permission: ['activities.delete'] },
);
