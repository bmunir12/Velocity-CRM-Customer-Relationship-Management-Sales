import { protectedRoute, readJson } from '@/lib/api';
import { z } from 'zod';
import { optionalId } from '@/lib/validation';
import { bulkTasks } from '@/lib/crm/tasks';

const taskBulkSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(500),
  action: z.enum(['delete', 'restore', 'assign', 'update', 'complete']),
  ownerId: optionalId,
  fields: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).optional(),
});

export const POST = protectedRoute(
  async (req, ctx) => bulkTasks(ctx, await readJson(req, taskBulkSchema)),
  { permission: ['tasks.update'] },
);
