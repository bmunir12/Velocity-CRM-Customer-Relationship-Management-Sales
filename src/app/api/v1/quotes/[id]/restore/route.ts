import { protectedRoute } from '@/lib/api';
import { restoreQuote } from '@/lib/crm/quotes';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => restoreQuote(ctx, params.id),
  { permission: ['quotes.delete'] },
);
