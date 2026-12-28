import { protectedRoute } from '@/lib/api';
import { getPipelineAnalytics } from '@/lib/crm/pipelines';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getPipelineAnalytics(ctx, params.id === 'default' ? null : params.id),
  { permission: ['pipelines.view', 'deals.view'], anyPermission: ['pipelines.view', 'deals.view'] },
);
