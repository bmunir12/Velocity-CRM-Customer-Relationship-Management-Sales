import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { activitySchema } from '@/lib/validation';
import { listActivities, createActivity } from '@/lib/crm/activities';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listActivities(ctx, new URL(req.url))),
  { permission: ['activities.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createActivity(ctx, await readJson(req, activitySchema))),
  { permission: ['activities.create'] },
);
