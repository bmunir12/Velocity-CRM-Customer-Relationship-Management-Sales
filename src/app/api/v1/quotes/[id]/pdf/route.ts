import { protectedRoute, queryParam } from '@/lib/api';
import { renderQuotePdf } from '@/lib/crm/quotes';
import { fileResponse } from '@/lib/route';

/** Download the branded quotation PDF (inline when ?inline=true). */
export const GET = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const pdf = await renderQuotePdf(ctx, params.id);
    return fileResponse(pdf.buffer, pdf.fileName, 'application/pdf', queryParam(req, 'inline') === 'true' ? 'inline' : 'attachment');
  },
  { permission: ['quotes.view'] },
);
