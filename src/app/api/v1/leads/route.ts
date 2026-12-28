import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { leadSchema } from '@/lib/validation';
import { listLeads, createLead } from '@/lib/crm/leads';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => {
    const result = await listLeads(ctx, new URL(req.url));
    return listResponse(result);
  },
  { permission: ['leads.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, leadSchema);
    const lead = await createLead(ctx, input);
    return jsonCreated(lead);
  },
  { permission: ['leads.create'] },
);
