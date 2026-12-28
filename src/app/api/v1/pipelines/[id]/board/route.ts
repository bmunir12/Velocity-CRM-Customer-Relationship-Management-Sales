import { protectedRoute } from '@/lib/api';
import { getPipelineBoard } from '@/lib/crm/pipelines';

/** Kanban board for a pipeline: stages with their deals and live aggregates. */
export const GET = protectedRoute<{ id: string }>(
  async (req, ctx, params) => getPipelineBoard(ctx, params.id === 'default' ? null : params.id, new URL(req.url)),
  { permission: ['pipelines.view', 'deals.view'], anyPermission: ['pipelines.view', 'deals.view'] },
);
