import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase, type TestOrg, type TestUser } from '../helpers/db';
import { GET as listLeads, POST as createLead } from '@/app/api/v1/leads/route';
import { GET as getLead, PATCH as patchLead, DELETE as deleteLead } from '@/app/api/v1/leads/[id]/route';
import { GET as listDeals, POST as createDeal } from '@/app/api/v1/deals/route';
import { GET as getDeal, PATCH as patchDeal } from '@/app/api/v1/deals/[id]/route';
import { PATCH as moveDealStage } from '@/app/api/v1/deals/[id]/stage/route';
import { GET as listContacts, POST as createContact } from '@/app/api/v1/contacts/route';
import { GET as getContact } from '@/app/api/v1/contacts/[id]/route';
import { GET as listCompanies, POST as createCompany } from '@/app/api/v1/companies/route';
import { GET as getCompany } from '@/app/api/v1/companies/[id]/route';
import { POST as convertLead } from '@/app/api/v1/leads/[id]/convert/route';
import { GET as listTasks, POST as createTask } from '@/app/api/v1/tasks/route';
import { GET as globalSearch } from '@/app/api/v1/search/route';

interface Tenant {
  org: TestOrg;
  owner: TestUser;
  cookie: string;
}

async function createTenant(name: string, slug: string, email: string): Promise<Tenant> {
  const org = await createTestOrg(name, slug);
  const owner = await addMember(org.id, 'Organization Owner', org.roleIds, email);
  const cookie = await cookieFor(owner.id, org.id);
  return { org, owner, cookie };
}

