import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Reports hub: four live report types, period presets, custom date range,
 * owner/team/pipeline filters, saved-report create/apply/rename/delete and
 * CSV/XLSX/PDF exports.
 */
test.describe('Reports', () => {
  test('switches report types, filters by period/owner, saves/renames/deletes views and exports CSV, Excel and PDF', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);
    const savedName = unique('E2E Sales Review');
    const renamed = `${savedName} (renamed)`;
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    await page.goto('/reports');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();

    // Sales report is the default and renders live summary figures.
    await expect(page.getByRole('heading', { name: 'Sales Report', exact: true })).toBeVisible();
    await expect(page.getByText('Revenue Won', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Deals Won', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Win Rate', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Weighted Pipeline', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sales by Representative' })).toBeVisible();

    // Switch through all four report types.
    const typeTabs = page.getByRole('tablist', { name: 'Report type' });
    await expect(typeTabs.getByRole('tab', { name: 'Sales Reports' })).toHaveAttribute('aria-selected', 'true');

    await typeTabs.getByRole('tab', { name: 'Lead Reports' }).click();
    await expect(page).toHaveURL(/type=leads/);
    await expect(page.getByRole('heading', { name: 'Lead Report', exact: true })).toBeVisible();
    await expect(page.getByText('Leads Created', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Conversion Rate', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Leads by Source' })).toBeVisible();

    await typeTabs.getByRole('tab', { name: 'Activity Reports' }).click();
    await expect(page).toHaveURL(/type=activities/);
    await expect(page.getByRole('heading', { name: 'Activity Report', exact: true })).toBeVisible();
    await expect(page.getByText('Activities Logged', { exact: true }).first()).toBeVisible();

    await typeTabs.getByRole('tab', { name: 'Customer Reports' }).click();
    await expect(page).toHaveURL(/type=customers/);
    await expect(page.getByRole('heading', { name: 'Customer Report', exact: true })).toBeVisible();

    // Back to sales; presets drive aria-pressed state.
    await typeTabs.getByRole('tab', { name: 'Sales Reports' }).click();
    await expect(page.getByRole('heading', { name: 'Sales Report', exact: true })).toBeVisible();
    const last30 = page.getByRole('button', { name: 'Last 30 days', exact: true });
    await last30.click();
    await expect(last30).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Last 90 days', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Last 90 days', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Last 90 days', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // Custom range: validation then apply.
    await page.getByRole('button', { name: /Custom range/ }).click();
    const rangeModal = dialog(page, 'Custom date range');
    await expect(rangeModal).toBeVisible();
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const fromStr = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 20));
    const toStr = ymd(today);
    await rangeModal.locator('#report-range-from').fill(toStr);
    await rangeModal.locator('#report-range-to').fill(fromStr);
    // max/min attributes prevent an inverted range in the picker; submit stays valid only when from <= to.
    await rangeModal.locator('#report-range-from').fill(fromStr);
    await rangeModal.locator('#report-range-to').fill(toStr);
    await rangeModal.getByRole('button', { name: 'Apply range' }).click();
    await expect(rangeModal).toBeHidden();
    await expect(page.getByRole('button', { name: new RegExp(`${fromStr}.*${toStr}`) })).toBeVisible();

    // Owner filter narrows the report, shows chips and can be reset.
    const ownerFilter = page.getByLabel('Filter by owner');
    const ownerValue = await ownerFilter.locator('option').nth(1).getAttribute('value');
    const ownerLabel = ((await ownerFilter.locator('option').nth(1).textContent()) ?? '').trim();
    await ownerFilter.selectOption(ownerValue!);
    await expect(page.getByText(`Owner: ${ownerLabel}`).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Reset all/ })).toBeVisible();
    await page.getByRole('button', { name: /^Reset all/ }).click();
    await expect(ownerFilter).toHaveValue('');
    await expect(page.getByLabel('Filter by team')).toHaveValue('');
    await expect(page.getByLabel('Filter by pipeline')).toHaveValue('');

    // ---- Save the current view (reset to the default last 12 months, sales) ----
    await page.getByRole('button', { name: 'Save report' }).click();
    const saveModal = dialog(page, 'Save this report view');
    await expect(saveModal).toBeVisible();
    await saveModal.locator('#save-report-name').fill(savedName);
    const saveRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/saved-reports') && r.request().method() === 'POST');
    await saveModal.getByRole('button', { name: 'Save report' }).click();
    const savedBody = await readJson(await saveRes);
    const savedReport = savedBody.data ?? savedBody;
    expect(savedReport.name).toBe(savedName);
    expect(savedReport.reportType).toBe('sales');
    await expect(saveModal).toBeHidden();
    await expect(page.getByText(/to your saved reports\./).first()).toBeVisible();
    await expect(page.getByText(savedName, { exact: true }).first()).toBeVisible();

    // Switch to a different type + preset, then re-open the saved view in one click.
    await typeTabs.getByRole('tab', { name: 'Activity Reports' }).click();
    await expect(page.getByRole('heading', { name: 'Activity Report', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'This month', exact: true }).click();
    await page.locator('aside').getByRole('button', { name: new RegExp(esc(savedName)) }).first().click();
    await expect(page.getByText(/Loaded saved report/).first()).toBeVisible();
    await expect(page).toHaveURL(/type=sales/);
    await expect(page.getByRole('heading', { name: 'Sales Report', exact: true })).toBeVisible();
    await expect(typeTabs.getByRole('tab', { name: 'Sales Reports' })).toHaveAttribute('aria-selected', 'true');
    // The default last-12-months window matches "This year" in December (preset matcher picks the first match).
    const defaultPresetLabel = new Date().getMonth() === 11 ? 'This year' : 'Last 12 months';
    await expect(page.getByRole('button', { name: defaultPresetLabel, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'This month', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText(`Saved view: ${savedName}`).first()).toBeVisible();

    // ---- Exports: CSV, XLSX and PDF (downloads + toast) ----
    // Toasts render top-right and can overlap the Export button; wait for them to clear before clicking again.
    const toastsClear = async () => {
      // Dismiss any visible toast via its close button (hovering pauses Sonner's auto-dismiss timer).
      const closeButtons = page.locator('[data-sonner-toast] [data-close-button]');
      for (let i = (await closeButtons.count()) - 1; i >= 0; i--) {
        await closeButtons.nth(i).click({ force: true }).catch(() => {});
      }
      await page.mouse.move(4, 4);
      await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
    };
    const exportBtn = page.getByRole('button', { name: /^Export/ });
    await toastsClear();
    const csvDownload = page.waitForEvent('download');
    await exportBtn.click();
    await page.getByRole('menuitem', { name: 'Download CSV' }).click();
    const csv = await csvDownload;
    expect(csv.suggestedFilename()).toMatch(/^sales-report-.+\.csv$/);
    await expect(page.getByText('Report exported as CSV.').first()).toBeVisible();
    const csvPath = await csv.path();
    expect(csvPath).toBeTruthy();
    const csvText = fs.readFileSync(csvPath!, 'utf8');
    expect(csvText).toContain('Sales Report');

    await toastsClear();
    const xlsxDownload = page.waitForEvent('download');
    await exportBtn.click();
    await page.getByRole('menuitem', { name: 'Download Excel (XLSX)' }).click();
    const xlsx = await xlsxDownload;
    expect(xlsx.suggestedFilename()).toMatch(/^sales-report-.+\.xlsx$/);
    await expect(page.getByText('Report exported as XLSX.').first()).toBeVisible();
    const xlsxPath = await xlsx.path();
    expect(fs.readFileSync(xlsxPath!).subarray(0, 2).toString('latin1')).toBe('PK');

    await toastsClear();
    const pdfDownload = page.waitForEvent('download');
    await exportBtn.click();
    await page.getByRole('menuitem', { name: 'Download PDF' }).click();
    const pdf = await pdfDownload;
    expect(pdf.suggestedFilename()).toMatch(/^sales-report-.+\.pdf$/);
    await expect(page.getByText('Report exported as PDF.').first()).toBeVisible();
    const pdfPath = await pdf.path();
    expect(fs.readFileSync(pdfPath!).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    await toastsClear();

    // Server-side export endpoint agrees (content types).
    const apiCsv = await api.get('/api/v1/reports/leads/export?format=csv&from=2026-01-01&to=2026-12-31');
    expect(apiCsv.status()).toBe(200);
    expect(apiCsv.headers()['content-type']).toContain('text/csv');
    const apiXlsx = await api.get('/api/v1/reports/leads/export?format=xlsx&from=2026-01-01&to=2026-12-31');
    expect(apiXlsx.headers()['content-type']).toContain('spreadsheetml');
    const apiPdf = await api.get('/api/v1/reports/customers/export?format=pdf&from=2026-01-01&to=2026-12-31');
    expect(apiPdf.headers()['content-type']).toContain('application/pdf');
    expect((await apiPdf.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');

    // ---- Rename the saved report ----
    await page.getByRole('button', { name: `Rename ${savedName}` }).click();
    const renameModal = dialog(page, 'Rename saved report');
    await expect(renameModal.locator('#rename-saved-report')).toHaveValue(savedName);
    await renameModal.locator('#rename-saved-report').fill(renamed);
    const renameRes = page.waitForResponse((r) => r.url().includes(`/api/v1/saved-reports/${savedReport.id}`) && r.request().method() === 'PATCH');
    await renameModal.getByRole('button', { name: 'Save name' }).click();
    expect((await renameRes).ok()).toBeTruthy();
    await expect(page.getByText('Saved report renamed.').first()).toBeVisible();
    await expect(renameModal).toBeHidden();
    await expect(page.getByText(renamed, { exact: true }).first()).toBeVisible();

    const savedList = await readJson(await api.get('/api/v1/saved-reports'));
    const savedRows: any[] = Array.isArray(savedList) ? savedList : (savedList.data ?? []);
    expect(savedRows.find((s) => s.id === savedReport.id)?.name).toBe(renamed);
    await toastsClear();

    // ---- Delete the saved report ----
    await page.getByRole('button', { name: `Delete ${renamed}` }).click();
    const delConfirm = dialog(page, 'Delete this saved report?');
    await delConfirm.getByRole('button', { name: 'Delete saved report' }).click();
    await expect(page.getByText('Saved report deleted.').first()).toBeVisible();
    await expect(delConfirm).toBeHidden();
    await expect(page.getByRole('button', { name: `Delete ${renamed}` })).toHaveCount(0);
    const afterDelete = await readJson(await api.get('/api/v1/saved-reports'));
    const afterRows: any[] = Array.isArray(afterDelete) ? afterDelete : (afterDelete.data ?? []);
    expect(afterRows.some((s) => s.id === savedReport.id)).toBe(false);

    await context.close();
    await api.dispose();
  });
});
