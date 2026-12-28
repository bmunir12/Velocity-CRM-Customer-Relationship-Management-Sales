import { protectedRoute } from '@/lib/api';
import { deleteAttachment } from '@/lib/crm/productivity';

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => deleteAttachment(ctx, params.id),
  { anyPermission: ['leads.update', 'contacts.update', 'companies.update', 'deals.update', 'quotes.update', 'tasks.update'] },
);