describe('multi-tenant isolation', () => {
  let a: Tenant;
  let b: Tenant;
  let leadA: any;
  let dealA: any;
  let contactA: any;
  let companyA: any;

  beforeEach(async () => {
    await resetTestDatabase();
    a = await createTenant('Alpha Corp', 'alpha', 'owner@alpha.test');
    b = await createTenant('Beta Corp', 'beta', 'owner@beta.test');

    // Tenant A owns a complete set of records.
    leadA = dataOf(await invoke(createLead, 'POST', '/api/v1/leads', {
      cookie: a.cookie,
      body: { firstName: 'Alice', lastName: 'Alpha', email: 'alice@alpha.test', companyName: 'Alpha Secret Co' },
    }));
    companyA = dataOf(await invoke(createCompany, 'POST', '/api/v1/companies', {
      cookie: a.cookie,
      body: { name: 'Alpha Secret Co', website: 'https://alpha-secret.test' },
    }));
    contactA = dataOf(await invoke(createContact, 'POST', '/api/v1/contacts', {
      cookie: a.cookie,
      body: { firstName: 'Alice', lastName: 'Alpha', email: 'alice@alpha.test', companyId: companyA.id },
    }));
    dealA = dataOf(await invoke(createDeal, 'POST', '/api/v1/deals', {
      cookie: a.cookie,
      body: { name: 'Alpha Secret Deal', value: 75000, companyId: companyA.id, contactId: contactA.id, leadId: leadA.id },
    }));
    const taskRes = await invoke(createTask, 'POST', '/api/v1/tasks', {
      cookie: a.cookie,
      body: { title: 'Alpha follow-up call', leadId: leadA.id, assignedToId: a.owner.id },
    });
    expect(taskRes.status).toBe(201);
    expect(leadA.id).toBeTruthy();
    expect(dealA.id).toBeTruthy();
  });

  it('only lists records that belong to the caller’s organization', async () => {
    for (const [label, handler, path] of [
      ['leads', listLeads, '/api/v1/leads'],
      ['deals', listDeals, '/api/v1/deals'],
      ['contacts', listContacts, '/api/v1/contacts'],
      ['companies', listCompanies, '/api/v1/companies'],
      ['tasks', listTasks, '/api/v1/tasks'],
    ] as const) {
      const okA = await invoke(handler, 'GET', path, { cookie: a.cookie });
      expect(okA.status, label).toBe(200);
      expect(okA.body.data.length, label).toBeGreaterThan(0);
      expect(okA.body.meta.total, label).toBe(okA.body.data.length);

      const emptyB = await invoke(handler, 'GET', path, { cookie: b.cookie });
      expect(emptyB.status, label).toBe(200);
      expect(emptyB.body.data, label).toEqual([]);
      expect(emptyB.body.meta.total, label).toBe(0);
    }
  });

  it('returns 404 when another tenant requests a record by id', async () => {
    const cases = [
      await invoke(getLead, 'GET', `/api/v1/leads/${leadA.id}`, { cookie: b.cookie, params: { id: leadA.id } }),
      await invoke(getDeal, 'GET', `/api/v1/deals/${dealA.id}`, { cookie: b.cookie, params: { id: dealA.id } }),
      await invoke(getContact, 'GET', `/api/v1/contacts/${contactA.id}`, { cookie: b.cookie, params: { id: contactA.id } }),
      await invoke(getCompany, 'GET', `/api/v1/companies/${companyA.id}`, { cookie: b.cookie, params: { id: companyA.id } }),
    ];
    for (const res of cases) {
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain('Alpha Secret');
    }
    // The rightful owner can still read them.
    expect((await invoke(getLead, 'GET', `/api/v1/leads/${leadA.id}`, { cookie: a.cookie, params: { id: leadA.id } })).status).toBe(200);
    expect((await invoke(getDeal, 'GET', `/api/v1/deals/${dealA.id}`, { cookie: a.cookie, params: { id: dealA.id } })).status).toBe(200);
  });

  it('blocks cross-tenant updates, deletes and stage moves without modifying the record', async () => {
    const patch = await invoke(patchLead, 'PATCH', `/api/v1/leads/${leadA.id}`, {
      cookie: b.cookie,
      params: { id: leadA.id },
      body: { firstName: 'Hijacked' },
    });
    expect(patch.status).toBe(404);

    const del = await invoke(deleteLead, 'DELETE', `/api/v1/leads/${leadA.id}`, { cookie: b.cookie, params: { id: leadA.id } });
    expect(del.status).toBe(404);

    const patchDealRes = await invoke(patchDeal, 'PATCH', `/api/v1/deals/${dealA.id}`, {
      cookie: b.cookie,
      params: { id: dealA.id },
      body: { value: 1 },
    });
    expect(patchDealRes.status).toBe(404);

    const betaStage = b.org.stages[0].id;
    const move = await invoke(moveDealStage, 'PATCH', `/api/v1/deals/${dealA.id}/stage`, {
      cookie: b.cookie,
      params: { id: dealA.id },
      body: { stageId: betaStage },
    });
    expect(move.status).toBe(404);

    const untouched = dataOf(await invoke(getLead, 'GET', `/api/v1/leads/${leadA.id}`, { cookie: a.cookie, params: { id: leadA.id } }));
    expect(untouched.firstName).toBe('Alice');
    expect(untouched.deletedAt).toBeNull();
    const untouchedDeal = dataOf(await invoke(getDeal, 'GET', `/api/v1/deals/${dealA.id}`, { cookie: a.cookie, params: { id: dealA.id } }));
    expect(untouchedDeal.value).toBe(75000);
    expect(untouchedDeal.stageId).toBe(a.org.stages[0].id);
  });

  it('rejects cross-tenant references when creating or converting records', async () => {
    const leadWithForeignOwner = await invoke(createLead, 'POST', '/api/v1/leads', {
      cookie: b.cookie,
      body: { firstName: 'Cross', lastName: 'Tenant', ownerId: a.owner.id },
    });
    expect(leadWithForeignOwner.status).toBe(422);

    const dealWithForeignStage = await invoke(createDeal, 'POST', '/api/v1/deals', {
      cookie: b.cookie,
      body: { name: 'Cross pipeline deal', stageId: a.org.stages[0].id },
    });
    expect(dealWithForeignStage.status).toBe(422);

    const dealWithForeignCompany = await invoke(createDeal, 'POST', '/api/v1/deals', {
      cookie: b.cookie,
      body: { name: 'Cross company deal', companyId: companyA.id },
    });
    expect(dealWithForeignCompany.status).toBe(422);

    const dealWithForeignLead = await invoke(createDeal, 'POST', '/api/v1/deals', {
      cookie: b.cookie,
      body: { name: 'Cross lead deal', leadId: leadA.id },
    });
    expect(dealWithForeignLead.status).toBe(422);

    const taskWithForeignAssignee = await invoke(createTask, 'POST', '/api/v1/tasks', {
      cookie: b.cookie,
      body: { title: 'Cross task', assignedToId: a.owner.id },
    });
    expect(taskWithForeignAssignee.status).toBe(422);

    const convertForeign = await invoke(convertLead, 'POST', `/api/v1/leads/${leadA.id}/convert`, {
      cookie: b.cookie,
      params: { id: leadA.id },
      body: { createDeal: true },
    });
    expect(convertForeign.status).toBe(404);

    // Nothing leaked into tenant B.
    const bLeads = await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: b.cookie });
    expect(bLeads.body.data).toEqual([]);
    const bDeals = await invoke(listDeals, 'GET', '/api/v1/deals', { cookie: b.cookie });
    expect(bDeals.body.data).toEqual([]);
  });

  it('never returns another tenant’s records in global search', async () => {
    const searchB = await invoke(globalSearch, 'GET', '/api/v1/search?q=Alpha', { cookie: b.cookie });
    expect(searchB.status).toBe(200);
    expect(JSON.stringify(searchB.body)).not.toContain('Alpha Secret');
    expect(JSON.stringify(searchB.body)).not.toContain('alice@alpha.test');

    const searchA = await invoke(globalSearch, 'GET', '/api/v1/search?q=Alpha', { cookie: a.cookie });
    expect(searchA.status).toBe(200);
    expect(JSON.stringify(searchA.body)).toContain('Alpha Secret');
  });
});
