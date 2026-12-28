import { protectedRoute, ApiError } from '@/lib/api';
import { IMPORT_FIELDS, templateCsv, type ImportModule } from '@/lib/imports';

const MODULES: ImportModule[] = ['leads', 'contacts', 'companies', 'deals', 'products'];

/** Import metadata: fields, aliases, example rows and a downloadable CSV template for a module. */
export const GET = protectedRoute(
  async (req, ctx) => {
    const moduleName = (new URL(req.url).searchParams.get('module') || '') as ImportModule;
    if (!MODULES.includes(moduleName)) throw new ApiError(422, 'Select a valid module to import.');
    const allowed = {
      leads: ['leads.import'],
      contacts: ['contacts.import'],
      companies: ['companies.import'],
      deals: ['deals.import'],
      products: ['products.import'],
    }[moduleName];
    if (!allowed.some((p) => ctx.permissions.has(p))) throw new ApiError(403, 'You do not have permission to import this module.');
    return {
      module: moduleName,
      fields: IMPORT_FIELDS[moduleName].map((f) => ({ key: f.key, label: f.label, required: Boolean(f.required), aliases: f.aliases, example: f.example, hint: f.hint ?? null })),
      template: templateCsv(moduleName),
    };
  },
);
