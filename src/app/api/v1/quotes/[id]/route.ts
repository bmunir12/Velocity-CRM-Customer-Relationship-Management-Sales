import { protectedRoute, readJson } from '@/lib/api';
import { quoteUpdateSchema } from '@/lib/validation';
import { getQuote, updateQuote, deleteQuote } from '@/lib/crm/quotes';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => getQuote(ctx, params.id),
  { permission: ['quotes.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => updateQuote(ctx, params.id, await readJson(req, quoteUpdateSchema)),
  { permission: ['quotes.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteQuote(ctx, params.id),
  { permission: ['quotes.delete'] },
);
