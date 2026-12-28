import { protectedRoute, readJson } from '@/lib/api';
import { bulkActionSchema } from '@/lib/validation';
import { bulkLeads } from '@/lib/crm/leads';

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, bulkActionSchema);
    return bulkLeads(ctx, input);
  },
  { permission: ['leads.update'] },
);
