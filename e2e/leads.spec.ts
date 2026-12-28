import { test, expect, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Leads module: create/edit via UI, filters, bulk actions (status, delete, restore),
 * conversion into contact + company + deal, and duplicate detection/merge.
 */

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

async function createLeadApi(api: APIRequestContext, data: Record<string, unknown>): Promise<any> {
  const res = await api.post('/api/v1/leads', { data });
  expect(res.ok(), `create lead failed: ${res.status()} ${await res.text()}`).toBeTruthy();
  const body = await readJson(res);
  return body.data ?? body;
}

async function getLeadApi(api: APIRequestContext, id: string): Promise<any> {
  const res = await api.get(`/api/v1/leads/${id}?includeDeleted=true`);
  expect(res.ok(), `get lead failed: ${res.status()}`).toBeTruthy();
  const body = await readJson(res);
  return body.data ?? body;
}

test.describe('Leads', () => {
  test('creates a lead in the UI, finds it via search, edits it and opens the detail page', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const tag = unique('Aurora');
    const last = `Vega${Date.now().toString(36)}`;

    await page.goto('/leads');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'New lead' }).click();
    const form = dialog(page, 'New lead');
    await expect(form).toBeVisible();
    await form.locator('#lead-firstName').fill(tag);
    await form.locator('#lead-lastName').fill(last);
    await form.locator('#lead-email').fill(`${last.toLowerCase()}@example.test`);
    await form.locator('#lead-companyName').fill('Aurora Labs');
    await form.locator('#lead-source').selectOption({ index: 1 });
    const created = page.waitForResponse((r) => r.url().endsWith('/api/v1/leads') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Create lead' }).click();
    const createdRes = await created;
    expect(createdRes.status()).toBe(201);
    const createdBody = await createdRes.json();
    const leadId = (createdBody.data ?? createdBody).id as string;
    await expect(page.getByText(/created\./).first()).toBeVisible();
    await expect(form).toBeHidden();

    // Creating a lead opens its detail page.
    await expect(page).toHaveURL(new RegExp('/leads/' + leadId));
    await expect(page.getByRole('heading', { name: new RegExp(`${tag} ${last}`) })).toBeVisible();
    await page.getByRole('link', { name: 'Back to leads' }).click();
    await expect(page).toHaveURL(/\/leads$/);
    await expectAppReady(page);

    // Search narrows the list to the new lead.
    const search = page.getByPlaceholder(/Search name, email/);
    await search.fill(last);
    await expect(page.getByRole('link', { name: `${tag} ${last}` })).toBeVisible();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);

    // Edit via the row actions menu.
    await page.getByRole('button', { name: `Actions for ${tag} ${last}` }).click();
    await page.getByRole('menuitem', { name: 'Edit lead' }).click();
    const edit = dialog(page, /^Edit lead/);
    await expect(edit).toBeVisible();
    await edit.locator('#lead-jobTitle').fill('VP of Quality');
    await edit.locator('#lead-status').selectOption({ label: 'Contacted' });
    await edit.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Lead updated.').first()).toBeVisible();
    await expect(edit).toBeHidden();

    // Filtering by the Contacted status tab keeps the lead (fresh count refetched).
    await page.getByRole('tab', { name: /^Contacted/ }).click();
    await expect(page.getByRole('link', { name: `${tag} ${last}` })).toBeVisible();

    // Open the detail page.
    await page.getByRole('link', { name: `${tag} ${last}` }).click();
    await expect(page).toHaveURL(new RegExp(`/leads/${leadId}`));
    await expect(page.getByRole('heading', { name: new RegExp(`${tag} ${last}`) })).toBeVisible();
    await expect(page.locator('#main-content')).toContainText('VP of Quality');
    await expect(page.locator('#main-content')).toContainText('Aurora Labs');
    await expect(page.locator('#main-content')).toContainText('Contacted');

    // Reload to prove persistence.
    await page.reload();
    await expectAppReady(page);
    await expect(page.locator('#main-content')).toContainText('VP of Quality');

    await context.close();
  });

  test('bulk-updates status, soft-deletes and restores leads from the Deleted view', async ({ browser }) => {
    const api = await apiAs(ACCOUNTS.owner);
    const tag = unique('Nebula');
    const ids: string[] = [];
    for (const suffix of ['One', 'Two', 'Three']) {
      const lead = await createLeadApi(api, {
        firstName: `${tag}${suffix}`,
        lastName: 'Bulktest',
        email: `${slugify(tag)}-${suffix.toLowerCase()}@example.test`,
        status: 'New',
      });
      ids.push(lead.id);
    }

    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto('/leads');
    await expectAppReady(page);
    await page.getByPlaceholder(/Search name, email/).fill(`${tag}One`);
    // Wait for the filtered list to settle to exactly the one matching lead (search is debounced).
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await expect(page.getByRole('link', { name: `${tag}One Bulktest` })).toBeVisible();

    // Select the row with its checkbox.
    await page.getByRole('checkbox', { name: 'Select row' }).first().check();
    await expect(page.getByText('1 selected')).toBeVisible();

    // Bulk change status.
    await page.getByRole('button', { name: 'Change status' }).click();
    const statusModal = dialog(page, 'Change status');
    await statusModal.locator('#bulk-status').selectOption('Qualified');
    const bulkRes = page.waitForResponse((r) => r.url().includes('/api/v1/leads/bulk') && r.ok());
    await statusModal.getByRole('button', { name: 'Update status' }).click();
    await bulkRes;
    await expect(page.getByText(/1 lead updated\./).first()).toBeVisible();
    await expect(statusModal).toBeHidden();
    expect((await getLeadApi(api, ids[0])).status).toBe('Qualified');

    // Bulk add a tag.
    await page.getByRole('checkbox', { name: 'Select row' }).first().check();
    await page.getByRole('button', { name: 'Add tag' }).click();
    const tagModal = dialog(page, 'Add tag');
    await tagModal.locator('#bulk-tag').fill(`${tag}Priority`);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/leads/bulk') && r.ok()),
      tagModal.getByRole('button', { name: 'Add tag' }).click(),
    ]);
    await expect(tagModal).toBeHidden();
    await expect
      .poll(async () => ((await getLeadApi(api, ids[0])).tags ?? []).map((t: { name: string }) => t.name))
      .toContain(`${tag}Priority`);

    // Delete via the row's single-delete action, then restore from the Deleted view.
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await expect(page.getByRole('link', { name: `${tag}One Bulktest` })).toBeVisible();
    await page.getByRole('button', { name: `Actions for ${tag}One Bulktest` }).click();
    await page.getByRole('menuitem', { name: 'Delete lead' }).click();
    const confirmDelete = dialog(page, 'Delete this lead?');
    await confirmDelete.getByRole('button', { name: 'Delete lead' }).click();
    await expect(page.getByText('Lead moved to deleted.').first()).toBeVisible();
    await expect.poll(async () => (await getLeadApi(api, ids[0])).deletedAt).toBeTruthy();

    // The lead is hidden from the active listâ€¦
    await expect(page.getByRole('link', { name: `${tag}One Bulktest` })).toHaveCount(0);

    // â€¦and appears in the Deleted view, where it can be restored.
    await page.getByRole('button', { name: 'Deleted', exact: true }).click();
    await expect(page.getByText('You are viewing deleted leads')).toBeVisible();
    await expect(page.getByRole('link', { name: `${tag}One Bulktest` })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Select row' }).first().check();
    const restoreRes = page.waitForResponse((r) => r.url().includes('/api/v1/leads/bulk') && r.ok());
    await page.getByRole('button', { name: 'Restore selected' }).click();
    await restoreRes;
    await expect.poll(async () => (await getLeadApi(api, ids[0])).deletedAt).toBeFalsy();
    await expect(page.getByRole('link', { name: `${tag}One Bulktest` })).toHaveCount(0);

    await page.getByRole('button', { name: 'Back to active leads' }).click();
    await expect(page.getByRole('link', { name: `${tag}One Bulktest` })).toBeVisible();

    await context.close();
    await api.dispose();
  });

  test('converts a lead into a contact, company and deal from the detail page', async ({ browser }) => {
    const api = await apiAs(ACCOUNTS.owner);
    const tag = unique('Orion');
    const last = `Convert${Date.now().toString(36)}`;
    const lead = await createLeadApi(api, {
      firstName: tag,
      lastName: last,
      email: `${last.toLowerCase()}@example.test`,
      phone: '+1 555 0134',
      companyName: `${tag} Industries`,
      industry: 'Technology',
      status: 'Qualified',
      estimatedBudget: 18000,
    });

    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto(`/leads/${lead.id}`);
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: new RegExp(`${tag} ${last}`) })).toBeVisible();

    await page.getByRole('button', { name: 'Convert lead' }).click();
    const modal = dialog(page, 'Convert lead');
    await expect(modal).toBeVisible();
    await modal.locator('#convert-dealName').fill(`${tag} Expansion Deal`);
    await modal.locator('#convert-dealValue').fill('24000');
    // The checkbox is checked by default: a deal is created with the contact and company.
    await expect(modal.getByRole('checkbox', { name: 'Create a deal for this lead' })).toBeChecked();
    const convertRes = page.waitForResponse((r) => r.url().includes(`/api/v1/leads/${lead.id}/convert`) && r.ok());
    await modal.getByRole('button', { name: 'Convert lead' }).click();
    const body = await readJson(await convertRes);
    const result = body.data ?? body;
    expect(result.contactId).toBeTruthy();
    expect(result.companyId).toBeTruthy();
    expect(result.dealId).toBeTruthy();
    await expect(page.getByText('Lead converted successfully.').first()).toBeVisible();
    await expect(modal).toBeHidden();

    // The detail page now links the converted records and no longer offers conversion.
    await expect(page.getByRole('button', { name: 'Convert lead' })).toHaveCount(0);
    await expect(page.locator('#main-content')).toContainText('Converted');
    await expect(page.locator('#main-content')).toContainText(`${tag} Expansion Deal`);
    const openDeal = page.getByRole('link', { name: 'Open deal' });
    await expect(openDeal).toBeVisible();
    await expect(openDeal).toHaveAttribute('href', `/deals/${result.dealId}`);

    // The new deal is real: persisted and reachable.
    const dealRes = await api.get(`/api/v1/deals/${result.dealId}`);
    const dealBody = await readJson(dealRes);
    const deal = dealBody.data ?? dealBody;
    expect(deal.name).toBe(`${tag} Expansion Deal`);
    expect(Number(deal.value)).toBe(24000);

    // Following the link lands on the deal page.
    await openDeal.click();
    await expect(page).toHaveURL(new RegExp(`/deals/${result.dealId}`));
    await expect(page.getByRole('heading', { name: new RegExp(`${tag} Expansion Deal`) })).toBeVisible();

    // Re-posting convert through the API is rejected (no double conversion).
    const again = await api.post(`/api/v1/leads/${lead.id}/convert`, { data: {} });
    expect(again.ok()).toBeFalsy();

    await context.close();
    await api.dispose();
  });

  test('finds duplicate leads by email and merges them into the primary record', async ({ browser }) => {
    const api = await apiAs(ACCOUNTS.owner);
    const tag = unique('Pulsar');
    const email = `${slugify(tag)}-dup@example.test`;
    const original = await createLeadApi(api, { firstName: tag, lastName: 'Primary', email, phone: '+1 555 0177' });
    const duplicate = await createLeadApi(api, { firstName: tag, lastName: 'Duplicate', email, phone: '+1 555 0178', companyName: 'Pulsar Co' });

    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto('/leads');
    await expectAppReady(page);
    await page.getByRole('button', { name: 'Duplicates' }).click();
    const modal = dialog(page, 'Find & merge duplicate leads');
    await expect(modal).toBeVisible();

    // Validation: an empty search explains what is needed.
    await modal.getByRole('button', { name: 'Find duplicates' }).click();
    await expect(modal).toContainText('Enter at least one value to search for duplicates.');

    await modal.locator('#dup-email').fill(email);
    const searchRes = page.waitForResponse((r) => r.url().includes('/api/v1/leads/duplicates') && r.ok());
    await modal.getByRole('button', { name: 'Find duplicates' }).click();
    await searchRes;
    await expect(modal).toContainText('Found 2 matching leads');
    await expect(modal).toContainText(`${tag} Primary`);
    await expect(modal).toContainText(`${tag} Duplicate`);

    // Pick the primary explicitly, then tick the other lead as the duplicate to merge.
    const primaryRow = modal.locator('tr', { hasText: `${tag} Primary` });
    await primaryRow.locator('input[type="radio"]').check();
    const dupRow = modal.locator('tr', { hasText: `${tag} Duplicate` });
    await dupRow.getByRole('checkbox').check();
    await modal.getByRole('button', { name: 'Merge 1 duplicate' }).click();

    const confirm = dialog(page, 'Merge duplicate leads?');
    await expect(confirm).toContainText(`${tag} Primary`);
    const mergeRes = page.waitForResponse((r) => r.url().includes('/api/v1/leads/merge') && r.ok());
    await confirm.getByRole('button', { name: 'Merge leads' }).click();
    await mergeRes;
    await expect(page.getByText('Merged 1 duplicate into the primary lead.').first()).toBeVisible();
    // The refreshed search now shows only the surviving lead.
    await expect(modal).toContainText('Only one matching lead found');

    // Verify through the API: the duplicate is soft-deleted, the primary kept its data,
    // and the duplicate's company name was folded into the surviving record.
    const dupAfter = await getLeadApi(api, duplicate.id);
    expect(dupAfter.deletedAt).toBeTruthy();
    const primaryAfter = await getLeadApi(api, original.id);
    expect(primaryAfter.deletedAt).toBeFalsy();
    expect(primaryAfter.companyName).toBe('Pulsar Co');
    expect(primaryAfter.phone).toBeTruthy();

    await modal.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(modal).toBeHidden();
    await context.close();
    await api.dispose();
  });
});
