import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { companySchema } from '@/lib/validation';
import { listCompanies, createCompany } from '@/lib/crm/companies';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listCompanies(ctx, new URL(req.url))),
  { permission: ['companies.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createCompany(ctx, await readJson(req, companySchema))),
  { permission: ['companies.create'] },
);
