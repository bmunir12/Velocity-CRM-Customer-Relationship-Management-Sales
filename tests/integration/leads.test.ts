import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase, type TestOrg, type TestUser } from '../helpers/db';
import { prisma } from '@/lib/prisma';
import { GET as listLeads, POST as createLead } from '@/app/api/v1/leads/route';
import { GET as getLead, PATCH as patchLead, DELETE as deleteLead } from '@/app/api/v1/leads/[id]/route';
import { POST as convertLeadRoute } from '@/app/api/v1/leads/[id]/convert/route';
import { POST as mergeLeadsRoute } from '@/app/api/v1/leads/merge/route';
import { POST as bulkLeadsRoute } from '@/app/api/v1/leads/bulk/route';
import { POST as restoreLeadRoute } from '@/app/api/v1/leads/[id]/restore/route';
import { GET as leadScoreRoute } from '@/app/api/v1/leads/[id]/score/route';
import { GET as duplicatesRoute } from '@/app/api/v1/leads/duplicates/route';
import { POST as createCompany } from '@/app/api/v1/companies/route';
import { POST as createContact } from '@/app/api/v1/contacts/route';
import { GET as listDeals } from '@/app/api/v1/deals/route';

describe('leads lifecycle', () => {
  let org: TestOrg;
  let manager: TestUser;
  let rep: TestUser;
  let managerCookie: string;
  let repCookie: string;

  const newLead = (cookie: string, overrides: Record<string, unknown> = {}) =>
    invoke(createLead, 'POST', '/api/v1/leads', {
      cookie,
      body: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', companyName: 'Analytical Engines', ...overrides },
    });

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    manager = await addMember(org.id, 'Sales Manager', org.roleIds, 'manager@acme.test', { firstName: 'Maya', lastName: 'Manager' });
    rep = await addMember(org.id, 'Sales Representative', org.roleIds, 'rep@acme.test', { firstName: 'Ravi', lastName: 'Rep' });
    managerCookie = await cookieFor(manager.id, org.id);
    repCookie = await cookieFor(rep.id, org.id);
  });

  it('creates leads with sequential numbers, defaults and audit entries', async () => {
    const first = await newLead(repCookie, { source: 'Referral', companyName: 'Analytical Engines' });
    expect(first.status).toBe(201);
    const lead = dataOf(first);
    expect(lead.leadNumber).toBe('LD-0001');
    expect(lead.status).toBe('New');
    expect(lead.ownerId).toBe(rep.id);
    expect(lead.email).toBe('ada@example.com');
    expect(lead.createdById).toBe(rep.id);

    const second = await newLead(repCookie, { firstName: 'Grace', lastName: 'Hopper', email: 'grace@example.com' });
    expect(dataOf(second).leadNumber).toBe('LD-0002');

    const audits = await prisma.auditLog.findMany({ where: { organizationId: org.id, module: 'leads', action: 'create' } });
    expect(audits).toHaveLength(2);
    expect(audits.some((a) => a.recordId === lead.id && a.userId === rep.id)).toBe(true);

    const list = await invoke(listLeads, 'GET', '/api/v1/leads?status=New', { cookie: repCookie });
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(2);
    expect(list.body.meta.total).toBe(2);
  });

  it('rejects invalid payloads with field-level validation errors', async () => {
    const res = await newLead(repCookie, { firstName: '   ', lastName: '', email: 'not-an-email' });
    expect(res.status).toBe(422);
    expect(res.body.errors || res.body.message).toBeTruthy();
    expect(JSON.stringify(res.body)).toMatch(/valid email/i);
    expect(await prisma.lead.count()).toBe(0);

    const lead = dataOf(await newLead(repCookie));
    const badPatch = await invoke(patchLead, 'PATCH', `/api/v1/leads/${lead.id}`, {
      cookie: repCookie,
      params: { id: lead.id },
      body: { status: '   ' },
    });
    expect(badPatch.status).toBe(422);
  });

  it('updates a lead, tracks status history and writes a diff to the audit log', async () => {
    const lead = dataOf(await newLead(repCookie, { status: 'New', jobTitle: 'Engineer' }));
    const res = await invoke(patchLead, 'PATCH', `/api/v1/leads/${lead.id}`, {
      cookie: repCookie,
      params: { id: lead.id },
      body: { status: 'Qualified', jobTitle: 'VP of Engineering', tags: ['priority', 'enterprise'] },
    });
    expect(res.status).toBe(200);
    const updated = dataOf(res);
    expect(updated.status).toBe('Qualified');
    expect(updated.jobTitle).toBe('VP of Engineering');
    expect(updated.tags.map((t: any) => t.name).sort()).toEqual(['enterprise', 'priority']);

    const audit = await prisma.auditLog.findFirst({ where: { organizationId: org.id, module: 'leads', action: 'update', recordId: lead.id } });
    expect(audit).not.toBeNull();
    expect(audit!.before).toContain('Engineer');
    expect(audit!.after).toContain('VP of Engineering');

    const tagRows = await prisma.recordTag.findMany({ where: { recordType: 'lead', recordId: lead.id } });
    expect(tagRows).toHaveLength(2);

    // replacing tags removes the old links
    const retagged = await invoke(patchLead, 'PATCH', `/api/v1/leads/${lead.id}`, {
      cookie: repCookie,
      params: { id: lead.id },
      body: { tags: ['enterprise'] },
    });
    expect(dataOf(retagged).tags.map((t: any) => t.name)).toEqual(['enterprise']);
  });

  it('converts a lead into a new contact, company and deal, and refuses double conversion', async () => {
    const lead = dataOf(await newLead(managerCookie, {
      email: 'ada@analytical.test',
      phone: '+1 415 555 0100',
      companyName: 'Analytical Engines',
      website: 'https://analytical.test',
      industry: 'Technology',
      estimatedBudget: 60000,
      source: 'Referral',
    }));

    const res = await invoke(convertLeadRoute, 'POST', `/api/v1/leads/${lead.id}/convert`, {
      cookie: managerCookie,
      params: { id: lead.id },
      body: { createDeal: true, dealName: 'Analytical Engines — Platform', dealValue: 48000 },
    });
    expect(res.status).toBe(201);
    const result = dataOf(res);
    expect(result.contactId).toBeTruthy();
    expect(result.companyId).toBeTruthy();
    expect(result.dealId).toBeTruthy();

    const [contact, company, deal] = await Promise.all([
      prisma.contact.findUniqueOrThrow({ where: { id: result.contactId } }),
      prisma.company.findUniqueOrThrow({ where: { id: result.companyId } }),
      prisma.deal.findUniqueOrThrow({ where: { id: result.dealId } }),
    ]);
    expect(contact.firstName).toBe('Ada');
    expect(contact.email).toBe('ada@analytical.test');
    expect(company.name).toBe('Analytical Engines');
    expect(company.website).toBe('https://analytical.test');
    expect(deal.name).toBe('Analytical Engines — Platform');
    expect(deal.value).toBe(48000);
    expect(deal.companyId).toBe(company.id);
    expect(deal.contactId).toBe(contact.id);
    expect(deal.leadId).toBe(lead.id);
    expect(deal.stageId).toBe(org.stages[0].id);
    expect(deal.probability).toBe(org.stages[0].probability);
    expect(deal.ownerId).toBe(manager.id);
    expect(result.lead.status).toBe('Converted');
    expect(result.lead.convertedAt).toBeTruthy();
    expect(result.lead.convertedContactId).toBe(contact.id);
    expect(result.lead.convertedCompanyId).toBe(company.id);
    expect(result.lead.convertedDealId).toBe(deal.id);

    // Stage history is recorded for the auto-created deal.
    const history = await prisma.dealStageHistory.findMany({ where: { dealId: deal.id } });
    expect(history).toHaveLength(1);
    expect(history[0].toStageId).toBe(org.stages[0].id);

    // The converted deal is visible through the deals API.
    const deals = await invoke(listDeals, 'GET', '/api/v1/deals', { cookie: managerCookie });
    expect(deals.body.data.map((d: any) => d.id)).toContain(deal.id);

    // Audit trail records the conversion.
    const audit = await prisma.auditLog.findFirst({ where: { organizationId: org.id, module: 'leads', action: 'convert', recordId: lead.id } });
    expect(audit).not.toBeNull();

    // Converting again is a conflict.
    const again = await invoke(convertLeadRoute, 'POST', `/api/v1/leads/${lead.id}/convert`, {
      cookie: managerCookie,
      params: { id: lead.id },
      body: { createDeal: true },
    });
    expect(again.status).toBe(409);
  });

  it('converts a lead onto existing contact/company records and can skip deal creation', async () => {
    const company = dataOf(await invoke(createCompany, 'POST', '/api/v1/companies', { cookie: managerCookie, body: { name: 'Existing Co' } }));
    const contact = dataOf(await invoke(createContact, 'POST', '/api/v1/contacts', {
      cookie: managerCookie,
      body: { firstName: 'Existing', lastName: 'Contact', email: 'existing@co.test', companyId: company.id },
    }));
    const lead = dataOf(await newLead(managerCookie, { firstName: 'Other', lastName: 'Person', companyName: 'Different Name' }));

    const res = await invoke(convertLeadRoute, 'POST', `/api/v1/leads/${lead.id}/convert`, {
      cookie: managerCookie,
      params: { id: lead.id },
      body: { createDeal: false, contactId: contact.id, companyId: company.id },
    });
    expect(res.status).toBe(201);
    const result = dataOf(res);
    expect(result.contactId).toBe(contact.id);
    expect(result.companyId).toBe(company.id);
    expect(result.dealId).toBeNull();
    expect(result.lead.status).toBe('Converted');
    expect(result.lead.convertedContactId).toBe(contact.id);
    expect(result.lead.convertedCompanyId).toBe(company.id);
    expect(result.lead.convertedDealId).toBeNull();
    // No duplicate company, contact or deal was created.
    expect(await prisma.company.count({ where: { organizationId: org.id } })).toBe(1);
    expect(await prisma.contact.count({ where: { organizationId: org.id } })).toBe(1);
    expect(await prisma.deal.count({ where: { organizationId: org.id } })).toBe(0);
  });

  it('merges duplicates into the primary lead and soft-deletes the duplicates', async () => {
    const primary = dataOf(await newLead(managerCookie, { firstName: 'Ada', lastName: 'Lovelace', phone: '+1 415 555 0100' }));
    const dup = dataOf(await newLead(managerCookie, { firstName: 'Ada', lastName: 'Lovelace', phone: '+1 415 555 0100', jobTitle: 'CTO', estimatedBudget: 90000 }));

    const res = await invoke(mergeLeadsRoute, 'POST', '/api/v1/leads/merge', {
      cookie: managerCookie,
      body: { primaryId: primary.id, duplicateIds: [dup.id] },
    });
    expect(res.status).toBe(200);
    const merged = dataOf(res);
    expect(merged.id).toBe(primary.id);
    expect(merged.jobTitle).toBe('CTO');
    expect(merged.estimatedBudget).toBe(90000);

    const dupRow = await prisma.lead.findUniqueOrThrow({ where: { id: dup.id } });
    expect(dupRow.deletedAt).not.toBeNull();
    expect(dupRow.description).toContain('Merged into');

    const list = await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: managerCookie });
    expect(list.body.data.map((l: any) => l.id)).toEqual([primary.id]);

    const noDup = await invoke(mergeLeadsRoute, 'POST', '/api/v1/leads/merge', {
      cookie: managerCookie,
      body: { primaryId: primary.id, duplicateIds: [] },
    });
    expect(noDup.status).toBe(422);
  });

  it('finds duplicate leads by email, phone or name', async () => {
    const lead = dataOf(await newLead(managerCookie, { email: 'dup@example.com', phone: '+1 212 555 0199' }));
    const byEmail = await invoke(duplicatesRoute, 'GET', '/api/v1/leads/duplicates?email=DUP@example.com', { cookie: managerCookie });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.data.map((l: any) => l.id)).toEqual([lead.id]);

    const byPhone = await invoke(duplicatesRoute, 'GET', `/api/v1/leads/duplicates?phone=${encodeURIComponent('+1 212 555 0199')}`, { cookie: managerCookie });
    expect(byPhone.body.data.map((l: any) => l.id)).toEqual([lead.id]);

    const excluded = await invoke(duplicatesRoute, 'GET', `/api/v1/leads/duplicates?email=dup@example.com&excludeId=${lead.id}`, { cookie: managerCookie });
    expect(excluded.body.data).toEqual([]);
  });

  it('supports bulk tag, update, assign, delete and restore', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      ids.push(dataOf(await newLead(managerCookie, { firstName: `Bulk${i}`, lastName: 'Lead', email: `bulk${i}@example.com` })).id);
    }
    const other = await addMember(org.id, 'Sales Representative', org.roleIds, 'other@acme.test');

    const tagged = await invoke(bulkLeadsRoute, 'POST', '/api/v1/leads/bulk', {
      cookie: managerCookie,
      body: { ids, action: 'add_tag', tag: 'VIP' },
    });
    expect(tagged.status).toBe(200);
    expect(dataOf(tagged)).toEqual({ affected: 3, skipped: 0 });
    const links = await prisma.recordTag.findMany({ where: { recordType: 'lead', recordId: { in: ids } }, include: { tag: true } });
    expect(links).toHaveLength(3);
    expect(links.every((l) => l.tag.name === 'VIP')).toBe(true);

    const updated = await invoke(bulkLeadsRoute, 'POST', '/api/v1/leads/bulk', {
      cookie: managerCookie,
      body: { ids, action: 'update', fields: { status: 'Qualified', source: 'Referral', jobTitle: 'ignored-field' } },
    });
    expect(dataOf(updated).affected).toBe(3);
    const qualified = await prisma.lead.findMany({ where: { id: { in: ids } } });
    expect(qualified.every((l) => l.status === 'Qualified' && l.source === 'Referral')).toBe(true);
    // Non-whitelisted fields are ignored by bulk update.
    expect(qualified.every((l) => l.jobTitle === null)).toBe(true);

    const assigned = await invoke(bulkLeadsRoute, 'POST', '/api/v1/leads/bulk', {
      cookie: managerCookie,
      body: { ids, action: 'assign', ownerId: other.id },
    });
    expect(dataOf(assigned).affected).toBe(3);
    const owned = await prisma.lead.findMany({ where: { id: { in: ids } } });
    expect(owned.every((l) => l.ownerId === other.id)).toBe(true);
    const notified = await prisma.notification.count({ where: { organizationId: org.id, userId: other.id, type: 'lead_assigned' } });
    expect(notified).toBe(3);

    const deleted = await invoke(bulkLeadsRoute, 'POST', '/api/v1/leads/bulk', {
      cookie: managerCookie,
      body: { ids, action: 'delete' },
    });
    expect(dataOf(deleted).affected).toBe(3);
    const activeList = await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: managerCookie });
    expect(activeList.body.meta.total).toBe(0);

    const restored = await invoke(bulkLeadsRoute, 'POST', '/api/v1/leads/bulk', {
      cookie: managerCookie,
      body: { ids, action: 'restore' },
    });
    expect(dataOf(restored).affected).toBe(3);
    const afterRestore = await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: managerCookie });
    expect(afterRestore.body.meta.total).toBe(3);

    // Unknown ids are reported as skipped rather than failing the batch.
    const partial = await invoke(bulkLeadsRoute, 'POST', '/api/v1/leads/bulk', {
      cookie: managerCookie,
      body: { ids: [ids[0], 'missing-id'], action: 'delete' },
    });
    expect(dataOf(partial)).toEqual({ affected: 1, skipped: 1 });
  });

  it('soft-deletes a lead, hides it from lists and restores it by id', async () => {
    const lead = dataOf(await newLead(managerCookie));
    const del = await invoke(deleteLead, 'DELETE', `/api/v1/leads/${lead.id}`, { cookie: managerCookie, params: { id: lead.id } });
    expect(del.status).toBe(200);
    expect(dataOf(del)).toEqual({ id: lead.id, deleted: true });

    const gone = await invoke(getLead, 'GET', `/api/v1/leads/${lead.id}`, { cookie: managerCookie, params: { id: lead.id } });
    expect(gone.status).toBe(404);
    const list = await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: managerCookie });
    expect(list.body.meta.total).toBe(0);

    const withDeleted = await invoke(getLead, 'GET', `/api/v1/leads/${lead.id}?includeDeleted=true`, { cookie: managerCookie, params: { id: lead.id } });
    expect(withDeleted.status).toBe(200);
    expect(dataOf(withDeleted).deletedAt).not.toBeNull();

    const restore = await invoke(restoreLeadRoute, 'POST', `/api/v1/leads/${lead.id}/restore`, { cookie: managerCookie, params: { id: lead.id } });
    expect(restore.status).toBe(200);
    expect(dataOf(restore).deletedAt).toBeNull();
    expect(dataOf(restore).id).toBe(lead.id);

    const restoreAgain = await invoke(restoreLeadRoute, 'POST', `/api/v1/leads/${lead.id}/restore`, { cookie: managerCookie, params: { id: lead.id } });
    expect(restoreAgain.status).toBe(404);
  });

  it('computes and persists a transparent lead score from the seeded scoring rules', async () => {
    const hot = dataOf(await newLead(managerCookie, {
      firstName: 'Hot',
      lastName: 'Lead',
      source: 'Referral',
      jobTitle: 'Chief Revenue Officer',
      industry: 'Software & SaaS',
      estimatedBudget: 80000,
    }));
    expect(hot.score).toBeGreaterThanOrEqual(65);
    expect(hot.rating).toBe('HOT');

    const breakdown = await invoke(leadScoreRoute, 'GET', `/api/v1/leads/${hot.id}/score`, { cookie: managerCookie, params: { id: hot.id } });
    expect(breakdown.status).toBe(200);
    const body = dataOf(breakdown);
    expect(body.score).toBe(hot.score);
    expect(body.rating).toBe('HOT');
    expect(body.factors.length).toBeGreaterThan(0);
    expect(body.factors.some((f: any) => f.matched && f.points > 0)).toBe(true);
    expect(body.thresholds).toEqual({ warm: 35, hot: 65 });

    const cold = dataOf(await newLead(managerCookie, { firstName: 'Cold', lastName: 'Lead', source: 'Cold Call', jobTitle: 'Intern', industry: 'Other' }));
    expect(cold.rating).toBe('COLD');
    expect(cold.score).toBeLessThan(35);
  });
});
