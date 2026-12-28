import { protectedRoute, jsonCreated } from '@/lib/api';
import { duplicateQuote } from '@/lib/crm/quotes';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => jsonCreated(await duplicateQuote(ctx, params.id)),
  { permission: ['quotes.create'] },
);
