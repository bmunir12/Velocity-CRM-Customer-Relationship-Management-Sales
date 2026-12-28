import { protectedRoute, readJson, queryParam } from '@/lib/api';
import { companyUpdateSchema } from '@/lib/validation';
import { getCompany, updateCompany, deleteCompany } from '@/lib/crm/companies';

export const GET = protectedRoute<{ id: string }>(
  async (req, ctx, params) => getCompany(ctx, params.id, { includeDeleted: queryParam(req, 'includeDeleted') === 'true' }),
  { permission: ['companies.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateCompany(ctx, params.id, await readJson(req, companyUpdateSchema)),
  { permission: ['companies.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteCompany(ctx, params.id),
  { permission: ['companies.delete'] },
);
