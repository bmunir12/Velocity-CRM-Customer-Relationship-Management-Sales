import { protectedRoute, readJson, queryParam } from '@/lib/api';
import { contactUpdateSchema } from '@/lib/validation';
import { getContact, updateContact, deleteContact } from '@/lib/crm/contacts';

export const GET = protectedRoute<{ id: string }>(
  async (req, ctx, params) => getContact(ctx, params.id, { includeDeleted: queryParam(req, 'includeDeleted') === 'true' }),
  { permission: ['contacts.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateContact(ctx, params.id, await readJson(req, contactUpdateSchema)),
  { permission: ['contacts.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteContact(ctx, params.id),
  { permission: ['contacts.delete'] },
);
