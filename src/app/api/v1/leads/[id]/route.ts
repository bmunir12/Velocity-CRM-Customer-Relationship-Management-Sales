import { protectedRoute, readJson, queryParam } from '@/lib/api';
import { leadUpdateSchema } from '@/lib/validation';
import { getLead, updateLead, deleteLead } from '@/lib/crm/leads';

export const GET = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const lead = await getLead(ctx, params.id, { includeDeleted: queryParam(req, 'includeDeleted') === 'true' });
    return lead;
  },
  { permission: ['leads.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const input = await readJson(req, leadUpdateSchema);
    return updateLead(ctx, params.id, input);
  },
  { permission: ['leads.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteLead(ctx, params.id),
  { permission: ['leads.delete'] },
);
