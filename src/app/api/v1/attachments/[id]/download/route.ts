import { protectedRoute } from '@/lib/api';
import { downloadAttachment } from '@/lib/crm/productivity';
import { fileResponse } from '@/lib/route';

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const file = await downloadAttachment(ctx, params.id);
    return fileResponse(file.buffer, file.fileName, file.mimeType, 'inline');
  },
  { anyPermission: ['leads.view', 'contacts.view', 'companies.view', 'deals.view', 'quotes.view', 'tasks.view'] },
);
