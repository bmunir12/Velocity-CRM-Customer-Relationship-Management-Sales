import { protectedRoute } from '@/lib/api';
import { handleExport } from '@/lib/route-actions';

export const GET = protectedRoute(
  async (req, ctx) => handleExport(req, ctx, 'deals', new URL(req.url).searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv'),
  { permission: ['deals.export'] },
);
