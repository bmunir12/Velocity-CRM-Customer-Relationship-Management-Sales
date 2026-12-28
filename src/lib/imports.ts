import 'server-only';
import { prisma } from '@/lib/prisma';
import type { AuthContext } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { companySchema, contactSchema, dealSchema, leadSchema, productSchema } from '@/lib/validation';
import { parseDateLoose, parseNumberLoose } from '@/lib/tabular';
import { createLead } from '@/lib/crm/leads';
import { createContact } from '@/lib/crm/contacts';
import { createCompany } from '@/lib/crm/companies';
import { createDeal } from '@/lib/crm/deals';
import { createProduct } from '@/lib/crm/products';
import { COMPANY_SIZES, INDUSTRIES, LEAD_RATINGS, LEAD_SOURCES, PRIORITIES, PRODUCT_TYPES } from '@/lib/constants';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export type ImportModule = 'leads' | 'contacts' | 'companies' | 'deals' | 'products';

export interface ImportFieldDef {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
  example: string;
  hint?: string;
}

export const IMPORT_FIELDS: Record<ImportModule, ImportFieldDef[]> = {
  leads: [
    { key: 'firstName', label: 'First Name', required: true, aliases: ['firstname', 'first name', 'given name', 'first'], example: 'Ayesha' },
    { key: 'lastName', label: 'Last Name', required: true, aliases: ['lastname', 'last name', 'surname', 'family name', 'last'], example: 'Khan' },
    { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'email address'], example: 'ayesha.khan@northwind.example' },
    { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'telephone', 'tel'], example: '+1 415 555 0142' },
    { key: 'mobile', label: 'Mobile', aliases: ['mobile', 'mobile number', 'cell'], example: '+1 415 555 0143' },
    { key: 'companyName', label: 'Company Name', aliases: ['company', 'company name', 'organization', 'account'], example: 'Northwind Traders' },
    { key: 'jobTitle', label: 'Job Title', aliases: ['title', 'job title', 'position', 'designation'], example: 'Head of Operations' },
    { key: 'website', label: 'Website', aliases: ['website', 'url', 'web'], example: 'https://northwind.example' },
    { key: 'city', label: 'City', aliases: ['city', 'town'], example: 'San Francisco' },
    { key: 'state', label: 'State', aliases: ['state', 'province', 'region'], example: 'CA' },
    { key: 'country', label: 'Country', aliases: ['country', 'nation'], example: 'United States' },
    { key: 'industry', label: 'Industry', aliases: ['industry', 'sector'], example: 'Technology', hint: `Suggested: ${INDUSTRIES.slice(0, 5).join(', ')}…` },
    { key: 'source', label: 'Source', aliases: ['source', 'lead source', 'channel'], example: 'Website', hint: `Suggested: ${LEAD_SOURCES.slice(0, 5).join(', ')}…` },
    { key: 'status', label: 'Status', aliases: ['status', 'lead status', 'stage'], example: 'New', hint: 'New, Contacted, Working, Qualified, Unqualified, Lost' },
    { key: 'rating', label: 'Rating', aliases: ['rating', 'temperature'], example: 'WARM', hint: LEAD_RATINGS.join(', ') },
    { key: 'estimatedBudget', label: 'Estimated Budget', aliases: ['budget', 'estimated budget', 'estimatedbudget', 'value', 'deal value'], example: '25000' },
    { key: 'expectedPurchaseDate', label: 'Expected Purchase Date', aliases: ['expected purchase date', 'expectedpurchasedate', 'purchase date', 'close date'], example: '2026-06-30' },
    { key: 'ownerEmail', label: 'Owner Email', aliases: ['owner', 'owner email', 'assigned to', 'assignee', 'owneremail'], example: 'owner@velocitycrm.test', hint: 'Must match an active member of your organization' },
    { key: 'description', label: 'Description', aliases: ['description', 'notes', 'note', 'comments'], example: 'Met at SaaS conference' },
  ],
  contacts: [
    { key: 'firstName', label: 'First Name', required: true, aliases: ['firstname', 'first name', 'given name', 'first'], example: 'Daniel' },
    { key: 'lastName', label: 'Last Name', required: true, aliases: ['lastname', 'last name', 'surname', 'family name', 'last'], example: 'Okafor' },
    { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'email address'], example: 'daniel.okafor@brightpath.example' },
    { key: 'secondaryEmail', label: 'Secondary Email', aliases: ['secondary email', 'secondaryemail', 'alt email'], example: '' },
    { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'telephone', 'work phone'], example: '+1 212 555 0110' },
    { key: 'mobile', label: 'Mobile', aliases: ['mobile', 'mobile number', 'cell'], example: '+1 212 555 0111' },
    { key: 'jobTitle', label: 'Job Title', aliases: ['title', 'job title', 'position', 'designation'], example: 'VP Finance' },
    { key: 'department', label: 'Department', aliases: ['department', 'dept'], example: 'Finance' },
    { key: 'companyName', label: 'Company Name', aliases: ['company', 'company name', 'account', 'organization'], example: 'BrightPath Logistics', hint: 'Existing companies are matched by name; unknown companies are created' },
    { key: 'city', label: 'City', aliases: ['city', 'town'], example: 'New York' },
    { key: 'state', label: 'State', aliases: ['state', 'province'], example: 'NY' },
    { key: 'country', label: 'Country', aliases: ['country'], example: 'United States' },
    { key: 'linkedin', label: 'LinkedIn', aliases: ['linkedin', 'linkedin url', 'linkedin profile'], example: '' },
    { key: 'ownerEmail', label: 'Owner Email', aliases: ['owner', 'owner email', 'assigned to', 'assignee', 'owneremail'], example: 'owner@velocitycrm.test' },
    { key: 'description', label: 'Description', aliases: ['description', 'notes', 'note'], example: 'Primary finance contact' },
  ],
  companies: [
    { key: 'name', label: 'Company Name', required: true, aliases: ['name', 'company', 'company name', 'account', 'organization'], example: 'BrightPath Logistics' },
    { key: 'website', label: 'Website', aliases: ['website', 'url', 'web', 'domain'], example: 'https://brightpath.example' },
    { key: 'industry', label: 'Industry', aliases: ['industry', 'sector'], example: 'Logistics' },
    { key: 'size', label: 'Size', aliases: ['size', 'company size', 'employees', 'headcount'], example: '51-200', hint: `Suggested: ${COMPANY_SIZES.join(', ')}` },
    { key: 'annualRevenue', label: 'Annual Revenue', aliases: ['annual revenue', 'annualrevenue', 'revenue'], example: '12000000' },
    { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'telephone', 'main phone'], example: '+1 212 555 0100' },
    { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'general email'], example: 'hello@brightpath.example' },
    { key: 'address', label: 'Address', aliases: ['address', 'street', 'address line 1'], example: '100 Harbor Way' },
    { key: 'city', label: 'City', aliases: ['city', 'town'], example: 'New York' },
    { key: 'state', label: 'State', aliases: ['state', 'province'], example: 'NY' },
    { key: 'country', label: 'Country', aliases: ['country'], example: 'United States' },
    { key: 'taxNumber', label: 'Tax Number', aliases: ['tax number', 'taxnumber', 'tax id', 'vat', 'ein'], example: 'US-84-1234567' },
    { key: 'ownerEmail', label: 'Owner Email', aliases: ['owner', 'owner email', 'assigned to', 'assignee', 'owneremail'], example: 'owner@velocitycrm.test' },
    { key: 'description', label: 'Description', aliases: ['description', 'notes', 'note'], example: 'Key logistics account' },
  ],
  deals: [
    { key: 'name', label: 'Deal Name', required: true, aliases: ['name', 'deal', 'deal name', 'opportunity', 'title'], example: 'BrightPath Fleet Analytics' },
    { key: 'value', label: 'Value', aliases: ['value', 'amount', 'deal value', 'revenue'], example: '48000' },
    { key: 'companyName', label: 'Company Name', aliases: ['company', 'company name', 'account'], example: 'BrightPath Logistics' },
    { key: 'contactEmail', label: 'Contact Email', aliases: ['contact email', 'contactemail', 'email'], example: 'daniel.okafor@brightpath.example' },
    { key: 'stageName', label: 'Stage', aliases: ['stage', 'stage name', 'status'], example: 'Qualified', hint: 'Matched by name within the pipeline; defaults to the first stage' },
    { key: 'pipelineName', label: 'Pipeline', aliases: ['pipeline', 'pipeline name'], example: 'Sales Pipeline', hint: 'Defaults to the default pipeline' },
    { key: 'expectedCloseDate', label: 'Expected Close Date', aliases: ['close date', 'expected close date', 'expectedclosedate', 'expected close'], example: '2026-08-15' },
    { key: 'source', label: 'Source', aliases: ['source', 'deal source', 'lead source'], example: 'Referral' },
    { key: 'type', label: 'Type', aliases: ['type', 'deal type'], example: 'New Business' },
    { key: 'priority', label: 'Priority', aliases: ['priority'], example: 'HIGH', hint: PRIORITIES.join(', ') },
    { key: 'ownerEmail', label: 'Owner Email', aliases: ['owner', 'owner email', 'assigned to', 'assignee', 'owneremail'], example: 'rep@velocitycrm.test' },
    { key: 'description', label: 'Description', aliases: ['description', 'notes', 'note'], example: 'Fleet analytics rollout' },
  ],
  products: [
    { key: 'name', label: 'Product Name', required: true, aliases: ['name', 'product', 'product name', 'item', 'service'], example: 'Velocity Analytics Cloud' },
    { key: 'sku', label: 'SKU', required: true, aliases: ['sku', 'code', 'product code', 'item code'], example: 'VAC-ENT' },
    { key: 'type', label: 'Type', aliases: ['type', 'product type'], example: 'PRODUCT', hint: PRODUCT_TYPES.join(', ') },
    { key: 'category', label: 'Category', aliases: ['category', 'group'], example: 'Software' },
    { key: 'unitPrice', label: 'Unit Price', aliases: ['unit price', 'unitprice', 'price', 'list price'], example: '1200' },
    { key: 'costPrice', label: 'Cost Price', aliases: ['cost price', 'costprice', 'cost'], example: '300' },
    { key: 'taxRate', label: 'Tax Rate %', aliases: ['tax', 'tax rate', 'taxrate', 'tax %'], example: '8.5' },
    { key: 'status', label: 'Status', aliases: ['status', 'active'], example: 'ACTIVE', hint: 'ACTIVE or INACTIVE' },
    { key: 'description', label: 'Description', aliases: ['description', 'notes', 'details'], example: 'Annual subscription per seat' },
  ],
};

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Suggest a mapping between uploaded headers and module fields. */
export function suggestMapping(module: ImportModule, headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const fields = IMPORT_FIELDS[module];
  for (const h of headers) {
    const n = norm(h);
    if (!n) continue;
    const match = fields.find((f) => norm(f.key) === n || norm(f.label) === n || f.aliases.some((a) => norm(a) === n));
    if (match && !Object.values(mapping).includes(h)) mapping[match.key] = h;
  }
  return mapping;
}

