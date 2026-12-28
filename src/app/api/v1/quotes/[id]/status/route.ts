import { protectedRoute, readJson } from '@/lib/api';
import { quoteStatusSchema } from '@/lib/validation';
import { updateQuoteStatus } from '@/lib/crm/quotes';

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateQuoteStatus(ctx, params.id, (await readJson(req, quoteStatusSchema)).status),
  { permission: ['quotes.update'] },
);
