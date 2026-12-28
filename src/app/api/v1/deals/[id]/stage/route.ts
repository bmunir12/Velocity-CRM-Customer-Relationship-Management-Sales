import { protectedRoute, readJson } from '@/lib/api';
import { stageChangeSchema } from '@/lib/validation';
import { moveDealStage } from '@/lib/crm/deals';

/** Move a deal to another stage (used by Kanban drag-and-drop and the stage picker). */
export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => moveDealStage(ctx, params.id, await readJson(req, stageChangeSchema)),
  { permission: ['deals.update'] },
);

export const POST = PATCH;
