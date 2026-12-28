import { protectedRoute } from '@/lib/api';
import { findContactDuplicates } from '@/lib/crm/contacts';

export const GET = protectedRoute(
  async (req, ctx) => {
    const q = new URL(req.url).searchParams;
    return findContactDuplicates(ctx, {
      email: q.get('email'),
      phone: q.get('phone'),
      firstName: q.get('firstName'),
      lastName: q.get('lastName'),
      excludeId: q.get('excludeId'),
    });
  },
  { permission: ['contacts.view'] },
);
