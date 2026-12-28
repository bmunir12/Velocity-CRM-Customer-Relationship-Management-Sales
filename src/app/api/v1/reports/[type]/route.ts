import { protectedRoute, ApiError } from '@/lib/api';
import { REPORT_TYPES } from '@/lib/constants';
import { resolveReportFilters, buildReport } from '@/lib/reports';

/** Build a live report (JSON) for one of: sales, leads, activities, customers. */
export const GET = protectedRoute<{ type: string }>(
  async (req, ctx, params) => {
    if (!REPORT_TYPES.some((r) => r.id === params.type)) throw new ApiError(404, 'Report type not found.');
    const url = new URL(req.url);
    for (const key of ['from', 'to']) {
      const raw = url.searchParams.get(key);
      if (raw && Number.isNaN(new Date(raw).getTime())) {
        throw new ApiError(422, `The "${key}" date filter is not a valid date.`, { [key]: 'Enter a valid date.' });
      }
    }
    const filters = resolveReportFilters(ctx, url.searchParams);
    return buildReport(ctx, params.type, filters);
  },
  { permission: ['reports.view'] },
);
