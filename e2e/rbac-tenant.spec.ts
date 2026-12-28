import { test, expect } from '@playwright/test';
import { ACCOUNTS, apiAs, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Role-based access control and tenant isolation:
 *  - Viewer is strictly read-only (UI + API).
 *  - Sales reps can only edit records they own / unassigned, and cannot manage modules they lack.
 *  - Managers vs admins: what each role can manage, verified through API and UI gating.
 *  - A second organization (Lumen Labs) cannot read or mutate Velocity Demo data.
 */

function unwrap(body: any): any {
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  return body;
}

const asArray = (body: any): any[] => (Array.isArray(body) ? body : (body?.data ?? []));

test.describe('RBAC & multi-tenancy', () => {
  test('viewer has read-only access: UI hides write controls and the API rejects mutations with 403', async ({ browser }) => {
    test.setTimeout(180_000);
    const ownerApi = await apiAs(ACCOUNTS.owner);
    const viewerApi = await apiAs(ACCOUNTS.viewer);

    const viewerMe = unwrap(await readJson(await viewerApi.get('/api/v1/auth/me')));
    expect(viewerMe.user.email).toBe(ACCOUNTS.viewer);
    expect(viewerMe.membership.roleName).toBe('Viewer');
    expect(viewerMe.permissions).toContain('leads.view');
    expect(viewerMe.permissions).not.toContain('leads.create');
    expect(viewerMe.permissions).not.toContain('leads.update');
    expect(viewerMe.permissions).not.toContain('leads.export');
    expect(viewerMe.permissions).not.toContain('team.manage');

    const demoLeads = asArray(await readJson(await ownerApi.get('/api/v1/leads?pageSize=100')));
    expect(demoLeads.length).toBeGreaterThan(0);
    const target = demoLeads[0];
    const before = unwrap(await readJson(await ownerApi.get(`/api/v1/leads/${target.id}`)));
    expect(before.firstName).toBe(target.firstName);

    // ---- API: every write attempt is rejected with 403 ----
    const createRes = await viewerApi.post('/api/v1/leads', {
      data: { firstName: 'Viewer', lastName: 'Blocked', email: `viewer-blocked-${Date.now()}@example.test` },
    });
    expect(createRes.status()).toBe(403);

    const patchRes = await viewerApi.patch(`/api/v1/leads/${target.id}`, { data: { firstName: 'Hacked' } });
    expect(patchRes.status()).toBe(403);

    const deleteRes = await viewerApi.delete(`/api/v1/leads/${target.id}`);
    expect(deleteRes.status()).toBe(403);

    const importRes = await viewerApi.post('/api/v1/leads/import', { data: { module: 'leads', mode: 'validate', rows: [], mapping: {} } });
    expect(importRes.status()).toBe(403);

    const exportRes = await viewerApi.get('/api/v1/leads/export?format=csv');
    expect(exportRes.status()).toBe(403);

    const automationRes = await viewerApi.post('/api/v1/automations', {
      data: { name: `Viewer automation ${Date.now()}`, triggerType: 'lead.created', actions: [{ type: 'add_tag', tag: 'blocked' }] },
    });
    expect(automationRes.status()).toBe(403);

    const roleRes = await viewerApi.post('/api/v1/roles', { data: { name: `Viewer role ${Date.now()}`, permissions: ['leads.view'] } });
    expect(roleRes.status()).toBe(403);

    const teamRes = await viewerApi.post('/api/v1/teams', { data: { name: `Viewer team ${Date.now()}`, memberIds: [] } });
    expect(teamRes.status()).toBe(403);

    const targetRes = await viewerApi.post('/api/v1/targets', { data: { period: '2101-01', amount: 1000, userId: viewerMe.user.id } });
    expect(targetRes.status()).toBe(403);

    // Reads are still allowed and nothing was modified.
    const stillThere = unwrap(await readJson(await ownerApi.get(`/api/v1/leads/${target.id}`)));
    expect(stillThere.firstName).toBe(before.firstName);
    expect(stillThere.deletedAt).toBeNull();
    const exportAsOwner = await ownerApi.get('/api/v1/leads/export?format=csv');
    expect(exportAsOwner.status()).toBe(200);

    // ---- UI: read-only list and detail ----
    const { context, page } = await openAs(browser, ACCOUNTS.viewer);
    await page.goto('/leads');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toBeVisible();
    await expect(page.locator('table tbody tr')).toHaveCount(Math.min(20, 42));

    await expect(page.getByRole('button', { name: 'New lead', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0);

    // Row actions only offer "View lead" — no edit, delete or restore.
    const rowAction = page.getByRole('button', { name: /^Actions for / }).first();
    await expect(rowAction).toBeVisible();
    await rowAction.click();
    await expect(page.getByRole('menuitem', { name: 'View lead' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Edit lead' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Delete lead' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Detail page: no Edit / Convert controls.
    await page.goto(`/leads/${target.id}`);
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: `${target.firstName} ${target.lastName}` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Convert lead' })).toHaveCount(0);

    // Sales Team page: leaderboard is visible, management buttons are not.
    await page.goto('/team');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Sales Team', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Set target', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New target', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New team', exact: true })).toHaveCount(0);

    await context.close();
    await viewerApi.dispose();
    await ownerApi.dispose();
  });

  test('sales rep can only edit records they own and cannot manage roles, automation, teams or targets', async ({ browser }) => {
    test.setTimeout(180_000);
    const ownerApi = await apiAs(ACCOUNTS.owner);
    const repApi = await apiAs(ACCOUNTS.rep);

    const repMe = unwrap(await readJson(await repApi.get('/api/v1/auth/me')));
    expect(repMe.user.email).toBe(ACCOUNTS.rep);
    expect(repMe.membership.roleName).toBe('Sales Representative');
    expect(repMe.permissions).toContain('leads.update');
    expect(repMe.permissions).not.toContain('leads.manage_all');
    expect(repMe.permissions).not.toContain('leads.import');
    expect(repMe.permissions).toContain('leads.export');
    expect(repMe.permissions).not.toContain('automation.create');

    const demoLeads = asArray(await readJson(await ownerApi.get('/api/v1/leads?pageSize=100')));
    const otherLead = demoLeads.find((l: any) => l.ownerId && l.ownerId !== repMe.user.id);
    let ownLead = demoLeads.find((l: any) => l.ownerId === repMe.user.id);
    expect(otherLead, 'a lead owned by someone else should exist').toBeTruthy();
    if (!ownLead) {
      const created = unwrap(
        await readJson(
          await repApi.post('/api/v1/leads', {
            data: { firstName: 'Rep', lastName: unique('Owned'), email: `rep-owned-${Date.now()}@example.test` },
          }),
        ),
      );
      ownLead = created;
      demoLeads.push(created);
    }

    // ---- Record ownership: editing someone else's lead is forbidden ----
    const otherBefore = unwrap(await readJson(await ownerApi.get(`/api/v1/leads/${otherLead.id}`)));
    const forbiddenRes = await repApi.patch(`/api/v1/leads/${otherLead.id}`, { data: { description: 'rep-should-not-edit-this' } });
    expect(forbiddenRes.status()).toBe(403);
    const forbiddenBody = (await forbiddenRes.json()) as any;
    expect(String(forbiddenBody.message)).toMatch(/only modify records that you own/i);

    const otherAfter = unwrap(await readJson(await ownerApi.get(`/api/v1/leads/${otherLead.id}`)));
    expect(otherAfter.description).toBe(otherBefore.description ?? null);

    // Deleting someone else's lead is forbidden too.
    const otherDeleteRes = await repApi.delete(`/api/v1/leads/${otherLead.id}`);
    expect(otherDeleteRes.status()).toBe(403);
    const otherStillExists = await ownerApi.get(`/api/v1/leads/${otherLead.id}`);
    expect(otherStillExists.status()).toBe(200);

    // Editing a lead the rep owns succeeds; restore the original value afterwards.
    const note = `Rep ownership edit ${unique('Note')}`;
    const ownPatch = await repApi.patch(`/api/v1/leads/${ownLead.id}`, { data: { description: note } });
    expect(ownPatch.status(), `own-lead patch failed: ${ownPatch.status()} ${await ownPatch.text()}`).toBeLessThan(300);
    const ownAfter = unwrap(await readJson(await ownerApi.get(`/api/v1/leads/${ownLead.id}`)));
    expect(ownAfter.description).toBe(note);
    const restore = await repApi.patch(`/api/v1/leads/${ownLead.id}`, { data: { description: ownLead.description ?? null } });
    expect(restore.ok()).toBeTruthy();

    // ---- Module permissions ----
    expect((await repApi.get('/api/v1/leads/export?format=csv')).status()).toBe(200);
    expect((await repApi.post('/api/v1/leads/import', { data: { module: 'leads', mode: 'validate', rows: [], mapping: {} } })).status()).toBe(403);
    expect((await repApi.get('/api/v1/roles')).status()).toBe(403);
    expect((await repApi.get('/api/v1/audit-logs?pageSize=5')).status()).toBe(403);
    expect((await repApi.get('/api/v1/automations')).status()).toBe(403);
    expect(
      (
        await repApi.post('/api/v1/automations', {
          data: { name: `Rep automation ${Date.now()}`, triggerType: 'lead.created', actions: [{ type: 'add_tag', tag: 'blocked' }] },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await repApi.post('/api/v1/teams', {
          data: { name: `Rep team ${Date.now()}`, memberIds: [] },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await repApi.post('/api/v1/targets', {
          data: { period: '2101-02', amount: 5000, userId: repMe.user.id },
        })
      ).status(),
    ).toBe(403);
    // Reps can still read the leaderboard / team board and notifications.
    expect((await repApi.get('/api/v1/leaderboard')).status()).toBe(200);
    expect((await repApi.get('/api/v1/notifications?pageSize=5')).status()).toBe(200);

    // ---- UI gating as the rep ----
    const { context, page } = await openAs(browser, ACCOUNTS.rep);

    await page.goto('/leads');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'New lead', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);

    // Leads actions still offer "Edit lead" (ownership is enforced server-side), never "Restore".
    await page.getByRole('button', { name: /^Actions for / }).first().click();
    await expect(page.getByRole('menuitem', { name: 'Edit lead' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Automation is not available to reps.
    await page.goto('/automation');
    await expectAppReady(page);
    await expect(page.getByRole('button', { name: 'New automation', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Actions for automation / })).toHaveCount(0);

    // Sales Team: can see the board, cannot manage teams or targets.
    await page.goto('/team');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Sales Team', exact: true })).toBeVisible();
    await expect(page.getByRole('tablist', { name: 'Sales team sections' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Set target', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New target', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New team', exact: true })).toHaveCount(0);

    // Settings: roles tab isn't permitted → falls back to the first allowed tab (profile).
    await page.goto('/settings?tab=roles');
    await expectAppReady(page);
    await expect(page).toHaveURL(/\/settings\?tab=profile/);
    await expect(page.getByRole('heading', { name: 'Profile & security', exact: true })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Settings sections' });
    await expect(nav.getByRole('button', { name: 'Roles & permissions', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Audit log', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Organization', exact: true })).toHaveCount(0);

    await context.close();
    await repApi.dispose();
    await ownerApi.dispose();
  });

  test('manager can manage the pipeline and team but not roles, members, organization settings or automation creation restrictions; admin can', async ({ browser }) => {
    test.setTimeout(180_000);
    const ownerApi = await apiAs(ACCOUNTS.owner);
    const managerApi = await apiAs(ACCOUNTS.manager);
    const adminApi = await apiAs(ACCOUNTS.admin);

    const managerMe = unwrap(await readJson(await managerApi.get('/api/v1/auth/me')));
    expect(managerMe.user.email).toBe(ACCOUNTS.manager);
    expect(managerMe.membership.roleName).toBe('Sales Manager');
    expect(managerMe.permissions).toContain('leads.manage_all');
    expect(managerMe.permissions).toContain('team.manage');
    expect(managerMe.permissions).toContain('automation.create');
    expect(managerMe.permissions).toContain('audit.view');
    expect(managerMe.permissions).not.toContain('roles.view');
    expect(managerMe.permissions).not.toContain('roles.manage');
    expect(managerMe.permissions).not.toContain('users.manage');
    expect(managerMe.permissions).not.toContain('settings.update');

    const adminMe = unwrap(await readJson(await adminApi.get('/api/v1/auth/me')));
    expect(adminMe.user.email).toBe(ACCOUNTS.admin);
    expect(adminMe.membership.roleName).toBe('Administrator');
    expect(adminMe.permissions).toContain('roles.manage');
    expect(adminMe.permissions).toContain('users.manage');
    expect(adminMe.permissions).toContain('settings.update');

    // ---- Manager: forbidden management endpoints ----
    expect((await managerApi.get('/api/v1/roles')).status()).toBe(403);
    expect((await managerApi.post('/api/v1/roles', { data: { name: `Manager role ${Date.now()}`, permissions: ['leads.view'] } })).status()).toBe(403);
    expect((await managerApi.get('/api/v1/organization')).status()).toBe(403);
    expect((await managerApi.patch('/api/v1/organization', { data: { name: 'Manager Renamed Org' } })).status()).toBe(403);
    expect((await managerApi.get('/api/v1/invitations')).status()).toBe(403);
    expect((await managerApi.post('/api/v1/invitations', { data: { email: `mgr-invite-${Date.now()}@example.test`, roleId: 'x' } })).status()).toBe(403);

    // ---- Manager: allowed endpoints ----
    expect((await managerApi.get('/api/v1/audit-logs?pageSize=5')).status()).toBe(200);
    expect((await managerApi.get('/api/v1/automations')).status()).toBe(200);
    expect((await managerApi.get('/api/v1/leaderboard')).status()).toBe(200);
    expect((await managerApi.get('/api/v1/targets')).status()).toBe(200);
    expect((await managerApi.get('/api/v1/teams')).status()).toBe(200);
    expect((await managerApi.get('/api/v1/leads/export?format=csv')).status()).toBe(200);

    // Manager has leads.manage_all → can edit a lead owned by someone else.
    const demoLeads = asArray(await readJson(await ownerApi.get('/api/v1/leads?pageSize=100')));
    const otherLead = demoLeads.find((l: any) => l.ownerId && l.ownerId !== managerMe.user.id);
    expect(otherLead).toBeTruthy();
    const originalDesc = otherLead.description ?? null;
    const managerNote = `Manager edit ${unique('Note')}`;
    const managerPatch = await managerApi.patch(`/api/v1/leads/${otherLead.id}`, { data: { description: managerNote } });
    expect(managerPatch.status()).toBe(200);
    const afterManager = unwrap(await readJson(await ownerApi.get(`/api/v1/leads/${otherLead.id}`)));
    expect(afterManager.description).toBe(managerNote);
    const restorePatch = await managerApi.patch(`/api/v1/leads/${otherLead.id}`, { data: { description: originalDesc } });
    expect(restorePatch.status()).toBe(200);

    // ---- Admin: can manage roles, view org & invitations ----
    expect((await adminApi.get('/api/v1/roles')).status()).toBe(200);
    expect((await adminApi.get('/api/v1/organization')).status()).toBe(200);
    expect((await adminApi.get('/api/v1/invitations')).status()).toBe(200);

    const roleName = `E2E Admin Role ${unique('Role')}`;
    const roleCreate = await adminApi.post('/api/v1/roles', {
      data: { name: roleName, description: 'Created by an administrator during RBAC checks.', permissions: ['leads.view', 'reports.view'] },
    });
    expect(roleCreate.status()).toBe(201);
    const createdRole = unwrap(await readJson(roleCreate));
    expect(createdRole.name).toBe(roleName);
    expect(createdRole.permissions.sort()).toEqual(['leads.view', 'reports.view']);
    const roleDelete = await adminApi.delete(`/api/v1/roles/${createdRole.id}`);
    expect(roleDelete.ok()).toBeTruthy();

    // ---- UI: manager ----
    const managerCtx = await openAs(browser, ACCOUNTS.manager);
    const managerPage = managerCtx.page;

    await managerPage.goto('/team');
    await expectAppReady(managerPage);
    await expect(managerPage.getByRole('heading', { name: 'Sales Team', exact: true })).toBeVisible();
    await expect(managerPage.getByRole('button', { name: 'Set target', exact: true })).toBeVisible();
    await managerPage.getByRole('tablist', { name: 'Sales team sections' }).getByRole('tab', { name: 'Targets', exact: true }).click();
    await expect(managerPage.getByRole('button', { name: 'New target', exact: true })).toBeVisible();
    await managerPage.getByRole('tablist', { name: 'Sales team sections' }).getByRole('tab', { name: /^Teams/ }).click();
    await expect(managerPage.getByRole('button', { name: 'New team', exact: true })).toBeVisible();

    await managerPage.goto('/automation');
    await expectAppReady(managerPage);
    await expect(managerPage.getByRole('heading', { name: 'Automation', exact: true })).toBeVisible();
    await expect(managerPage.getByRole('button', { name: 'New automation', exact: true })).toBeVisible();

    // Manager can see the audit log but not roles / members / organization settings.
    await managerPage.goto('/settings?tab=audit');
    await expectAppReady(managerPage);
    await expect(managerPage.getByRole('heading', { name: 'Audit log', exact: true })).toBeVisible();
    const managerNav = managerPage.getByRole('navigation', { name: 'Settings sections' });
    await expect(managerNav.getByRole('button', { name: 'Audit log', exact: true })).toBeVisible();
    await expect(managerNav.getByRole('button', { name: 'Roles & permissions', exact: true })).toHaveCount(0);
    await expect(managerNav.getByRole('button', { name: 'Members & invitations', exact: true })).toHaveCount(0);
    await expect(managerNav.getByRole('button', { name: 'Organization', exact: true })).toHaveCount(0);

    await managerPage.goto('/settings?tab=roles');
    await expectAppReady(managerPage);
    await expect(managerPage).toHaveURL(/\/settings\?tab=profile/);
    await expect(managerPage.getByRole('heading', { name: 'Profile & security', exact: true })).toBeVisible();

    await managerCtx.context.close();

    // ---- UI: admin ----
    const adminCtx = await openAs(browser, ACCOUNTS.admin);
    const adminPage = adminCtx.page;

    await adminPage.goto('/settings?tab=roles');
    await expectAppReady(adminPage);
    await expect(adminPage).toHaveURL(/\/settings\?tab=roles/);
    await expect(adminPage.getByRole('heading', { name: 'Roles & permissions', exact: true })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'New role', exact: true })).toBeVisible();

    await adminPage.goto('/settings?tab=members');
    await expectAppReady(adminPage);
    await expect(adminPage.getByRole('heading', { name: 'Members & invitations', exact: true })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'Invite member', exact: true }).first()).toBeVisible();

    await adminPage.goto('/settings?tab=organization');
    await expectAppReady(adminPage);
    await expect(adminPage.getByRole('heading', { name: 'Organization', exact: true })).toBeVisible();
    await expect(adminPage.locator('#org-name')).toBeEnabled();

    await adminCtx.context.close();
    await adminApi.dispose();
    await managerApi.dispose();
    await ownerApi.dispose();
  });

  test('tenant isolation: Lumen Labs cannot read, search or mutate Velocity Demo records in any module', async ({ browser }) => {
    test.setTimeout(180_000);
    const demoApi = await apiAs(ACCOUNTS.owner);
    const lumenApi = await apiAs(ACCOUNTS.lumenOwner);

    // ---- Identity checks ----
    const lumenMe = unwrap(await readJson(await lumenApi.get('/api/v1/auth/me')));
    expect(lumenMe.user.email).toBe(ACCOUNTS.lumenOwner);
    expect(lumenMe.organization.name).toBe('Lumen Labs');
    expect(lumenMe.organizations).toHaveLength(1);
    expect(lumenMe.organizations[0].name).toBe('Lumen Labs');
    expect(lumenMe.permissions).toContain('leads.view');

    // ---- Collect records from both organizations ----
    const listOf = async (api: Awaited<ReturnType<typeof apiAs>>, path: string) => {
      const body = await readJson(await api.get(path));
      return { rows: asArray(body) as any[], total: Number(body?.meta?.total ?? asArray(body).length) };
    };

    const demoLeads = await listOf(demoApi, '/api/v1/leads?pageSize=100');
    const demoDeals = await listOf(demoApi, '/api/v1/deals?pageSize=100');
    const demoCompanies = await listOf(demoApi, '/api/v1/companies?pageSize=100');
    const demoContacts = await listOf(demoApi, '/api/v1/contacts?pageSize=100');
    const demoTasks = await listOf(demoApi, '/api/v1/tasks?pageSize=100');
    const demoQuotes = await listOf(demoApi, '/api/v1/quotes?pageSize=100');
    const demoTeams = asArray(unwrap(await readJson(await demoApi.get('/api/v1/teams')))) as any[];
    const demoCurrentPeriod = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const demoTargets = (unwrap(await readJson(await demoApi.get(`/api/v1/targets?period=${demoCurrentPeriod}`)))?.targets ?? []) as any[];
    const demoRoles = asArray(unwrap(await readJson(await demoApi.get('/api/v1/roles')))) as any[];
    const demoNotifs = await listOf(demoApi, '/api/v1/notifications?pageSize=50');

    expect(demoLeads.rows.length).toBeGreaterThan(10);
    expect(demoDeals.rows.length).toBeGreaterThan(5);
    expect(demoTeams.length).toBeGreaterThan(0);
    expect(demoTargets.length).toBeGreaterThan(0);

    const lumenLeads = await listOf(lumenApi, '/api/v1/leads?pageSize=100');
    const lumenDeals = await listOf(lumenApi, '/api/v1/deals?pageSize=100');
    const lumenCompanies = await listOf(lumenApi, '/api/v1/companies?pageSize=100');
    const lumenContacts = await listOf(lumenApi, '/api/v1/contacts?pageSize=100');
    const lumenTasks = await listOf(lumenApi, '/api/v1/tasks?pageSize=100');
    const lumenQuotes = await listOf(lumenApi, '/api/v1/quotes?pageSize=100');
    const lumenTeams = asArray(unwrap(await readJson(await lumenApi.get('/api/v1/teams')))) as any[];
    const lumenRoles = asArray(unwrap(await readJson(await lumenApi.get('/api/v1/roles')))) as any[];
    const lumenNotifs = await listOf(lumenApi, '/api/v1/notifications?pageSize=50');

    expect(lumenLeads.rows.length).toBeGreaterThan(0);
    expect(lumenLeads.rows.length).toBeLessThan(demoLeads.rows.length);
    expect(lumenDeals.rows.length).toBeGreaterThan(0);
    expect(lumenCompanies.rows.length).toBeGreaterThan(0);
    expect(lumenContacts.rows.length).toBeGreaterThan(0);

    // No ID overlap between organizations in any shared collection.
    const disjoint = (a: any[], b: any[], label: string) => {
      const ids = new Set(a.map((x) => x.id));
      const overlap = b.filter((x) => ids.has(x.id));
      expect(overlap, `${label} should not leak across organizations`).toHaveLength(0);
    };
    disjoint(lumenLeads.rows, demoLeads.rows, 'leads');
    disjoint(lumenDeals.rows, demoDeals.rows, 'deals');
    disjoint(lumenCompanies.rows, demoCompanies.rows, 'companies');
    disjoint(lumenContacts.rows, demoContacts.rows, 'contacts');
    disjoint(lumenTasks.rows, demoTasks.rows, 'tasks');
    disjoint(lumenQuotes.rows, demoQuotes.rows, 'quotes');
    disjoint(lumenTeams, demoTeams, 'teams');
    disjoint(lumenRoles, demoRoles, 'roles');
    disjoint(lumenNotifs.rows, demoNotifs.rows, 'notifications');

    // Lumen has no Velocity teams / targets / notifications of the demo workspace.
    expect(lumenTeams.some((t) => demoTeams.some((d) => d.name === t.name))).toBe(false);
    expect(lumenNotifs.rows.some((n: any) => n.title === 'Weekly pipeline digest is ready')).toBe(false);
    const demoOwner = unwrap(await readJson(await demoApi.get('/api/v1/auth/me')));
    const lumenTargets = (unwrap(await readJson(await lumenApi.get(`/api/v1/targets?period=${demoCurrentPeriod}`)))?.targets ?? []) as any[];
    expect(lumenTargets.some((t: any) => t.userId === demoOwner.user.id)).toBe(false);
    expect(lumenTargets.every((t: any) => !demoTargets.some((d: any) => d.id === t.id))).toBe(true);

    // ---- Cross-tenant reads return 404 ----
    const demoLead = demoLeads.rows[0];
    const demoDeal = demoDeals.rows[0];
    const demoCompany = demoCompanies.rows[0];
    const demoContact = demoContacts.rows[0];
    const demoTask = demoTasks.rows[0];
    const demoQuote = demoQuotes.rows[0];

    for (const [label, path] of [
      ['lead', `/api/v1/leads/${demoLead.id}`],
      ['deal', `/api/v1/deals/${demoDeal.id}`],
      ['company', `/api/v1/companies/${demoCompany.id}`],
      ['contact', `/api/v1/contacts/${demoContact.id}`],
      ['task', `/api/v1/tasks/${demoTask.id}`],
      ['quote', `/api/v1/quotes/${demoQuote.id}`],
    ] as const) {
      const res = await lumenApi.get(path);
      expect(res.status(), `Lumen should get 404 for a Demo ${label}`).toBe(404);
    }

    // Reverse direction: the demo owner cannot read a Lumen lead.
    const lumenLead = lumenLeads.rows[0];
    const reverseRes = await demoApi.get(`/api/v1/leads/${lumenLead.id}`);
    expect(reverseRes.status()).toBe(404);

    // ---- Cross-tenant search returns nothing ----
    const searchRes = await lumenApi.get(`/api/v1/leads?q=${encodeURIComponent(demoLead.email ?? demoLead.lastName)}&pageSize=50`);
    const searchBody = await readJson(searchRes);
    expect(searchBody.data ?? []).toHaveLength(0);
    expect(searchBody.meta.total).toBe(0);

    // ---- Cross-tenant mutations are rejected with 404 and change nothing ----
    const demoLeadBefore = unwrap(await readJson(await demoApi.get(`/api/v1/leads/${demoLead.id}`)));
    const patchRes = await lumenApi.patch(`/api/v1/leads/${demoLead.id}`, { data: { firstName: 'Cross-Tenant Hacked' } });
    expect(patchRes.status()).toBe(404);
    const deleteRes = await lumenApi.delete(`/api/v1/leads/${demoLead.id}`);
    expect(deleteRes.status()).toBe(404);
    const demoLeadAfter = unwrap(await readJson(await demoApi.get(`/api/v1/leads/${demoLead.id}`)));
    expect(demoLeadAfter.firstName).toBe(demoLeadBefore.firstName);
    expect(demoLeadAfter.deletedAt).toBeNull();

    // ---- New records are scoped to the creator's organization ----
    const marker = unique('Isolation');
    const createdRes = await lumenApi.post('/api/v1/leads', {
      data: {
        firstName: 'Isolated',
        lastName: marker,
        email: `isolation-${marker.toLowerCase().replace(/[^a-z0-9]+/g, '-')}@lumenlabs.test`,
        companyName: `Lumen Only ${marker}`,
      },
    });
    expect(createdRes.status()).toBe(201);
    const lumenCreated = unwrap(await readJson(createdRes));
    expect(lumenCreated.lastName).toBe(marker);
    expect(lumenCreated.organizationId).toBe(lumenMe.organization.id);

    const lumenSearch = await readJson(await lumenApi.get(`/api/v1/leads?q=${encodeURIComponent(marker)}&pageSize=50`));
    expect((lumenSearch.data ?? []).length).toBe(1);
    const demoSearch = await readJson(await demoApi.get(`/api/v1/leads?q=${encodeURIComponent(marker)}&pageSize=50`));
    expect((demoSearch.data ?? []).length).toBe(0);
    expect((await demoApi.get(`/api/v1/leads/${lumenCreated.id}`)).status()).toBe(404);

    // Clean up the temporary Lumen lead.
    const cleanup = await lumenApi.delete(`/api/v1/leads/${lumenCreated.id}`);
    expect(cleanup.ok()).toBeTruthy();

    // ---- UI as the Lumen owner: only Lumen data is visible ----
    const { context, page } = await openAs(browser, ACCOUNTS.lumenOwner);
    await page.goto('/leads');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch organization. Current: Lumen Labs' })).toBeVisible();
    await expect(page.locator('table tbody tr')).toHaveCount(Math.min(20, lumenLeads.total));
    await expect(page.getByText(`${demoLead.firstName} ${demoLead.lastName}`, { exact: true })).toHaveCount(0);
    await expect(page.getByText(`${lumenLead.firstName} ${lumenLead.lastName}`, { exact: true }).first()).toBeVisible();

    // Opening a Velocity Demo record by URL fails closed with "Lead not found."
    await page.goto(`/leads/${demoLead.id}`);
    await expectAppReady(page);
    await expect(page.getByText('Lead not found.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);

    // Lumen's own lead opens normally.
    await page.goto(`/leads/${lumenLead.id}`);
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: `${lumenLead.firstName} ${lumenLead.lastName}` })).toBeVisible();

    await context.close();
    await lumenApi.dispose();
    await demoApi.dispose();
  });
});
