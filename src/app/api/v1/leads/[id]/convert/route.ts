import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { convertLeadSchema } from '@/lib/validation';
import { convertLead } from '@/lib/crm/leads';

export const POST = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const input = await readJson(req, convertLeadSchema);
    const result = await convertLead(ctx, params.id, input);
    return jsonCreated(result);
  },
  { permission: ['leads.update'] },
);
