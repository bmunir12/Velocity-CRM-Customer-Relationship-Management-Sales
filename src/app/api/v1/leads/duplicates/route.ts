import { protectedRoute } from '@/lib/api';
import { findLeadDuplicates } from '@/lib/crm/leads';

export const GET = protectedRoute(
  async (req, ctx) => {
    const q = new URL(req.url).searchParams;
    return findLeadDuplicates(ctx, {
      email: q.get('email'),
      phone: q.get('phone'),
      firstName: q.get('firstName'),
      lastName: q.get('lastName'),
      companyName: q.get('companyName'),
      excludeId: q.get('excludeId'),
    });
  },
  { permission: ['leads.view'] },
);
