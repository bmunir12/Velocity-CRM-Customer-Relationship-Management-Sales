import { protectedRoute, readJson } from '@/lib/api';
import { mergeSchema } from '@/lib/validation';
import { mergeContacts } from '@/lib/crm/contacts';

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, mergeSchema);
    return mergeContacts(ctx, input.primaryId, input.duplicateIds);
  },
  { permission: ['contacts.update'] },
);
