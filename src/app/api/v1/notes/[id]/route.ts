import { protectedRoute, readJson } from '@/lib/api';
import { noteUpdateSchema } from '@/lib/validation';
import { updateNote, deleteNote } from '@/lib/crm/productivity';

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateNote(ctx, params.id, (await readJson(req, noteUpdateSchema)).body),
  { anyPermission: ['leads.update', 'contacts.update', 'companies.update', 'deals.update', 'tasks.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteNote(ctx, params.id),
  { anyPermission: ['leads.update', 'contacts.update', 'companies.update', 'deals.update', 'tasks.update'] },
);
