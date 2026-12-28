import { test, expect, type Page } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Notifications inbox and workspace settings: organization profile, notification
 * preferences, members & invitations, custom roles, tags and the audit log.
 */

function unwrap(body: any): any {
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  return body;
}

async function clearToasts(page: Page): Promise<void> {
  const closeButtons = page.locator('[data-sonner-toast] [data-close-button]');
  for (let i = (await closeButtons.count()) - 1; i >= 0; i--) {
    await closeButtons.nth(i).click({ force: true }).catch(() => {});
  }
  await page.mouse.move(4, 4);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
}

function toast(page: Page, text: string | RegExp) {
  return page.locator('[data-sonner-toast]').filter({ hasText: text });
}

test.describe('Notifications & settings', () => {
  test('notifications: marks read, marks all read, filters unread, searches, deletes and opens a linked alert', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);

    const listNotifications = async () => {
      const body = await readJson(await api.get('/api/v1/notifications?pageSize=20'));
      return { rows: (body.data ?? []) as any[], meta: body.meta as { total: number; unread: number } };
    };

    const initial = await listNotifications();
    expect(initial.rows.length).toBeGreaterThanOrEqual(2);
    expect(initial.meta.total).toBeGreaterThanOrEqual(initial.rows.length);

    await page.goto('/notifications');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();

    const filterGroup = page.getByRole('group', { name: 'Filter notifications' });
    const allBtn = filterGroup.getByRole('button', { name: /^All/ });
    const unreadBtn = filterGroup.getByRole('button', { name: /^Unread/ });
    await expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    const firstRow = initial.rows[0];
    await expect(page.getByText(firstRow.title, { exact: true }).first()).toBeVisible();

    // ---- Mark a single unread notification as read (if any remain) ----
    const unreadRow = initial.rows.find((n) => !n.readAt);
    if (unreadRow) {
      const item = page.locator('li').filter({ hasText: unreadRow.title }).first();
      const markButton = item.getByRole('button', { name: `Mark “${unreadRow.title}” as read` });
      await expect(markButton).toBeVisible();
      const patchWait = page.waitForResponse((r) => r.url().includes(`/api/v1/notifications/${unreadRow.id}`) && r.request().method() === 'PATCH');
      await markButton.click();
      expect((await patchWait).ok()).toBeTruthy();
      await expect
        .poll(async () => (await listNotifications()).rows.find((n) => n.id === unreadRow.id)?.readAt ?? null)
        .toBeTruthy();
      await expect(item.getByRole('button', { name: `Mark “${unreadRow.title}” as read` })).toHaveCount(0);
    }

    // ---- Mark all read ----
    const mostRecent = await listNotifications();
    const markAll = page.getByRole('button', { name: 'Mark all read' });
    if (mostRecent.meta.unread > 0) {
      const readAllWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/notifications/read-all') && r.request().method() === 'POST');
      await markAll.click();
      expect((await readAllWait).ok()).toBeTruthy();
      await expect(toast(page, /marked as read\.|already all caught up\./)).toBeVisible();
    }
    await expect(markAll).toBeDisabled();
    await expect(page.getByText('All caught up', { exact: true })).toBeVisible();
    await expect.poll(async () => (await listNotifications()).meta.unread).toBe(0);
    await clearToasts(page);

    // ---- Unread filter shows the empty "caught up" state ----
    await unreadBtn.click();
    await expect(unreadBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText("You're all caught up", { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'View all notifications' }).click();
    await expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(firstRow.title, { exact: true }).first()).toBeVisible();

    // ---- Search the current page, then clear ----
    const search = page.getByPlaceholder(/Search this page by title/);
    await search.fill('zzz-no-such-notification');
    await expect(page.getByText(/No notifications match/)).toBeVisible();
    await page.getByRole('button', { name: 'Clear search', exact: true }).last().click();
    await expect(page.getByText(firstRow.title, { exact: true }).first()).toBeVisible();

    // ---- Delete the oldest notification ----
    const deleteRow = initial.rows[initial.rows.length - 1];
    const deleteItem = page.locator('li').filter({ hasText: deleteRow.title }).first();
    await deleteItem.getByRole('button', { name: `Delete “${deleteRow.title}”` }).click();
    const delModal = dialog(page, 'Delete this notification?');
    await expect(delModal).toBeVisible();
    await expect(delModal).toContainText(deleteRow.title);
    const delWait = page.waitForResponse((r) => r.url().includes(`/api/v1/notifications/${deleteRow.id}`) && r.request().method() === 'DELETE');
    await delModal.getByRole('button', { name: 'Delete notification', exact: true }).click();
    expect((await delWait).ok()).toBeTruthy();
    await expect(toast(page, 'Notification deleted.')).toBeVisible();
    await expect(delModal).toBeHidden();
    await expect
      .poll(async () => (await listNotifications()).rows.some((n) => n.id === deleteRow.id))
      .toBe(false);
    await expect(page.getByText(deleteRow.title, { exact: true })).toHaveCount(0);

    // ---- Open a linked notification → navigates to its link ----
    const openTarget = initial.rows.find((n) => n.id !== deleteRow.id && typeof n.link === 'string' && n.link.startsWith('/'));
    expect(openTarget, 'a linked seed notification should exist').toBeTruthy();
    await clearToasts(page);
    const openItem = page.locator('li').filter({ hasText: openTarget!.title }).first();
    await openItem.getByRole('button', { name: 'Open', exact: true }).click();
    await page.waitForURL((url) => `${url.pathname}${url.search}` === openTarget!.link);
    await expectAppReady(page);

    await context.close();
    await api.dispose();
  });

  test('settings: updates the organization profile and notification preferences, then restores them', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);

    const getOrg = async () => {
      const body = unwrap(await readJson(await api.get('/api/v1/organization')));
      return body.organization as any;
    };

    // ---- Organization profile ----
    await page.goto('/settings?tab=organization');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Organization', exact: true })).toBeVisible();
    await expect(page.locator('#org-name')).toHaveValue('Velocity Demo');
    const originalIndustry = await page.locator('#org-industry').inputValue();
    const newIndustry = `E2E Software ${unique('Industry')}`;

    await page.locator('#org-industry').fill(newIndustry);
    await expect(page.getByText('You have unsaved changes.').first()).toBeVisible();
    const saveOrgWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/organization') && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Save organization' }).click();
    expect((await saveOrgWait).ok()).toBeTruthy();
    await expect(toast(page, 'Organization settings saved.')).toBeVisible();
    await expect.poll(async () => (await getOrg()).industry).toBe(newIndustry);
    await expect(page.getByText('All changes are saved.').first()).toBeVisible();

    // Reload to prove the change persisted server-side, then restore the original value.
    await page.reload();
    await expectAppReady(page);
    await expect(page.locator('#org-industry')).toHaveValue(newIndustry);
    await clearToasts(page);
    await page.locator('#org-industry').fill(originalIndustry);
    const restoreOrgWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/organization') && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Save organization' }).click();
    expect((await restoreOrgWait).ok()).toBeTruthy();
    await expect(toast(page, 'Organization settings saved.')).toBeVisible();
    await expect.poll(async () => (await getOrg()).industry).toBe(originalIndustry);

    // ---- Notification preferences (navigate via the settings sidebar) ----
    await clearToasts(page);
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Notifications', exact: true }).click();
    await expect(page).toHaveURL(/\/settings\?tab=notifications/);
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();

    const prefSwitch = page.getByRole('switch', { name: 'Lead assigned to me: in-app notifications' });
    await expect(prefSwitch).toHaveAttribute('aria-checked', 'true');
    await prefSwitch.click();
    await expect(prefSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('You have unsaved changes.').first()).toBeVisible();

    const savePrefsWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/preferences') && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Save preferences' }).click();
    expect((await savePrefsWait).ok()).toBeTruthy();
    await expect(toast(page, 'Notification preferences saved.')).toBeVisible();
    await expect(page.getByText('Preferences are up to date').first()).toBeVisible();

    // Server-side state reflects the change.
    await expect
      .poll(async () => {
        const me = unwrap(await readJson(await api.get('/api/v1/auth/me')));
        return me?.preference?.notificationPrefs?.lead_assigned?.inApp;
      })
      .toBe(false);

    // Reload → preference persisted; turn it back on and save to leave the demo data untouched.
    await page.reload();
    await expectAppReady(page);
    await expect(page.getByRole('switch', { name: 'Lead assigned to me: in-app notifications' })).toHaveAttribute('aria-checked', 'false');
    await clearToasts(page);
    await page.getByRole('switch', { name: 'Lead assigned to me: in-app notifications' }).click();
    const savePrefsAgain = page.waitForResponse((r) => r.url().endsWith('/api/v1/preferences') && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Save preferences' }).click();
    expect((await savePrefsAgain).ok()).toBeTruthy();
    await expect(toast(page, 'Notification preferences saved.')).toBeVisible();
    await expect
      .poll(async () => {
        const me = unwrap(await readJson(await api.get('/api/v1/auth/me')));
        return me?.preference?.notificationPrefs?.lead_assigned?.inApp;
      })
      .toBe(true);

    await context.close();
    await api.dispose();
  });

  test('settings: invites and revokes a member, creates and deletes a custom role, manages a tag and inspects the audit log', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);

    // ---- Members & invitations ----
    const inviteEmail = `e2e-invite-${unique('member').toLowerCase().replace(/[^a-z0-9]+/g, '-')}@example.test`;
    await page.goto('/settings?tab=members');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Members & invitations', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Invite member', exact: true }).first().click();
    const inviteModal = dialog(page, 'Invite a member');
    await expect(inviteModal).toBeVisible();
    await inviteModal.locator('#invite-email').fill(inviteEmail);
    await inviteModal.locator('#invite-title').fill('E2E SDR');
    const inviteWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/invitations') && r.request().method() === 'POST');
    await inviteModal.getByRole('button', { name: 'Send invitation' }).click();
    const inviteRes = await inviteWait;
    expect(inviteRes.status()).toBe(201);
    const invite = unwrap(await inviteRes.json());
    expect(invite.invitation.email).toBe(inviteEmail);
    await expect(inviteModal).toBeHidden();

    const inviteResult = dialog(page, /Share this invitation link|Invitation sent|Invitation created/);
    await expect(inviteResult).toBeVisible();
    if (invite.inviteUrl) {
      await expect(inviteResult.locator('code')).toContainText('/accept-invitation?token=');
      await expect(inviteResult.getByText(invite.inviteUrl, { exact: true })).toBeVisible();
      await inviteResult.getByRole('button', { name: 'Done', exact: true }).click();
    } else {
      await inviteResult.getByRole('button', { name: /^(Done|Close)$/ }).click();
    }
    await expect(inviteResult).toBeHidden();

    // The pending invitation appears in the list and in the API.
    await expect(page.getByText(inviteEmail, { exact: true }).first()).toBeVisible();
    const invitationsAfter = unwrap(await readJson(await api.get('/api/v1/invitations'))) as any[];
    expect(invitationsAfter.some((i) => i.id === invite.invitation.id && i.status === 'PENDING')).toBe(true);

    // Revoke the invitation.
    const revokeWait = page.waitForResponse((r) => r.url().includes(`/api/v1/invitations/${invite.invitation.id}`) && r.request().method() === 'DELETE');
    await page.getByRole('button', { name: `Revoke invitation for ${inviteEmail}` }).click();
    const revokeModal = dialog(page, 'Revoke this invitation?');
    await expect(revokeModal).toBeVisible();
    await revokeModal.getByRole('button', { name: 'Revoke invitation' }).click();
    expect((await revokeWait).ok()).toBeTruthy();
    await expect(toast(page, 'Invitation revoked.')).toBeVisible();
    await expect(revokeModal).toBeHidden();
    await expect
      .poll(async () => {
        const rows = unwrap(await readJson(await api.get('/api/v1/invitations'))) as any[];
        return rows.find((i) => i.id === invite.invitation.id)?.status;
      })
      .toBe('REVOKED');

    // ---- Custom role ----
    await clearToasts(page);
    await page.goto('/settings?tab=roles');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Roles & permissions', exact: true })).toBeVisible();
    const roleName = `E2E Closer ${unique('Role')}`;

    await page.getByRole('button', { name: 'New role', exact: true }).click();
    const roleModal = dialog(page, 'New custom role');
    await expect(roleModal).toBeVisible();
    await roleModal.getByRole('button', { name: 'Create role' }).click();
    await expect(roleModal.getByText('Give the role a name.')).toBeVisible();

    await roleModal.locator('#role-name').fill(roleName);
    await roleModal.locator('#role-desc').fill('E2E role that starts from an existing permission set.');
    const roleOptions = await roleModal.locator('#role-copy option').evaluateAll((opts) =>
      opts.map((o) => ({ value: (o as HTMLOptionElement).value, label: (o as HTMLOptionElement).textContent ?? '' })),
    );
    const copyOption = roleOptions.find((o) => /sales rep/i.test(o.label)) ?? roleOptions.find((o) => o.value && o.value !== '__full__');
    expect(copyOption, 'an existing role should be available to copy').toBeTruthy();
    await roleModal.locator('#role-copy').selectOption(copyOption!.value);

    const roleCreateWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/roles') && r.request().method() === 'POST');
    await roleModal.getByRole('button', { name: 'Create role' }).click();
    const roleCreateRes = await roleCreateWait;
    expect(roleCreateRes.status()).toBe(201);
    const createdRole = unwrap(await roleCreateRes.json());
    expect(createdRole.name).toBe(roleName);
    expect(createdRole.isSystem).toBe(false);
    expect(createdRole.permissions.length).toBeGreaterThan(0);
    await expect(toast(page, 'Role created.')).toBeVisible();
    await expect(roleModal).toBeHidden();

    const rolesAfterCreate = unwrap(await readJson(await api.get('/api/v1/roles'))) as any[];
    expect(rolesAfterCreate.some((r) => r.id === createdRole.id && r.name === roleName)).toBe(true);

    // The freshly created role is selected in the detail panel.
    await expect(page.getByText('Custom role', { exact: true }).first()).toBeVisible();
    await clearToasts(page);
    await page.getByRole('button', { name: `More actions for ${roleName}` }).click();
    await page.getByRole('menuitem', { name: 'Delete role', exact: true }).click();
    const roleDeleteModal = dialog(page, 'Delete this custom role?');
    await expect(roleDeleteModal).toBeVisible();
    const roleDeleteWait = page.waitForResponse((r) => r.url().includes(`/api/v1/roles/${createdRole.id}`) && r.request().method() === 'DELETE');
    await roleDeleteModal.getByRole('button', { name: 'Delete role', exact: true }).click();
    expect((await roleDeleteWait).ok()).toBeTruthy();
    await expect(toast(page, 'Role deleted.')).toBeVisible();
    await expect(roleDeleteModal).toBeHidden();
    await expect
      .poll(async () => {
        const rows = unwrap(await readJson(await api.get('/api/v1/roles'))) as any[];
        return rows.some((r) => r.id === createdRole.id);
      })
      .toBe(false);

    // ---- Tags ----
    await clearToasts(page);
    await page.goto('/settings?tab=tags');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Tags', exact: true })).toBeVisible();
    const tagName = unique('E2E Tag').slice(0, 36).trim();
    const tagNameV2 = `${tagName} v2`;

    await page.getByRole('button', { name: 'New tag', exact: true }).click();
    const tagModal = dialog(page, 'New tag');
    await expect(tagModal).toBeVisible();
    await tagModal.locator('#tag-name').fill(tagName);
    const tagCreateWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/tags') && r.request().method() === 'POST');
    await tagModal.getByRole('button', { name: 'Create tag' }).click();
    const tagCreateRes = await tagCreateWait;
    expect(tagCreateRes.status()).toBe(201);
    const createdTag = unwrap(await tagCreateRes.json());
    expect(createdTag.name).toBe(tagName);
    await expect(toast(page, /created\./)).toBeVisible();
    await expect(tagModal).toBeHidden();
    await expect(page.getByRole('button', { name: `Edit tag ${tagName}` })).toBeVisible();

    // Edit the tag name.
    await clearToasts(page);
    await page.getByRole('button', { name: `Edit tag ${tagName}` }).click();
    const editTagModal = dialog(page, /^Edit tag/);
    await expect(editTagModal).toBeVisible();
    await expect(editTagModal.locator('#tag-name')).toHaveValue(tagName);
    await editTagModal.locator('#tag-name').fill(tagNameV2);
    const tagEditWait = page.waitForResponse((r) => r.url().includes(`/api/v1/tags/${createdTag.id}`) && r.request().method() === 'PATCH');
    await editTagModal.getByRole('button', { name: 'Save changes' }).click();
    expect((await tagEditWait).ok()).toBeTruthy();
    await expect(toast(page, /Tag updated\./)).toBeVisible();
    await expect(editTagModal).toBeHidden();
    await expect(page.getByRole('button', { name: `Edit tag ${tagNameV2}` })).toBeVisible();

    // Delete the tag.
    await clearToasts(page);
    await page.getByRole('button', { name: `More actions for ${tagNameV2}` }).click();
    await page.getByRole('menuitem', { name: 'Delete tag' }).click();
    const tagDeleteModal = dialog(page, /^Delete tag/);
    await expect(tagDeleteModal).toBeVisible();
    const tagDeleteWait = page.waitForResponse((r) => r.url().includes(`/api/v1/tags/${createdTag.id}`) && r.request().method() === 'DELETE');
    await tagDeleteModal.getByRole('button', { name: 'Delete tag', exact: true }).click();
    expect((await tagDeleteWait).ok()).toBeTruthy();
    await expect(toast(page, /deleted\./)).toBeVisible();
    await expect(tagDeleteModal).toBeHidden();
    await expect(page.getByRole('button', { name: `Edit tag ${tagNameV2}` })).toHaveCount(0);
    await expect
      .poll(async () => {
        const tags = unwrap(await readJson(await api.get('/api/v1/tags'))) as any[];
        return tags.some((t) => t.id === createdTag.id);
      })
      .toBe(false);

    // ---- Audit log: the tag + role + invitation events are recorded and searchable ----
    await clearToasts(page);
    await page.goto('/settings?tab=audit');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Audit log', exact: true })).toBeVisible();
    await expect(page.getByText('Activity trail', { exact: true })).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toBeVisible();

    const auditSearch = page.getByLabel('Search audit log');
    const auditWait = page.waitForResponse((r) => {
      if (!r.url().includes('/api/v1/audit-logs')) return false;
      const q = new URL(r.url()).searchParams.get('q') ?? '';
      return q.includes('E2E Tag');
    });
    await auditSearch.fill('E2E Tag');
    await auditWait;
    await expect(page.locator('table tbody tr').first()).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toContainText(tagName);
    const filteredRows = page.locator('table tbody tr');
    expect(await filteredRows.count()).toBeGreaterThanOrEqual(1);

    // Open the newest audit event's detail modal.
    await filteredRows.first().click();
    const auditModal = page.getByRole('dialog').last();
    await expect(auditModal).toBeVisible();
    await expect(auditModal.getByText('Performed by')).toBeVisible();
    await expect(auditModal.getByText('When', { exact: true })).toBeVisible();
    await expect(auditModal.getByText(tagName).first()).toBeVisible();
    await auditModal.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(auditModal).toBeHidden();

    // Also filter by module through the API to prove the audit trail captured the role creation.
    const roleAudit = await readJson(await api.get('/api/v1/audit-logs?module=roles&q=' + encodeURIComponent(roleName)));
    expect((roleAudit.data as any[]).some((r: any) => r.recordLabel === roleName)).toBe(true);

    await context.close();
    await api.dispose();
  });
});
