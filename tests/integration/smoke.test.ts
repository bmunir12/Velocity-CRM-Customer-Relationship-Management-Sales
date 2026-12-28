import { describe, it, expect } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase } from '../helpers/db';
import { GET as listLeads, POST as createLeadRoute } from '@/app/api/v1/leads/route';
import { PATCH as updateLeadRoute, GET as getLeadRoute } from '@/app/api/v1/leads/[id]/route';

describe('API smoke', () => {
  it('creates and lists a lead through the route handlers', async () => {
    await resetTestDatabase();
    const org = await createTestOrg('Acme', 'acme');
    const rep = await addMember(org.id, 'Sales Representative', org.roleIds, 'rep@acme.test');
    const cookie = await cookieFor(rep.id, org.id);

    const created = await invoke(createLeadRoute, 'POST', '/api/v1/leads', {
      cookie,
      body: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', companyName: 'Analytical Engines' },
    });
    expect(created.status).toBe(201);
    const lead = dataOf(created);
    expect(lead.firstName).toBe('Ada');

    const list = await invoke(listLeads, 'GET', '/api/v1/leads', { cookie });
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);

    const fetched = await invoke(getLeadRoute, 'GET', `/api/v1/leads/${lead.id}`, { cookie, params: { id: lead.id } });
    expect(fetched.status).toBe(200);

    const patched = await invoke(updateLeadRoute, 'PATCH', `/api/v1/leads/${lead.id}`, {
      cookie,
      params: { id: lead.id },
      body: { status: 'Qualified' },
    });
    expect(patched.status).toBe(200);
    expect(dataOf(patched).status).toBe('Qualified');
  });
});
