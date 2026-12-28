import { protectedRoute, readJson } from '@/lib/api';
import { mergeSchema } from '@/lib/validation';
import { mergeCompanies } from '@/lib/crm/companies';

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, mergeSchema);
    return mergeCompanies(ctx, input.primaryId, input.duplicateIds);
  },
  { permission: ['companies.update'] },
);
