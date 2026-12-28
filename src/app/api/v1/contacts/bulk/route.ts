import { protectedRoute, readJson } from '@/lib/api';
import { bulkActionSchema } from '@/lib/validation';
import { bulkContacts } from '@/lib/crm/contacts';

export const POST = protectedRoute(
  async (req, ctx) => bulkContacts(ctx, await readJson(req, bulkActionSchema)),
  { permission: ['contacts.update'] },
);
