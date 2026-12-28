import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { noteSchema } from '@/lib/validation';
import { createNote } from '@/lib/crm/productivity';

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createNote(ctx, await readJson(req, noteSchema))),
  { anyPermission: ['leads.update', 'contacts.update', 'companies.update', 'deals.update', 'tasks.update'] },
);
