import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase, type TestOrg, type TestUser } from '../helpers/db';
import { prisma } from '@/lib/prisma';
import { GET as listLeads, POST as createLead } from '@/app/api/v1/leads/route';
import { PATCH as patchLead, DELETE as deleteLead } from '@/app/api/v1/leads/[id]/route';
import { POST as importLeads } from '@/app/api/v1/leads/import/route';
import { GET as exportLeads } from '@/app/api/v1/leads/export/route';
import { GET as listDeals, POST as createDeal } from '@/app/api/v1/deals/route';
import { PATCH as moveStage } from '@/app/api/v1/deals/[id]/stage/route';
import { GET as listRoles, POST as createRole } from '@/app/api/v1/roles/route';
import { GET as getOrganization, PATCH as patchOrganization } from '@/app/api/v1/organization/route';
import { GET as listAuditLogs } from '@/app/api/v1/audit-logs/route';
import { GET as listAutomations, POST as createAutomation } from '@/app/api/v1/automations/route';
import { GET as listScoringRules, POST as createScoringRule } from '@/app/api/v1/scoring-rules/route';
import { POST as createInvitation } from '@/app/api/v1/invitations/route';

describe('role-based access control', () => {
  let org: TestOrg;
  let owner: TestUser;
  let manager: TestUser;
  let rep: TestUser;
  let viewer: TestUser;
  let ownerCookie: string;
  let managerCookie: string;
  let repCookie: string;
  let viewerCookie: string;
  let managerLead: any;

  const leadBody = (overrides: Record<string, unknown> = {}) => ({
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    ...overrides,
  });

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    owner = await addMember(org.id, 'Organization Owner', org.roleIds, 'owner@acme.test');
    manager = await addMember(org.id, 'Sales Manager', org.roleIds, 'manager@acme.test');
    rep = await addMember(org.id, 'Sales Representative', org.roleIds, 'rep@acme.test');
    viewer = await addMember(org.id, 'Viewer', org.roleIds, 'viewer@acme.test');
    ownerCookie = await cookieFor(owner.id, org.id);
    managerCookie = await cookieFor(manager.id, org.id);
    repCookie = await cookieFor(rep.id, org.id);
    viewerCookie = await cookieFor(viewer.id, org.id);

    managerLead = dataOf(await invoke(createLead, 'POST', '/api/v1/leads', {
      cookie: managerCookie,
      body: leadBody({ firstName: 'Manager', lastName: 'Lead', email: 'manager.lead@example.com' }),
    }));
  });

  it('rejects unauthenticated API requests with 401', async () => {
    for (const [handler, method, path] of [
      [listLeads, 'GET', '/api/v1/leads'],
      [createLead, 'POST', '/api/v1/leads'],
      [listRoles, 'GET', '/api/v1/roles'],
      [listAuditLogs, 'GET', '/api/v1/audit-logs'],
    ] as const) {
      const res = await invoke(handler, method, path, method === 'POST' ? { body: leadBody() } : {});
      expect(res.status).toBe(401);
    }
  });

  it('treats the Viewer role as strictly read-only', async () => {
    expect((await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: viewerCookie })).status).toBe(200);
    expect((await invoke(listDeals, 'GET', '/api/v1/deals', { cookie: viewerCookie })).status).toBe(200);

    const writes = [
      await invoke(createLead, 'POST', '/api/v1/leads', { cookie: viewerCookie, body: leadBody() }),
      await invoke(patchLead, 'PATCH', `/api/v1/leads/${managerLead.id}`, { cookie: viewerCookie, params: { id: managerLead.id }, body: { status: 'Qualified' } }),
      await invoke(deleteLead, 'DELETE', `/api/v1/leads/${managerLead.id}`, { cookie: viewerCookie, params: { id: managerLead.id } }),
      await invoke(createDeal, 'POST', '/api/v1/deals', { cookie: viewerCookie, body: { name: 'Viewer deal' } }),
      await invoke(importLeads, 'POST', '/api/v1/leads/import', { cookie: viewerCookie, body: { module: 'leads', mode: 'validate', rows: [] } }),
    ];
    for (const res of writes) expect(res.status).toBe(403);

    const admin = [
      await invoke(exportLeads, 'GET', '/api/v1/leads/export?format=csv', { cookie: viewerCookie }),
      await invoke(listAuditLogs, 'GET', '/api/v1/audit-logs', { cookie: viewerCookie }),
      await invoke(listAutomations, 'GET', '/api/v1/automations', { cookie: viewerCookie }),
      await invoke(listRoles, 'GET', '/api/v1/roles', { cookie: viewerCookie }),
      await invoke(getOrganization, 'GET', '/api/v1/organization', { cookie: viewerCookie }),
      await invoke(listScoringRules, 'GET', '/api/v1/scoring-rules', { cookie: viewerCookie }),
    ];
    for (const res of admin) expect(res.status).toBe(403);

    // Nothing was modified by the read-only user.
    expect(await prisma.lead.count({ where: { organizationId: org.id } })).toBe(1);
    expect(await prisma.deal.count({ where: { organizationId: org.id } })).toBe(0);
  });

  it('limits sales reps to their own records and blocks admin surfaces', async () => {
    const own = await invoke(createLead, 'POST', '/api/v1/leads', { cookie: repCookie, body: leadBody({ email: 'own@example.com' }) });
    expect(own.status).toBe(201);
    const ownLead = dataOf(own);
    expect(ownLead.ownerId).toBe(rep.id);

    // Own record: editable and deletable.
    expect((await invoke(patchLead, 'PATCH', `/api/v1/leads/${ownLead.id}`, { cookie: repCookie, params: { id: ownLead.id }, body: { status: 'Working' } })).status).toBe(200);

    // Someone else's record: read allowed, write forbidden (record-level ownership).
    expect((await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: repCookie })).body.meta.total).toBe(2);
    const patchForeign = await invoke(patchLead, 'PATCH', `/api/v1/leads/${managerLead.id}`, { cookie: repCookie, params: { id: managerLead.id }, body: { status: 'Qualified' } });
    expect(patchForeign.status).toBe(403);
    const deleteForeign = await invoke(deleteLead, 'DELETE', `/api/v1/leads/${managerLead.id}`, { cookie: repCookie, params: { id: managerLead.id } });
    expect(deleteForeign.status).toBe(403);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: managerLead.id } })).status).toBe('New');

    // Admin surfaces are forbidden.
    const forbidden = [
      await invoke(listAuditLogs, 'GET', '/api/v1/audit-logs', { cookie: repCookie }),
      await invoke(listRoles, 'GET', '/api/v1/roles', { cookie: repCookie }),
      await invoke(createRole, 'POST', '/api/v1/roles', { cookie: repCookie, body: { name: 'Sneaky', permissions: ['leads.view'] } }),
      await invoke(getOrganization, 'GET', '/api/v1/organization', { cookie: repCookie }),
      await invoke(listAutomations, 'GET', '/api/v1/automations', { cookie: repCookie }),
      await invoke(createScoringRule, 'POST', '/api/v1/scoring-rules', { cookie: repCookie, body: { name: 'Sneaky', field: 'source', operator: 'equals', value: 'Referral', points: 50 } }),
      await invoke(createInvitation, 'POST', '/api/v1/invitations', { cookie: repCookie, body: { email: 'new@acme.test', roleId: org.roleIds['Viewer'] } }),
    ];
    for (const res of forbidden) expect(res.status).toBe(403);
    expect(await prisma.role.count({ where: { organizationId: org.id } })).toBe(8);
  });

  it('gives sales managers team-wide record access and sales tooling without user administration', async () => {
    const repLead = dataOf(await invoke(createLead, 'POST', '/api/v1/leads', { cookie: repCookie, body: leadBody({ email: 'rep.lead@example.com' }) }));

    // Managers hold <module>.manage_all so they can edit the rep's lead.
    const patched = await invoke(patchLead, 'PATCH', `/api/v1/leads/${repLead.id}`, { cookie: managerCookie, params: { id: repLead.id }, body: { status: 'Qualified' } });
    expect(patched.status).toBe(200);
    expect(dataOf(patched).status).toBe('Qualified');

    // Managers can move any rep-owned deal through the pipeline.
    const repDeal = dataOf(await invoke(createDeal, 'POST', '/api/v1/deals', { cookie: repCookie, body: { name: 'Rep deal', value: 20000 } }));
    const moved = await invoke(moveStage, 'PATCH', `/api/v1/deals/${repDeal.id}/stage`, {
      cookie: managerCookie,
      params: { id: repDeal.id },
      body: { stageId: org.stages[2].id },
    });
    expect(moved.status).toBe(200);
    expect(dataOf(moved).deal.stageId).toBe(org.stages[2].id);

    // Sales tooling is allowed.
    expect((await invoke(listAuditLogs, 'GET', '/api/v1/audit-logs', { cookie: managerCookie })).status).toBe(200);
    expect((await invoke(listAutomations, 'GET', '/api/v1/automations', { cookie: managerCookie })).status).toBe(200);
    expect((await invoke(listScoringRules, 'GET', '/api/v1/scoring-rules', { cookie: managerCookie })).status).toBe(200);
    expect((await invoke(createScoringRule, 'POST', '/api/v1/scoring-rules', { cookie: managerCookie, body: { name: 'Referral bonus', field: 'source', operator: 'equals', value: 'Referral', points: 15 } })).status).toBe(201);
    expect((await invoke(createAutomation, 'POST', '/api/v1/automations', { cookie: managerCookie, body: { name: 'Manager automation', triggerType: 'lead.created', actions: [{ type: 'create_task', title: 'Say hi' }] } })).status).toBe(201);

    // Organization administration is not.
    for (const res of [
      await invoke(listRoles, 'GET', '/api/v1/roles', { cookie: managerCookie }),
      await invoke(getOrganization, 'GET', '/api/v1/organization', { cookie: managerCookie }),
      await invoke(patchOrganization, 'PATCH', '/api/v1/organization', { cookie: managerCookie, body: { name: 'Hijacked' } }),
      await invoke(createInvitation, 'POST', '/api/v1/invitations', { cookie: managerCookie, body: { email: 'new@acme.test', roleId: org.roleIds['Viewer'] } }),
    ]) {
      expect(res.status).toBe(403);
    }
  });

  it('lets the organization owner administer roles, settings, members and audit logs', async () => {
    const rolesRes = await invoke(listRoles, 'GET', '/api/v1/roles', { cookie: ownerCookie });
    expect(rolesRes.status).toBe(200);
    const roles = dataOf(rolesRes);
    expect(Array.isArray(roles)).toBe(true);
    expect(roles).toHaveLength(8);
    expect(roles.every((r: any) => r.isSystem)).toBe(true);
    expect(roles.map((r: any) => r.name)).toContain('Organization Owner');

    const orgRes = await invoke(getOrganization, 'GET', '/api/v1/organization', { cookie: ownerCookie });
    expect(orgRes.status).toBe(200);
    expect(dataOf(orgRes).organization.name).toBe('Acme');
    expect(dataOf(orgRes).usage.activeMembers).toBe(4);

    const renamed = await invoke(patchOrganization, 'PATCH', '/api/v1/organization', {
      cookie: ownerCookie,
      body: { name: 'Acme Holdings', currency: 'USD', timezone: 'America/Los_Angeles', scoringWarmThreshold: 40, scoringHotThreshold: 80 },
    });
    expect(renamed.status).toBe(200);
    expect(dataOf(renamed).organization.name).toBe('Acme Holdings');
    expect(dataOf(renamed).organization.scoringWarmThreshold).toBe(40);

    const badThresholds = await invoke(patchOrganization, 'PATCH', '/api/v1/organization', {
      cookie: ownerCookie,
      body: { name: 'Acme Holdings', scoringWarmThreshold: 90, scoringHotThreshold: 80 },
    });
    expect(badThresholds.status).toBe(422);

    const audit = await invoke(listAuditLogs, 'GET', '/api/v1/audit-logs', { cookie: ownerCookie });
    expect(audit.status).toBe(200);
    expect(JSON.stringify(audit.body)).toContain('Acme Holdings');

    const invite = await invoke(createInvitation, 'POST', '/api/v1/invitations', {
      cookie: ownerCookie,
      body: { email: 'newcomer@acme.test', roleId: org.roleIds['Sales Representative'], title: 'SDR' },
    });
    expect(invite.status).toBe(201);
    const inviteData = dataOf(invite);
    expect(inviteData.invitation.email).toBe('newcomer@acme.test');
    expect(inviteData.invitation.status).toBe('PENDING');
    // No SMTP is configured in tests, so delivery must be reported honestly.
    expect(inviteData.emailDelivered).toBe(false);
  });

  it('enforces custom roles with only the permissions granted to them', async () => {
    const roleRes = await invoke(createRole, 'POST', '/api/v1/roles', {
      cookie: ownerCookie,
      body: { name: 'Lead Viewer', description: 'Can only read leads', permissions: ['leads.view'] },
    });
    expect(roleRes.status).toBe(201);
    const role = dataOf(roleRes);
    expect(role.name).toBe('Lead Viewer');
    expect(role.isSystem).toBe(false);
    expect(role.permissions).toEqual(['leads.view']);

    const auditor = await addMember(org.id, 'Lead Viewer', { ...org.roleIds, 'Lead Viewer': role.id }, 'auditor@acme.test');
    const auditorCookie = await cookieFor(auditor.id, org.id);
    expect(auditor.id).toBeTruthy();

    expect((await invoke(listLeads, 'GET', '/api/v1/leads', { cookie: auditorCookie })).status).toBe(200);
    expect((await invoke(createLead, 'POST', '/api/v1/leads', { cookie: auditorCookie, body: leadBody({ email: 'auditor@example.com' }) })).status).toBe(403);
    expect((await invoke(listDeals, 'GET', '/api/v1/deals', { cookie: auditorCookie })).status).toBe(403);
    expect((await invoke(deleteLead, 'DELETE', `/api/v1/leads/${managerLead.id}`, { cookie: auditorCookie, params: { id: managerLead.id } })).status).toBe(403);
  });

  it('rejects cross-origin state-changing requests', async () => {
    const badOrigin = await invoke(createLead, 'POST', '/api/v1/leads', {
      cookie: ownerCookie,
      body: leadBody(),
      headers: { origin: 'https://evil.example' },
    });
    expect(badOrigin.status).toBe(403);
    expect(JSON.stringify(badOrigin.body)).toMatch(/cross-site/i);

    const crossSite = await invoke(createLead, 'POST', '/api/v1/leads', {
      cookie: ownerCookie,
      body: leadBody(),
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(crossSite.status).toBe(403);

    // Same-origin requests pass normally.
    const ok = await invoke(createLead, 'POST', '/api/v1/leads', {
      cookie: ownerCookie,
      body: leadBody(),
      headers: { origin: 'http://localhost:3000' },
    });
    expect(ok.status).toBe(201);
    expect(await prisma.lead.count({ where: { organizationId: org.id } })).toBe(2);
  });
});