export function templateCsv(module: ImportModule): string {
  const fields = IMPORT_FIELDS[module];
  const header = fields.map((f) => f.label).join(',');
  const example = fields.map((f) => (/[",]/.test(f.example) ? `"${f.example.replace(/"/g, '""')}"` : f.example)).join(',');
  return `\uFEFF${header}\r\n${example}\r\n`;
}

function pick(row: Record<string, unknown>, mapping: Record<string, string>, key: string): string | null {
  const source = mapping[key];
  if (!source) return null;
  const v = row[source];
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

interface PreparedRow {
  rowNumber: number;
  data: Record<string, unknown>;
  error?: { field: string; message: string };
}

function mapOwner(ownerEmail: string | null, memberByEmail: Map<string, string>): { id?: string | null; error?: string } {
  if (!ownerEmail) return {};
  const id = memberByEmail.get(ownerEmail.toLowerCase());
  if (!id) return { error: `No active member found with email "${ownerEmail}".` };
  return { id };
}

async function prepareRows(ctx: AuthContext, module: ImportModule, rows: Array<Record<string, unknown>>, mapping: Record<string, string>) {
  const members = await prisma.organizationMember.findMany({ where: { organizationId: ctx.organizationId, status: 'ACTIVE' }, include: { user: { select: { email: true, id: true } } } });
  const memberByEmail = new Map(members.map((m) => [m.user.email.toLowerCase(), m.userId]));
  const [existingCompanies, existingContacts, pipelines, products] = await Promise.all([
    prisma.company.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null }, select: { id: true, name: true } }),
    prisma.contact.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null }, select: { id: true, email: true } }),
    prisma.pipeline.findMany({ where: { organizationId: ctx.organizationId }, include: { stages: { orderBy: { position: 'asc' } } }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] }),
    prisma.product.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null }, select: { sku: true } }),
  ]);
  const companyByName = new Map(existingCompanies.map((c) => [c.name.toLowerCase(), c.id]));
  const contactByEmail = new Map(existingContacts.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), c.id]));
  const existingSkus = new Set(products.map((p) => p.sku.toLowerCase()));

  const prepared: PreparedRow[] = [];
  rows.forEach((row, index) => {
    const rowNumber = index + 2; // header is row 1 in the source file
    const fail = (field: string, message: string) => prepared.push({ rowNumber, data: {}, error: { field, message } });
    try {
      if (module === 'leads') {
        const owner = mapOwner(pick(row, mapping, 'ownerEmail'), memberByEmail);
        if (owner.error) return fail('ownerEmail', owner.error);
        const budgetRaw = pick(row, mapping, 'estimatedBudget');
        const dateRaw = pick(row, mapping, 'expectedPurchaseDate');
        const input = {
          firstName: pick(row, mapping, 'firstName') ?? '',
          lastName: pick(row, mapping, 'lastName') ?? '',
          email: pick(row, mapping, 'email'),
          phone: pick(row, mapping, 'phone'),
          mobile: pick(row, mapping, 'mobile'),
          companyName: pick(row, mapping, 'companyName'),
          jobTitle: pick(row, mapping, 'jobTitle'),
          website: pick(row, mapping, 'website'),
          city: pick(row, mapping, 'city'),
          state: pick(row, mapping, 'state'),
          country: pick(row, mapping, 'country'),
          industry: pick(row, mapping, 'industry'),
          source: pick(row, mapping, 'source'),
          status: pick(row, mapping, 'status'),
          rating: (pick(row, mapping, 'rating') || 'COLD').toUpperCase(),
          estimatedBudget: budgetRaw === null ? null : parseNumberLoose(budgetRaw),
          expectedPurchaseDate: dateRaw === null ? null : parseDateLoose(dateRaw),
          description: pick(row, mapping, 'description'),
          ...(owner.id !== undefined ? { ownerId: owner.id } : {}),
        };
        if (budgetRaw !== null && input.estimatedBudget === null) return fail('estimatedBudget', `"${budgetRaw}" is not a valid number.`);
        if (dateRaw !== null && !input.expectedPurchaseDate) return fail('expectedPurchaseDate', `"${dateRaw}" is not a valid date.`);
        const parsed = leadSchema.safeParse(input);
        if (!parsed.success) return fail(parsed.error.issues[0].path.join('.') || '_row', parsed.error.issues[0].message);
        prepared.push({ rowNumber, data: parsed.data });
      } else if (module === 'contacts') {
        const owner = mapOwner(pick(row, mapping, 'ownerEmail'), memberByEmail);
        if (owner.error) return fail('ownerEmail', owner.error);
        const companyName = pick(row, mapping, 'companyName');
        const input = {
          firstName: pick(row, mapping, 'firstName') ?? '',
          lastName: pick(row, mapping, 'lastName') ?? '',
          email: pick(row, mapping, 'email'),
          secondaryEmail: pick(row, mapping, 'secondaryEmail'),
          phone: pick(row, mapping, 'phone'),
          mobile: pick(row, mapping, 'mobile'),
          jobTitle: pick(row, mapping, 'jobTitle'),
          department: pick(row, mapping, 'department'),
          city: pick(row, mapping, 'city'),
          state: pick(row, mapping, 'state'),
          country: pick(row, mapping, 'country'),
          linkedin: pick(row, mapping, 'linkedin'),
          description: pick(row, mapping, 'description'),
          ...(owner.id !== undefined ? { ownerId: owner.id } : {}),
        };
        const parsed = contactSchema.safeParse(input);
        if (!parsed.success) return fail(parsed.error.issues[0].path.join('.') || '_row', parsed.error.issues[0].message);
        prepared.push({ rowNumber, data: { ...parsed.data, _companyName: companyName } });
      } else if (module === 'companies') {
        const owner = mapOwner(pick(row, mapping, 'ownerEmail'), memberByEmail);
        if (owner.error) return fail('ownerEmail', owner.error);
        const revRaw = pick(row, mapping, 'annualRevenue');
        const input = {
          name: pick(row, mapping, 'name') ?? '',
          website: pick(row, mapping, 'website'),
          industry: pick(row, mapping, 'industry'),
          size: pick(row, mapping, 'size'),
          annualRevenue: revRaw === null ? null : parseNumberLoose(revRaw),
          phone: pick(row, mapping, 'phone'),
          email: pick(row, mapping, 'email'),
          address: pick(row, mapping, 'address'),
          city: pick(row, mapping, 'city'),
          state: pick(row, mapping, 'state'),
          country: pick(row, mapping, 'country'),
          taxNumber: pick(row, mapping, 'taxNumber'),
          description: pick(row, mapping, 'description'),
          ...(owner.id !== undefined ? { ownerId: owner.id } : {}),
        };
        if (revRaw !== null && input.annualRevenue === null) return fail('annualRevenue', `"${revRaw}" is not a valid number.`);
        const parsed = companySchema.safeParse(input);
        if (!parsed.success) return fail(parsed.error.issues[0].path.join('.') || '_row', parsed.error.issues[0].message);
        prepared.push({ rowNumber, data: parsed.data });
      } else if (module === 'deals') {
        const owner = mapOwner(pick(row, mapping, 'ownerEmail'), memberByEmail);
        if (owner.error) return fail('ownerEmail', owner.error);
        const valueRaw = pick(row, mapping, 'value');
        const dateRaw = pick(row, mapping, 'expectedCloseDate');
        const value = valueRaw === null ? 0 : parseNumberLoose(valueRaw);
        if (valueRaw !== null && value === null) return fail('value', `"${valueRaw}" is not a valid number.`);
        const closeDate = dateRaw === null ? null : parseDateLoose(dateRaw);
        if (dateRaw !== null && !closeDate) return fail('expectedCloseDate', `"${dateRaw}" is not a valid date.`);
        const input = {
          name: pick(row, mapping, 'name') ?? '',
          value: value ?? 0,
          expectedCloseDate: closeDate,
          source: pick(row, mapping, 'source'),
          type: pick(row, mapping, 'type'),
          priority: (pick(row, mapping, 'priority') || 'MEDIUM').toUpperCase(),
          description: pick(row, mapping, 'description'),
          ...(owner.id !== undefined ? { ownerId: owner.id } : {}),
        };
        const parsed = dealSchema.safeParse(input);
        if (!parsed.success) return fail(parsed.error.issues[0].path.join('.') || '_row', parsed.error.issues[0].message);
        prepared.push({
          rowNumber,
          data: {
            ...parsed.data,
            _companyName: pick(row, mapping, 'companyName'),
            _contactEmail: pick(row, mapping, 'contactEmail'),
            _stageName: pick(row, mapping, 'stageName'),
            _pipelineName: pick(row, mapping, 'pipelineName'),
          },
        });
      } else {
        const priceRaw = pick(row, mapping, 'unitPrice');
        const costRaw = pick(row, mapping, 'costPrice');
        const taxRaw = pick(row, mapping, 'taxRate');
        const sku = (pick(row, mapping, 'sku') || '').toUpperCase();
        const input = {
          name: pick(row, mapping, 'name') ?? '',
          sku,
          type: (pick(row, mapping, 'type') || 'PRODUCT').toUpperCase(),
          category: pick(row, mapping, 'category'),
          unitPrice: priceRaw === null ? 0 : parseNumberLoose(priceRaw),
          costPrice: costRaw === null ? 0 : parseNumberLoose(costRaw),
          taxRate: taxRaw === null ? 0 : parseNumberLoose(taxRaw),
          status: (pick(row, mapping, 'status') || 'ACTIVE').toUpperCase(),
          description: pick(row, mapping, 'description'),
        };
        if (input.unitPrice === null) return fail('unitPrice', `"${priceRaw}" is not a valid number.`);
        if (input.costPrice === null) return fail('costPrice', `"${costRaw}" is not a valid number.`);
        if (input.taxRate === null) return fail('taxRate', `"${taxRaw}" is not a valid number.`);
        const parsed = productSchema.safeParse(input);
        if (!parsed.success) return fail(parsed.error.issues[0].path.join('.') || '_row', parsed.error.issues[0].message);
        if (existingSkus.has(sku.toLowerCase())) return fail('sku', `A product with SKU "${sku}" already exists.`);
        prepared.push({ rowNumber, data: parsed.data });
      }
    } catch (err) {
      prepared.push({ rowNumber, data: {}, error: { field: '_row', message: err instanceof Error ? err.message : 'Could not read this row.' } });
    }
  });

  return { prepared, memberByEmail, companyByName, contactByEmail, pipelines, existingSkus };
}

/** Find duplicate rows within the upload / against the database for leads, contacts and companies. */
async function detectDuplicates(ctx: AuthContext, module: ImportModule, prepared: PreparedRow[]) {
  const duplicateIndexes = new Set<number>();
  const valid = prepared.filter((p) => !p.error);
  if (module === 'leads') {
    const emails = valid.map((v) => (v.data.email as string | null)?.toLowerCase()).filter(Boolean) as string[];
    const existing = emails.length ? await prisma.lead.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null, email: { in: emails, mode: 'insensitive' } }, select: { email: true } }) : [];
    const seenEmails = new Set(existing.map((e) => e.email!.toLowerCase()));
    const seenPhones = new Set<string>();
    for (const p of valid) {
      const email = (p.data.email as string | null)?.toLowerCase() ?? null;
      const phone = (p.data.phone as string | null) ?? null;
      if ((email && seenEmails.has(email)) || (phone && seenPhones.has(phone))) {
        duplicateIndexes.add(p.rowNumber);
      } else {
        if (email) seenEmails.add(email);
        if (phone) seenPhones.add(phone);
      }
    }
  } else if (module === 'contacts') {
    const emails = valid.map((v) => (v.data.email as string | null)?.toLowerCase()).filter(Boolean) as string[];
    const existing = emails.length ? await prisma.contact.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null, email: { in: emails, mode: 'insensitive' } }, select: { email: true } }) : [];
    const seenEmails = new Set(existing.map((e) => e.email!.toLowerCase()));
    for (const p of valid) {
      const email = (p.data.email as string | null)?.toLowerCase() ?? null;
      if (email && seenEmails.has(email)) duplicateIndexes.add(p.rowNumber);
      else if (email) seenEmails.add(email);
    }
  } else if (module === 'companies') {
    const existing = await prisma.company.findMany({ where: { organizationId: ctx.organizationId, deletedAt: null }, select: { name: true } });
    const seen = new Set(existing.map((e) => e.name.toLowerCase()));
    for (const p of valid) {
      const name = String(p.data.name).toLowerCase();
      if (seen.has(name)) duplicateIndexes.add(p.rowNumber);
      else seen.add(name);
    }
  } else if (module === 'products') {
    // SKUs that already exist in the database are rejected during row preparation (unique per organization),
    // so here we only flag SKUs repeated within the uploaded file (case-insensitive).
    const seen = new Set<string>();
    for (const p of valid) {
      const sku = String(p.data.sku ?? '').toLowerCase();
      if (!sku) continue;
      if (seen.has(sku)) duplicateIndexes.add(p.rowNumber);
      else seen.add(sku);
    }
  }
  return duplicateIndexes;
}

export async function validateImport(ctx: AuthContext, module: ImportModule, rows: Array<Record<string, unknown>>, mapping: Record<string, string>) {
  const missingRequired = IMPORT_FIELDS[module].filter((f) => f.required && !mapping[f.key]).map((f) => f.label);
  const { prepared } = await prepareRows(ctx, module, rows, mapping);
  const duplicateIndexes = await detectDuplicates(ctx, module, prepared);
  const valid: Array<{ rowNumber: number; data: Record<string, unknown> }> = [];
  const errors: Array<{ rowNumber: number; field: string; message: string }> = [];
  let duplicates = 0;
  for (const p of prepared) {
    if (p.error) errors.push({ rowNumber: p.rowNumber, ...p.error });
    else if (duplicateIndexes.has(p.rowNumber)) duplicates += 1;
    else valid.push({ rowNumber: p.rowNumber, data: p.data as Record<string, unknown> });
  }
  return {
    module,
    mapping,
    missingRequired,
    summary: { total: rows.length, valid: valid.length, duplicates, invalid: errors.length },
    errors: errors.slice(0, 200),
    duplicatesPreview: prepared.filter((p) => duplicateIndexes.has(p.rowNumber)).slice(0, 50).map((p) => ({ rowNumber: p.rowNumber, preview: previewRow(module, p.data) })),
    validPreview: valid.slice(0, 50).map((v) => ({ rowNumber: v.rowNumber, preview: previewRow(module, v.data) })),
    _valid: valid,
    _duplicateRows: prepared.filter((p) => duplicateIndexes.has(p.rowNumber)),
  };
}

function previewRow(module: ImportModule, data: Record<string, unknown>): string {
  if (module === 'deals' || module === 'companies' || module === 'products') return String(data.name ?? '');
  return `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim() + (data.email ? ` · ${data.email}` : '');
}

export async function commitImport(
  ctx: AuthContext,
  module: ImportModule,
  rows: Array<Record<string, unknown>>,
  mapping: Record<string, string>,
  duplicateStrategy: 'skip' | 'import',
) {
  const validation = await validateImport(ctx, module, rows, mapping);
  if (validation.missingRequired.length > 0) {
    throw new ApiError(422, `Map the required columns first: ${validation.missingRequired.join(', ')}.`);
  }
  const maxRows = 2000;
  if (rows.length > maxRows) throw new ApiError(422, `Imports are limited to ${maxRows} rows per file. Split the file and try again.`);

  const { prepared, companyByName, contactByEmail, pipelines } = await prepareRows(ctx, module, rows, mapping);
  const duplicateIndexes = await detectDuplicates(ctx, module, prepared);
  const rowsToImport = prepared.filter((p) => !p.error && (duplicateStrategy === 'import' || !duplicateIndexes.has(p.rowNumber)));

  let imported = 0;
  const failed: Array<{ rowNumber: number; message: string }> = [];
  for (const p of rowsToImport) {
    try {
      const d = p.data;
      if (module === 'leads') {
        await createLead(ctx, d as Parameters<typeof createLead>[1]);
      } else if (module === 'contacts') {
        let companyId = (d.companyId as string | null) ?? null;
        const companyName = d._companyName as string | null;
        if (!companyId && companyName) {
          companyId = companyByName.get(companyName.toLowerCase()) ?? null;
          if (!companyId) {
            const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { name: true } });
            void org;
            const created = await createCompany(ctx, { name: companyName });
            companyId = created.id;
            companyByName.set(companyName.toLowerCase(), companyId);
          }
        }
        const { _companyName, ...rest } = d;
        void _companyName;
        await createContact(ctx, { ...(rest as Parameters<typeof createContact>[1]), companyId });
      } else if (module === 'companies') {
        const created = await createCompany(ctx, d as Parameters<typeof createCompany>[1]);
        companyByName.set(created.name.toLowerCase(), created.id);
      } else if (module === 'deals') {
        let companyId: string | null = null;
        const companyName = d._companyName as string | null;
        if (companyName) {
          companyId = companyByName.get(companyName.toLowerCase()) ?? null;
          if (!companyId) companyId = (await prisma.company.findFirst({ where: { organizationId: ctx.organizationId, deletedAt: null, name: { equals: companyName, mode: 'insensitive' } }, select: { id: true } }))?.id ?? null;
        }
        let contactId: string | null = null;
        const contactEmail = (d._contactEmail as string | null)?.toLowerCase();
        if (contactEmail) {
          contactId = contactByEmail.get(contactEmail) ?? (await prisma.contact.findFirst({ where: { organizationId: ctx.organizationId, deletedAt: null, email: { equals: contactEmail, mode: 'insensitive' } }, select: { id: true } }))?.id ?? null;
        }
        const pipeline = (d._pipelineName ? pipelines.find((pl) => pl.name.toLowerCase() === String(d._pipelineName).toLowerCase()) : pipelines[0]) ?? pipelines[0];
        if (!pipeline) throw new Error('No pipeline exists yet. Create a pipeline before importing deals.');
        const stageName = d._stageName as string | null;
        const stage = (stageName ? pipeline.stages.find((s) => s.name.toLowerCase() === stageName.toLowerCase()) : undefined) ?? pipeline.stages[0];
        if (!stage) throw new Error('The selected pipeline has no stages.');
        const { _companyName, _contactEmail, _stageName, _pipelineName, ...rest } = d;
        void _companyName; void _contactEmail; void _stageName; void _pipelineName;
        await createDeal(ctx, { ...(rest as Parameters<typeof createDeal>[1]), companyId, contactId, pipelineId: pipeline.id, stageId: stage.id });
      } else {
        await createProduct(ctx, d as Parameters<typeof createProduct>[1]);
      }
      imported += 1;
    } catch (err) {
      failed.push({ rowNumber: p.rowNumber, message: err instanceof Error ? err.message : 'Import failed.' });
    }
  }

  const skippedInvalid = prepared.filter((p) => p.error).length;
  const skippedDuplicates = duplicateStrategy === 'skip' ? prepared.filter((p) => !p.error && duplicateIndexes.has(p.rowNumber)).length : 0;
  await writeAudit(actorFromCtx(ctx), { action: 'import', module, after: { total: rows.length, imported, skippedDuplicates, skippedInvalid, failed: failed.length } });
  return { module, total: rows.length, imported, skippedDuplicates, skippedInvalid, failed: failed.slice(0, 100) };
}
