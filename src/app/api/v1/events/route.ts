import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { eventSchema } from '@/lib/validation';
import { listEvents, createEvent } from '@/lib/crm/events';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listEvents(ctx, new URL(req.url))),
  { permission: ['calendar.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createEvent(ctx, await readJson(req, eventSchema))),
  { permission: ['calendar.create'] },
);
