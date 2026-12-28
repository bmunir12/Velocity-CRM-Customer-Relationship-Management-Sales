import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * CSV / XLSX export from the list header and the full import wizard
 * (paste → map → validate → preview → commit) for leads.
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

async function downloadFile(page: Page, trigger: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const path = await download.path();
  expect(path, 'download path should be available').toBeTruthy();
  return { name: download.suggestedFilename(), buffer: readFileSync(path!), path: path! };
}

test.describe('Import & export', () => {
  test('exports the leads list as CSV and Excel from the header menu', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);

    await page.goto('/leads');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toBeVisible();

    // Sanity: the export API itself returns a well-formed CSV constrained to the org.
    const apiCsvRes = await api.get('/api/v1/leads/export?format=csv');
    expect(apiCsvRes.status()).toBe(200);
    expect(apiCsvRes.headers()['content-type']).toContain('text/csv');
    expect(apiCsvRes.headers()['content-disposition']).toMatch(/leads-.*\.csv/);
    const apiCsv = (await apiCsvRes.body()).toString('utf8').replace(/^\uFEFF/, '');
    const headerLine = apiCsv.split(/\r?\n/)[0];
    expect(headerLine).toContain('Lead Number');
    expect(headerLine).toContain('First Name');
    expect(headerLine).toContain('Email');
    expect(apiCsv.split(/\r?\n/).length).toBeGreaterThan(10);

    // ---- CSV via the Export dropdown ----
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Export as CSV' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Export as Excel (.xlsx)' })).toBeVisible();
    const csv = await downloadFile(page, () => page.getByRole('menuitem', { name: 'Export as CSV' }).click());
    expect(csv.name).toMatch(/^leads-.*\.csv$/);
    const csvText = csv.buffer.toString('utf8').replace(/^\uFEFF/, '');
    expect(csvText.split(/\r?\n/)[0]).toContain('Lead Number');
    expect(csvText.split(/\r?\n/).length).toBe(apiCsv.split(/\r?\n/).length);
    await expect(toast(page, 'Leads exported as CSV.')).toBeVisible();

    // ---- XLSX via the Export dropdown ----
    await clearToasts(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const xlsx = await downloadFile(page, () => page.getByRole('menuitem', { name: 'Export as Excel (.xlsx)' }).click());
    expect(xlsx.name).toMatch(/^leads-.*\.xlsx$/);
    // XLSX files are ZIP archives → start with "PK".
    expect(xlsx.buffer.subarray(0, 2).toString('utf8')).toBe('PK');
    await expect(toast(page, 'Leads exported as XLSX.')).toBeVisible();

    // Server API for xlsx matches too.
    const apiXlsxRes = await api.get('/api/v1/leads/export?format=xlsx');
    expect(apiXlsxRes.status()).toBe(200);
    expect(apiXlsxRes.headers()['content-type']).toContain('spreadsheetml.sheet');
    expect((await apiXlsxRes.body()).subarray(0, 2).toString('utf8')).toBe('PK');

    await context.close();
    await api.dispose();
  });

  test('imports leads through the paste → map → validate → commit wizard and reconciles duplicates', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);

    const marker = unique('Roster');
    const slug = marker.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const lastName = `Import ${marker}`;
    const email1 = `imp-avery-${slug}@example.test`;
    const email2 = `imp-blake-${slug}@example.test`;
    const email3 = `imp-casey-${slug}@example.test`;
    const company = `Imported Co ${marker}`;
    const header = 'First Name,Last Name,Email,Company Name,Status,Estimated Budget';
    const csv = [
      header,
      `Avery,${lastName},${email1},${company},New,12000`,
      `Blake,${lastName},${email2},${company},Contacted,24000`,
      `Casey,${lastName},${email3},${company},Qualified,36000`,
      // Duplicate email of row 1 → flagged as a possible duplicate.
      `Avery Clone,${lastName},${email1},${company},New,12000`,
    ].join('\n');

    await page.goto('/leads');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const modal = dialog(page, 'Import leads');
    await expect(modal).toBeVisible();
    await expect(modal.getByText('Drag and drop your file here')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Browse files' })).toBeVisible();

    // ---- The CSV template can be downloaded ----
    const template = await downloadFile(page, () => modal.getByRole('button', { name: 'Download template' }).click());
    expect(template.name).toBe('leads-import-template.csv');
    const templateText = template.buffer.toString('utf8');
    expect(templateText.split(/\r?\n/)[0]).toContain('First Name');
    expect(templateText.split(/\r?\n/)[0]).toContain('Last Name');

    // ---- Upload step: paste data ----
    await modal.getByRole('button', { name: 'Paste data instead' }).click();
    const paste = modal.locator('#import-paste');
    await expect(paste).toBeVisible();

    // A header-only paste is rejected with a clear error.
    await paste.fill(header);
    await modal.getByRole('button', { name: 'Use pasted data' }).click();
    await expect(modal.getByRole('alert')).toContainText('No data rows were found');

    await paste.fill(csv);
    await modal.getByRole('button', { name: 'Use pasted data' }).click();

    // ---- Map step ----
    await expect(modal.getByText('rows detected with')).toBeVisible();
    await expect(modal.getByText('4', { exact: true }).first()).toBeVisible();
    await expect(modal.locator('#map-firstName')).toHaveValue('First Name');
    await expect(modal.locator('#map-lastName')).toHaveValue('Last Name');
    await expect(modal.locator('#map-email')).toHaveValue('Email');
    await expect(modal.locator('#map-companyName')).toHaveValue('Company Name');
    await expect(modal.locator('#map-status')).toHaveValue('Status');
    await expect(modal.locator('#map-estimatedBudget')).toHaveValue('Estimated Budget');

    // A required column left unmapped blocks validation with an explicit warning.
    await modal.locator('#map-firstName').selectOption('');
    await expect(modal.getByText('Map the required column:')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Validate 4 rows' })).toBeDisabled();
    await modal.locator('#map-firstName').selectOption('First Name');
    await expect(modal.getByText('Map the required column:')).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Validate 4 rows' })).toBeEnabled();

    const validateWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/leads/import') && r.request().method() === 'POST');
    await modal.getByRole('button', { name: 'Validate 4 rows' }).click();
    const validateRes = await validateWait;
    expect((await validateWait).ok()).toBeTruthy();
    const validateBody = (await validateRes.request().postDataJSON()) as any;
    expect(validateBody.mode).toBe('validate');
    expect(validateBody.rows).toHaveLength(4);
    expect(validateBody.mapping.firstName).toBe('First Name');

    // ---- Preview & validate step ----
    await expect(modal.getByText('Total rows', { exact: true })).toBeVisible();
    await expect(modal.getByText('Ready to import', { exact: true })).toBeVisible();
    await expect(modal.getByText('Possible duplicates', { exact: true })).toBeVisible();
    await expect(modal.getByText('Rows with errors', { exact: true })).toBeVisible();
    await expect(modal.getByText('How should duplicates be handled?')).toBeVisible();
    await expect(modal.getByText('1 row(s) match an existing record or another row in this file.')).toBeVisible();

    const skipBtn = modal.getByRole('button', { name: /Skip duplicates/ });
    const importAnywayBtn = modal.getByRole('button', { name: /Import anyway/ });
    await expect(skipBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(modal.getByRole('button', { name: 'Import 3 rows' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Back to mapping' })).toBeVisible();

    await importAnywayBtn.click();
    await expect(importAnywayBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(modal.getByRole('button', { name: 'Import 4 rows' })).toBeVisible();
    await skipBtn.click();
    await expect(skipBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(modal.getByRole('button', { name: 'Import 3 rows' })).toBeVisible();

    // ---- Commit ----
    const commitWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/leads/import') && r.request().method() === 'POST');
    await modal.getByRole('button', { name: 'Import 3 rows' }).click();
    const commitRes = await commitWait;
    expect(commitRes.ok()).toBeTruthy();
    const commitBody = (await commitRes.request().postDataJSON()) as any;
    expect(commitBody.mode).toBe('commit');
    expect(commitBody.duplicateStrategy).toBe('skip');
    const result = unwrap(await commitRes.json());
    expect(result).toMatchObject({ module: 'leads', total: 4, imported: 3, skippedDuplicates: 1, skippedInvalid: 0 });
    expect(result.failed).toEqual([]);

    // ---- Done step ----
    await expect(modal.getByRole('heading', { name: 'Import complete' })).toBeVisible();
    await expect(modal.getByText('Duplicates skipped', { exact: true })).toBeVisible();
    await expect(modal.getByText('Invalid skipped', { exact: true })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Import more' })).toBeVisible();
    await expect(toast(page, '3 leads imported successfully.')).toBeVisible();

    // ---- Verify the created leads through the API ----
    const listBody = await readJson(await api.get(`/api/v1/leads?q=${encodeURIComponent(marker)}&pageSize=50`));
    const imported = (listBody.data ?? []) as any[];
    expect(listBody.meta.total).toBe(3);
    const byEmail = new Map(imported.map((l) => [l.email, l]));
    expect(byEmail.size).toBe(3);
    const avery = byEmail.get(email1);
    const blake = byEmail.get(email2);
    const casey = byEmail.get(email3);
    expect(avery, 'first row should be imported').toBeTruthy();
    expect(blake, 'second row should be imported').toBeTruthy();
    expect(casey, 'third row should be imported').toBeTruthy();
    for (const l of [avery, blake, casey]) {
      expect(l.lastName).toBe(lastName);
      expect(l.companyName).toBe(company);
    }
    expect(avery.firstName).toBe('Avery');
    expect(avery.status).toBe('New');
    expect(avery.estimatedBudget).toBe(12000);
    expect(blake.status).toBe('Contacted');
    expect(blake.estimatedBudget).toBe(24000);
    expect(casey.status).toBe('Qualified');
    expect(casey.estimatedBudget).toBe(36000);
    // The duplicate row was skipped: no "Avery Clone" was created.
    expect(imported.some((l) => l.firstName === 'Avery Clone')).toBe(false);

    // ---- Close the wizard and find the imported rows in the refreshed list ----
    await modal.getByRole('button', { name: 'Done' }).click();
    await expect(modal).toBeHidden();
    await clearToasts(page);

    const search = page.getByPlaceholder(/Search name, email, company, phone or lead number/);
    await search.fill(marker);
    await expect
      .poll(async () => {
        const res = await api.get(`/api/v1/leads?q=${encodeURIComponent(marker)}&pageSize=50`);
        return ((await readJson(res)).data ?? []).length;
      })
      .toBe(3);
    await expect(page.locator('table tbody tr')).toHaveCount(3);
    await expect(page.getByText(`Avery ${lastName}`, { exact: true })).toBeVisible();
    await expect(page.getByText(`Blake ${lastName}`, { exact: true })).toBeVisible();
    await expect(page.getByText(`Casey ${lastName}`, { exact: true })).toBeVisible();

    // Clean up: soft-delete the three imported leads.
    for (const l of [avery, blake, casey]) {
      const del = await api.delete(`/api/v1/leads/${l.id}`);
      expect(del.ok(), `cleanup delete failed: ${del.status()}`).toBeTruthy();
    }

    await context.close();
    await api.dispose();
  });
});
