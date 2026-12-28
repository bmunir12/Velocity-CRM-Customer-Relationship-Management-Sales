import { protectedRoute } from '@/lib/api';
import { restoreCompany } from '@/lib/crm/companies';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => restoreCompany(ctx, params.id),
  { permission: ['companies.delete'] },
);
