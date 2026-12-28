import { protectedRoute, readJson } from '@/lib/api';
import { eventUpdateSchema } from '@/lib/validation';
import { getEvent, updateEvent, deleteEvent } from '@/lib/crm/events';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getEvent(ctx, params.id),
  { permission: ['calendar.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateEvent(ctx, params.id, await readJson(req, eventUpdateSchema)),
  { permission: ['calendar.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteEvent(ctx, params.id),
  { permission: ['calendar.delete'] },
);
