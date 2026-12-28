import { protectedRoute } from '@/lib/api';
import { z } from 'zod';
import { completeActivity } from '@/lib/crm/activities';

const schema = z.object({
  outcome: z.string().trim().max(2000).nullable().optional(),
  durationMinutes: z.coerce.number().int().min(0).max(1440).nullable().optional(),
  callResult: z.string().trim().max(80).nullable().optional(),
});

export const POST = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    let raw: unknown = {};
    try { raw = await req.json(); } catch { raw = {}; }
    const parsed = schema.safeParse(raw ?? {});
    if (!parsed.success) return completeActivity(ctx, params.id, {});
    return completeActivity(ctx, params.id, parsed.data);
  },
  { permission: ['activities.update'] },
);
