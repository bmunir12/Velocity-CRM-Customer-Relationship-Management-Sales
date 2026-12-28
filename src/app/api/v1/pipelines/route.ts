import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { pipelineSchema } from '@/lib/validation';
import { listPipelines, createPipeline } from '@/lib/crm/pipelines';

export const GET = protectedRoute(
  async (_req, ctx) => listPipelines(ctx),
  { permission: ['pipelines.view', 'deals.view'], anyPermission: ['pipelines.view', 'deals.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createPipeline(ctx, await readJson(req, pipelineSchema))),
  { permission: ['pipelines.create'] },
);
