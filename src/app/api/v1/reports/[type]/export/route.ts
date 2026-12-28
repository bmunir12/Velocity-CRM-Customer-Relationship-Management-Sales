import { protectedRoute, ApiError } from '@/lib/api';
import { REPORT_TYPES } from '@/lib/constants';
import { exportReport } from '@/lib/exports';
import { resolveReportFilters } from '@/lib/reports';
import { fileResponse } from '@/lib/route';

/** Export a report as CSV, XLSX, PDF or JSON. */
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
    // Surface invalid filter combinations (e.g. unknown ids produce empty reports, not errors).
    resolveReportFilters(ctx, url.searchParams);
    const rawFormat = (url.searchParams.get('format') || 'csv').toLowerCase();
    const format = (['csv', 'xlsx', 'pdf', 'json'].includes(rawFormat) ? rawFormat : 'csv') as 'csv' | 'xlsx' | 'pdf' | 'json';
    const result = await exportReport(ctx, params.type, format, url.searchParams);
    if ('json' in result) {
      return Response.json({ data: result.json });
    }
    return fileResponse(result.buffer, result.fileName, result.contentType);
  },
  { permission: ['reports.export'] },
);
