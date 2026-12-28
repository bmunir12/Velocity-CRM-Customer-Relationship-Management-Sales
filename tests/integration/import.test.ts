import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase, type TestOrg, type TestUser } from '../helpers/db';
import { prisma } from '@/lib/prisma';
import { POST as importLeads } from '@/app/api/v1/leads/import/route';
import { POST as importCompanies } from '@/app/api/v1/companies/import/route';
import { POST as importDeals } from '@/app/api/v1/deals/import/route';
import { POST as importProducts } from '@/app/api/v1/products/import/route';
import { GET as importMeta } from '@/app/api/v1/imports/meta/route';

const LEAD_MAP = {
  firstName: 'First Name',
  lastName: 'Last Name',
  email: 'Email',
  companyName: 'Company',
  source: 'Source',
  estimatedBudget: 'Budget',
  ownerEmail: 'Owner',
};

const LEAD_ROWS = [
  { 'First Name': 'Ada', 'Last Name': 'Lovelace', Email: 'ada@example.com', Company: 'Analytical Engines', Source: 'Referral', Budget: '$25,000', Owner: 'rep@acme.test' },
  { 'First Name': 'Grace', 'Last Name': 'Hopper', Email: 'grace@example.com', Company: 'Navy Systems', Source: 'Website', Budget: 'not-a-number', Owner: '' },
  { 'First Name': '', 'Last Name': 'NoFirst', Email: 'nofirst@example.com', Company: '', Source: '', Budget: '', Owner: '' },
  { 'First Name': 'Ada', 'Last Name': 'Lovelace', Email: 'ADA@example.com', Company: 'Analytical Engines', Source: 'Referral', Budget: '1000', Owner: '' },
  { 'First Name': 'Ghost', 'Last Name': 'Owner', Email: 'ghost@example.com', Company: '', Source: '', Budget: '', Owner: 'nobody@acme.test' },
  { 'First Name': 'Alan', 'Last Name': 'Turing', Email: 'alan@example.com', Company: 'Bletchley', Source: 'Event', Budget: '42000', Owner: 'rep@acme.test' },
];

