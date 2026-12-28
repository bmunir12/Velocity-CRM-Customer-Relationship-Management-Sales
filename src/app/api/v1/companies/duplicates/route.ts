import { protectedRoute } from '@/lib/api';
import { findCompanyDuplicates } from '@/lib/crm/companies';

export const GET = protectedRoute(
  async (req, ctx) => {
    const q = new URL(req.url).searchParams;
    return findCompanyDuplicates(ctx, { name: q.get('name'), website: q.get('website'), excludeId: q.get('excludeId') });
  },
  { permission: ['companies.view'] },
);
