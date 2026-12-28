import { protectedRoute, ApiError, jsonCreated } from '@/lib/api';
import { listAttachments, uploadAttachment } from '@/lib/crm/productivity';

const KEYS = ['leadId', 'contactId', 'companyId', 'dealId', 'quoteId', 'taskId'] as const;

function pickEntity(source: { get?: (k: string) => unknown } | URLSearchParams, get: (k: string) => string | null) {
  const entity: Record<string, string | null> = {};
  for (const key of KEYS) {
    const value = get(key);
    if (value) entity[key] = value;
  }
  void source;
  return entity;
}

export const GET = protectedRoute(
  async (req, ctx) => {
    const q = new URL(req.url).searchParams;
    return listAttachments(ctx, pickEntity(q, (k) => q.get(k)));
  },
  { anyPermission: ['leads.view', 'contacts.view', 'companies.view', 'deals.view', 'quotes.view', 'tasks.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new ApiError(400, 'Upload must be sent as multipart form data.');
    }
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(422, 'Choose a file to upload.', { file: 'File is required.' });
    const entity = pickEntity({ get: (k) => form.get(k) }, (k) => {
      const v = form.get(k);
      return typeof v === 'string' && v ? v : null;
    });
    return jsonCreated(await uploadAttachment(ctx, file, entity));
  },
  { anyPermission: ['leads.update', 'contacts.update', 'companies.update', 'deals.update', 'quotes.update', 'tasks.update'] },
);
