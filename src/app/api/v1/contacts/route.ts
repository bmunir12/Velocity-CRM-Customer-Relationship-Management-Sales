import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { contactSchema } from '@/lib/validation';
import { listContacts, createContact } from '@/lib/crm/contacts';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listContacts(ctx, new URL(req.url))),
  { permission: ['contacts.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createContact(ctx, await readJson(req, contactSchema))),
  { permission: ['contacts.create'] },
);
