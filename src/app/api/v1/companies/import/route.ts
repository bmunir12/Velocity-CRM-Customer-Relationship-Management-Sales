import { protectedRoute } from '@/lib/api';
import { handleImport } from '@/lib/route-actions';

export const POST = protectedRoute(
  async (req, ctx) => handleImport(req, ctx, 'companies'),
  { permission: ['companies.import'] },
);
