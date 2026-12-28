import { protectedRoute, readJson } from '@/lib/api';
import { pipelineUpdateSchema } from '@/lib/validation';
import { getPipeline, updatePipeline, deletePipeline } from '@/lib/crm/pipelines';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getPipeline(ctx, params.id),
  { permission: ['pipelines.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updatePipeline(ctx, params.id, await readJson(req, pipelineUpdateSchema)),
  { permission: ['pipelines.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deletePipeline(ctx, params.id),
  { permission: ['pipelines.delete'] },
);
