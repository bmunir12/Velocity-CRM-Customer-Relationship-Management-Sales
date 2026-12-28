import { protectedRoute, ApiError } from '@/lib/api';
import { getTimeline } from '@/lib/crm/productivity';

const ENTITIES = ['lead', 'contact', 'company', 'deal'] as const;
type Entity = (typeof ENTITIES)[number];

/** Unified, reverse-chronological timeline for a lead, contact, company or deal. */
export const GET = protectedRoute(
  async (req, ctx) => {
    const q = new URL(req.url).searchParams;
    const entity = q.get('entity') as Entity | null;
    const id = q.get('id');
    if (!entity || !ENTITIES.includes(entity)) throw new ApiError(422, 'Specify a valid entity type (lead, contact, company or deal).');
    if (!id) throw new ApiError(422, 'Specify the record id.');
    return getTimeline(ctx, entity, id);
  },
  { anyPermission: ['leads.view', 'contacts.view', 'companies.view', 'deals.view'] },
);
