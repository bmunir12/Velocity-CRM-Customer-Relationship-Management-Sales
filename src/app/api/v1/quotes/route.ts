import { protectedRoute, readJson, jsonCreated } from '@/lib/api';
import { quoteSchema } from '@/lib/validation';
import { listQuotes, createQuote } from '@/lib/crm/quotes';
import { listResponse } from '@/lib/route';

export const GET = protectedRoute(
  async (req, ctx) => listResponse(await listQuotes(ctx, new URL(req.url))),
  { permission: ['quotes.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => jsonCreated(await createQuote(ctx, await readJson(req, quoteSchema))),
  { permission: ['quotes.create'] },
);