describe('CSV/XLSX import pipeline', () => {
  let org: TestOrg;
  let owner: TestUser;
  let rep: TestUser;
  let cookie: string;

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    owner = await addMember(org.id, 'Organization Owner', org.roleIds, 'owner@acme.test');
    rep = await addMember(org.id, 'Sales Representative', org.roleIds, 'rep@acme.test');
    cookie = await cookieFor(owner.id, org.id);
  });

  const importCall = (handler: any, module: string, body: Record<string, unknown>, c = cookie) =>
    invoke(handler, 'POST', `/api/v1/${module}/import`, { cookie: c, body: { module, ...body } });

  it('previews a lead import with row numbers, field errors and duplicates without writing to the database', async () => {
    const res = await importCall(importLeads, 'leads', { mode: 'validate', rows: LEAD_ROWS, mapping: LEAD_MAP });
    expect(res.status).toBe(200);
    const preview = dataOf(res);
    expect(preview.module).toBe('leads');
    expect(preview.missingRequired).toEqual([]);
    expect(preview.summary).toEqual({ total: 6, valid: 2, duplicates: 1, invalid: 3 });

    // Errors reference the spreadsheet row number (header = row 1).
    const byRow = Object.fromEntries(preview.errors.map((e: any) => [e.rowNumber, e]));
    expect(Object.keys(byRow).map(Number).sort()).toEqual([3, 4, 6]);
    expect(byRow[3].field).toBe('estimatedBudget');
    expect(byRow[3].message).toMatch(/not a valid number/i);
    expect(byRow[4].field).toBe('firstName');
    expect(byRow[6].field).toBe('ownerEmail');
    expect(byRow[6].message).toMatch(/No active member/i);

    expect(preview.duplicatesPreview).toHaveLength(1);
    expect(preview.duplicatesPreview[0].rowNumber).toBe(5);
    expect(preview.duplicatesPreview[0].preview).toContain('Ada Lovelace');
    expect(preview.validPreview.map((v: any) => v.rowNumber)).toEqual([2, 7]);
    // Internal working keys are never leaked to the client.
    expect(preview._valid).toBeUndefined();
    expect(preview._duplicateRows).toBeUndefined();

    expect(await prisma.lead.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'import' } })).toBe(0);
  });

  it('commits valid rows, resolves owners and numbers, and honours duplicate strategies', async () => {
    const first = await importCall(importLeads, 'leads', { mode: 'commit', rows: LEAD_ROWS, mapping: LEAD_MAP, duplicateStrategy: 'skip' });
    expect(first.status).toBe(200);
    expect(dataOf(first)).toEqual({ module: 'leads', total: 6, imported: 2, skippedDuplicates: 1, skippedInvalid: 3, failed: [] });

    const leads = await prisma.lead.findMany({ where: { organizationId: org.id }, orderBy: { email: 'asc' } });
    expect(leads.map((l) => l.email)).toEqual(['ada@example.com', 'alan@example.com']);
    const ada = leads[0];
    expect(ada.firstName).toBe('Ada');
    expect(ada.lastName).toBe('Lovelace');
    expect(ada.companyName).toBe('Analytical Engines');
    expect(ada.source).toBe('Referral');
    expect(ada.estimatedBudget).toBe(25000);
    expect(ada.ownerId).toBe(rep.id);
    expect(ada.leadNumber).toMatch(/^LD-\d{4}$/);
    expect(ada.status).toBe('New');
    const alan = leads[1];
    expect(alan.estimatedBudget).toBe(42000);
    expect(alan.ownerId).toBe(rep.id);
    expect(alan.source).toBe('Event');
    expect(alan.leadNumber).not.toBe(ada.leadNumber);

    const audit = await prisma.auditLog.findFirst({ where: { organizationId: org.id, module: 'leads', action: 'import' } });
    expect(audit).not.toBeNull();
    expect(JSON.parse(audit!.after!)).toMatchObject({ total: 6, imported: 2, skippedDuplicates: 1, skippedInvalid: 3, failed: 0 });

    // Re-importing the same file skips the now-existing emails.
    const second = await importCall(importLeads, 'leads', { mode: 'commit', rows: LEAD_ROWS, mapping: LEAD_MAP, duplicateStrategy: 'skip' });
    expect(dataOf(second)).toEqual({ module: 'leads', total: 6, imported: 0, skippedDuplicates: 3, skippedInvalid: 3, failed: [] });
    expect(await prisma.lead.count()).toBe(2);

    // …unless the user explicitly chooses to import duplicates.
    const third = await importCall(importLeads, 'leads', { mode: 'commit', rows: LEAD_ROWS, mapping: LEAD_MAP, duplicateStrategy: 'import' });
    expect(dataOf(third)).toEqual({ module: 'leads', total: 6, imported: 3, skippedDuplicates: 0, skippedInvalid: 3, failed: [] });
    expect(await prisma.lead.count()).toBe(5);
  });

  it('requires the mandatory columns to be mapped before committing', async () => {
    const partialMap = { email: 'Email' };
    const validate = await importCall(importLeads, 'leads', { mode: 'validate', rows: LEAD_ROWS.slice(0, 1), mapping: partialMap });
    expect(validate.status).toBe(200);
    expect(dataOf(validate).missingRequired).toEqual(['First Name', 'Last Name']);

    const commit = await importCall(importLeads, 'leads', { mode: 'commit', rows: LEAD_ROWS.slice(0, 1), mapping: partialMap });
    expect(commit.status).toBe(422);
    expect(JSON.stringify(commit.body)).toMatch(/First Name/);
    expect(await prisma.lead.count()).toBe(0);
  });

  it('validates the request envelope (module, mode, strategies, non-empty ids)', async () => {
    const mismatch = await importCall(importLeads, 'leads', { module: 'companies', mode: 'validate', rows: [], mapping: {} });
    expect(mismatch.status).toBe(422);

    const badMode = await importCall(importLeads, 'leads', { mode: 'dry-run', rows: [], mapping: {} });
    expect(badMode.status).toBe(422);

    const badStrategy = await importCall(importLeads, 'leads', { mode: 'commit', rows: [], mapping: {}, duplicateStrategy: 'overwrite' });
    expect(badStrategy.status).toBe(422);

    const badMeta = await invoke(importMeta, 'GET', '/api/v1/imports/meta?module=unknown', { cookie });
    expect(badMeta.status).toBe(422);
  });

  it('serves import metadata, field definitions and a downloadable CSV template per module', async () => {
    const res = await invoke(importMeta, 'GET', '/api/v1/imports/meta?module=leads', { cookie });
    expect(res.status).toBe(200);
    const meta = dataOf(res);
    expect(meta.module).toBe('leads');
    const fields = Object.fromEntries(meta.fields.map((f: any) => [f.key, f]));
    expect(fields.firstName.required).toBe(true);
    expect(fields.lastName.required).toBe(true);
    expect(fields.email.required).toBe(false);
    expect(fields.ownerEmail.required).toBe(false);
    expect(fields.estimatedBudget.example).toBe('25000');
    expect(meta.template.split(/\r?\n/)[0]).toMatch(/First Name/);
    expect(meta.template.split(/\r?\n/)[0]).toMatch(/Last Name/);
    expect(meta.template).toContain('Owner Email');

    // Reps lack leads.import so they cannot even read import metadata.
    const repMeta = await invoke(importMeta, 'GET', '/api/v1/imports/meta?module=leads', { cookie: await cookieFor(rep.id, org.id) });
    expect(repMeta.status).toBe(403);
  });

  it('imports companies while flagging case-insensitive duplicates (in-file and against the database)', async () => {
    const rows = [
      { Company: 'Acme Industries', Website: 'https://acme.test', Industry: 'Technology' },
      { Company: 'Globex', Website: 'https://globex.test', Industry: 'Manufacturing' },
      { Company: 'ACME INDUSTRIES', Website: '', Industry: '' },
      { Company: '', Website: '', Industry: '' },
    ];
    const mapping = { name: 'Company', website: 'Website', industry: 'Industry' };
    const preview = await importCall(importCompanies, 'companies', { mode: 'validate', rows, mapping });
    expect(dataOf(preview).summary).toEqual({ total: 4, valid: 2, duplicates: 1, invalid: 1 });
    expect(dataOf(preview).duplicatesPreview[0]).toMatchObject({ rowNumber: 4, preview: 'ACME INDUSTRIES' });

    const commit = await importCall(importCompanies, 'companies', { mode: 'commit', rows, mapping });
    expect(dataOf(commit)).toMatchObject({ module: 'companies', total: 4, imported: 2, skippedDuplicates: 1, skippedInvalid: 1 });

    const companies = await prisma.company.findMany({ where: { organizationId: org.id }, orderBy: { name: 'asc' } });
    expect(companies.map((c) => c.name)).toEqual(['Acme Industries', 'Globex']);
    expect(companies[0].website).toBe('https://acme.test');
    expect(companies[0].ownerId).toBe(owner.id);

    // A second upload recognises the database duplicates.
    const again = await importCall(importCompanies, 'companies', { mode: 'validate', rows, mapping });
    expect(dataOf(again).summary).toEqual({ total: 4, valid: 0, duplicates: 3, invalid: 1 });
  });

  it('imports deals with company matching and stage lookup, falling back to the first stage', async () => {
    await prisma.company.create({ data: { organizationId: org.id, name: 'Acme Industries', companyNumber: 'CO-0001' } });
    const rows = [
      { 'Deal Name': 'Acme Expansion', Value: '$48,000', Company: 'acme industries', Stage: 'Qualified' },
      { 'Deal Name': 'Mystery Deal', Value: '1200', Company: 'Unknown Co', Stage: 'Not A Stage' },
      { 'Deal Name': 'Bad Value Deal', Value: 'a lot', Company: '', Stage: '' },
    ];
    const mapping = { name: 'Deal Name', value: 'Value', companyName: 'Company', stageName: 'Stage' };
    const preview = await importCall(importDeals, 'deals', { mode: 'validate', rows, mapping });
    expect(dataOf(preview).summary).toEqual({ total: 3, valid: 2, duplicates: 0, invalid: 1 });

    const commit = await importCall(importDeals, 'deals', { mode: 'commit', rows, mapping });
    const result = dataOf(commit);
    expect(result).toMatchObject({ module: 'deals', total: 3, imported: 2, skippedDuplicates: 0, skippedInvalid: 1 });
    expect(result.failed).toEqual([]);

    const deals = await prisma.deal.findMany({ where: { organizationId: org.id }, orderBy: { name: 'asc' } });
    expect(deals.map((d) => d.name)).toEqual(['Acme Expansion', 'Mystery Deal']);
    const acme = deals[0];
    expect(acme.value).toBe(48000);
    expect(acme.pipelineId).toBe(org.pipelineId);
    expect(acme.stageId).toBe(org.stages[2].id); // Qualified
    expect(acme.probability).toBe(org.stages[2].probability);
    const company = await prisma.company.findFirstOrThrow({ where: { organizationId: org.id, name: 'Acme Industries' } });
    expect(acme.companyId).toBe(company.id);
    expect(acme.dealNumber).toMatch(/^DL-\d{4}$/);

    const mystery = deals[1];
    expect(mystery.value).toBe(1200);
    expect(mystery.stageId).toBe(org.stages[0].id);
    expect(mystery.probability).toBe(org.stages[0].probability);
    expect(mystery.companyId).toBeNull();

    // Each imported deal starts with a stage-history entry.
    expect(await prisma.dealStageHistory.count({ where: { dealId: { in: deals.map((d) => d.id) } } })).toBe(2);
  });

  it('imports products, upper-casing SKUs and flagging duplicate or invalid rows', async () => {
    const rows = [
      { Product: 'Velocity Analytics', SKU: 'vac-ent', Price: '$1,200', Status: 'ACTIVE' },
      { Product: 'Duplicate SKU', SKU: 'VAC-ENT', Price: '100', Status: 'ACTIVE' },
      { Product: 'Bad Price', SKU: 'BAD-1', Price: 'free', Status: 'ACTIVE' },
      { Product: 'Bad Status', SKU: 'BAD-2', Price: '50', Status: 'ARCHIVED' },
    ];
    const mapping = { name: 'Product', sku: 'SKU', unitPrice: 'Price', status: 'Status' };
    const preview = await importCall(importProducts, 'products', { mode: 'validate', rows, mapping });
    expect(dataOf(preview).summary).toEqual({ total: 4, valid: 1, duplicates: 1, invalid: 2 });
    const errorRows = dataOf(preview).errors.map((e: any) => e.rowNumber).sort();
    expect(errorRows).toEqual([4, 5]);

    const commit = await importCall(importProducts, 'products', { mode: 'commit', rows, mapping });
    expect(dataOf(commit)).toMatchObject({ module: 'products', total: 4, imported: 1, skippedDuplicates: 1, skippedInvalid: 2 });

    const products = await prisma.product.findMany({ where: { organizationId: org.id } });
    expect(products).toHaveLength(1);
    expect(products[0].name).toBe('Velocity Analytics');
    expect(products[0].sku).toBe('VAC-ENT');
    expect(products[0].unitPrice).toBe(1200);
    expect(products[0].status).toBe('ACTIVE');

    // SKUs already present in the catalog are rejected as invalid on the next run.
    const again = await importCall(importProducts, 'products', { mode: 'validate', rows: rows.slice(0, 1), mapping });
    expect(dataOf(again).summary).toEqual({ total: 1, valid: 0, duplicates: 0, invalid: 1 });
    expect(dataOf(again).errors[0]).toMatchObject({ rowNumber: 2, field: 'sku' });
    expect(dataOf(again).errors[0].message).toMatch(/already exists/i);
  });
});
