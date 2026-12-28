import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { savedReportSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { REPORT_TYPES } from '@/lib/constants';
import { parseJson } from '@/lib/utils';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const reports = await prisma.savedReport.findMany({ where: { organizationId: ctx.organizationId, userId: ctx.user.id }, orderBy: { createdAt: 'desc' } });
    return reports.map((r) => ({ ...r, filters: parseJson<Record<string, string>>(r.filters, {}) }));
  },
  { permission: ['reports.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, savedReportSchema);
    if (!REPORT_TYPES.some((r) => r.id === input.reportType)) throw new ApiError(422, 'Select a valid report type.');
    const count = await prisma.savedReport.count({ where: { organizationId: ctx.organizationId, userId: ctx.user.id } });
    if (count >= 50) throw new ApiError(422, 'You can save at most 50 reports. Delete an old saved report first.');
    const report = await prisma.savedReport.create({
      data: {
        organizationId: ctx.organizationId,
        userId: ctx.user.id,
        name: input.name,
        reportType: input.reportType,
        filters: JSON.stringify(input.filters ?? {}),
      },
    });
    return jsonCreated({ ...report, filters: parseJson<Record<string, string>>(report.filters, {}) });
  },
  { permission: ['reports.view'] },
);
