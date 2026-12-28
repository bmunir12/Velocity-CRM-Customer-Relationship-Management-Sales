import { protectedRoute, readJson } from '@/lib/api';
import { bulkActionSchema } from '@/lib/validation';
import { bulkCompanies } from '@/lib/crm/companies';

export const POST = protectedRoute(
  async (req, ctx) => bulkCompanies(ctx, await readJson(req, bulkActionSchema)),
  { permission: ['companies.update'] },
);
