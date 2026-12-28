import { protectedRoute } from '@/lib/api';
import { getDashboardData } from '@/lib/dashboard';

export const GET = protectedRoute(
  async (req, ctx) => {
    const url = new URL(req.url);
    const data = await getDashboardData(ctx, url.searchParams);
    return data;
  },
  { permission: ['dashboard.view'] },
);
