import { protectedRoute, readJson } from '@/lib/api';
import { mergeSchema } from '@/lib/validation';
import { mergeLeads } from '@/lib/crm/leads';

/** Merge duplicate leads into a chosen primary record. */
export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, mergeSchema);
    return mergeLeads(ctx, input.primaryId, input.duplicateIds);
  },
  { permission: ['leads.update'] },
);
