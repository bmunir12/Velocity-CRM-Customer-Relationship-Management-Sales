import { protectedRoute } from '@/lib/api';
import { restoreContact } from '@/lib/crm/contacts';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => restoreContact(ctx, params.id),
  { permission: ['contacts.delete'] },
);
