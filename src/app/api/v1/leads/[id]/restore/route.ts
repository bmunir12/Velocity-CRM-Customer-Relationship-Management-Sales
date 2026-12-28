import { protectedRoute } from '@/lib/api';
import { restoreLead } from '@/lib/crm/leads';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => restoreLead(ctx, params.id),
  { permission: ['leads.delete'] },
);
