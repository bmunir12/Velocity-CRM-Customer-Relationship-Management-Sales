import { test, expect } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Dashboard KPIs/charts, date range presets, widget customisation, theme toggle
 * and global search.
 */

const KPI_LABELS = [
  'Total Revenue',
  'New Leads',
  'Qualified Leads',
  'Lead Conversion Rate',
  'Deals Won',
  'Deals Lost',
  'Win Rate',
  'Open Deals',
  'Pipeline Value',
  'Weighted Pipeline',
  'Average Deal Size',
  'Avg. Sales Cycle',
  'Activities Completed',
  'New Customers',
];

test.describe('Dashboard', () => {
  test('renders live KPIs, charts, date presets and widget customisation', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto('/dashboard');
    await expectAppReady(page);

    // 14 KPIs computed from the database.
    const kpiSection = page.locator('section[aria-label="Key performance indicators"]');
    for (const label of KPI_LABELS) {
      await expect(kpiSection.getByText(label, { exact: true })).toBeVisible();
    }
    // KPI values are loaded (not stuck on the skeleton grid): at least one currency figure is rendered.
    await expect(kpiSection.getByText('Total Revenue', { exact: true })).toBeVisible();
    await expect(kpiSection.locator('p, span, div').filter({ hasText: /^\$[\d,.]+/ }).first()).toBeVisible();

    // Charts with group tabs.
    const charts = page.locator('section[aria-label="Analytics charts"]');
    await expect(charts.getByRole('heading', { name: 'Performance analytics' })).toBeVisible();
    await expect(charts.getByText('Revenue Overview')).toBeVisible();
    const chartTabs = page.getByRole('tablist', { name: 'Chart groups' });
    await chartTabs.getByRole('tab', { name: /^Pipeline/ }).click();
    await expect(charts.getByText('Deals by Stage')).toBeVisible();
    await expect(charts.getByText('Revenue Overview')).toHaveCount(0);
    await chartTabs.getByRole('tab', { name: /^Forecast & activity/ }).click();
    await expect(charts.getByText('Revenue Forecast')).toBeVisible();
    await chartTabs.getByRole('tab', { name: /^All charts/ }).click();
    await expect(charts.getByText('Revenue Overview')).toBeVisible();

    // Date presets refetch dashboard data.
    const preset = page.locator('#dash-preset');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/dashboard') && r.ok()),
      preset.selectOption('last_30_days'),
    ]);
    await expect(kpiSection.getByText('Total Revenue', { exact: true })).toBeVisible();

    await preset.selectOption('custom');
    await expect(page.locator('#dash-from')).toBeVisible();
    await expect(page.locator('#dash-to')).toBeVisible();
    await page.locator('#dash-from').fill('2026-01-01');
    await page.locator('#dash-to').fill('2026-03-31');
    await expect(kpiSection.getByText('Total Revenue', { exact: true })).toBeVisible();

    // Customise widgets: hide "Notifications", save, verify, then restore.
    const widgets = page.locator('section[aria-label="Workspace widgets"]');
    await expect(widgets.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    const customise = dialog(page, 'Customize dashboard widgets');
    await expect(customise).toBeVisible();
    await customise.getByRole('checkbox', { name: 'Notifications' }).uncheck();
    const saved = page.waitForResponse((r) => r.url().includes('/api/v1/preferences') && r.ok());
    await customise.getByRole('button', { name: 'Save layout' }).click();
    await saved;
    await expect(customise).toBeHidden();
    await expect(widgets.getByRole('heading', { name: 'Notifications' })).toHaveCount(0);
    await expect(widgets.getByRole('heading', { name: 'Recent Leads' })).toBeVisible();

    // Restore the default widget set for later tests / subsequent runs.
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    const customiseAgain = dialog(page, 'Customize dashboard widgets');
    await customiseAgain.getByRole('checkbox', { name: 'Notifications' }).check();
    const savedAgain = page.waitForResponse((r) => r.url().includes('/api/v1/preferences') && r.ok());
    await customiseAgain.getByRole('button', { name: 'Save layout' }).click();
    await savedAgain;
    await expect(widgets.getByRole('heading', { name: 'Notifications' })).toBeVisible();

    await context.close();
  });

  test('toggles between dark and light themes and remembers the choice', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto('/dashboard');
    await expectAppReady(page);

    const html = page.locator('html');
    const startDark = await html.evaluate((el) => el.classList.contains('dark'));
    const toggleLabel = startDark ? 'Switch to light theme' : 'Switch to dark theme';
    await page.getByRole('button', { name: toggleLabel }).click();

    const nowDark = await html.evaluate((el) => el.classList.contains('dark'));
    expect(nowDark).toBe(!startDark);
    await expect(page.getByRole('button', { name: startDark ? 'Switch to dark theme' : 'Switch to light theme' })).toBeVisible();
    const stored = await page.evaluate(() => window.localStorage.getItem('vc-theme'));
    expect(stored).toBe(startDark ? 'light' : 'dark');

    // The preference survives a reload.
    await page.reload();
    await expectAppReady(page);
    expect(await html.evaluate((el) => el.classList.contains('dark'))).toBe(!startDark);

    // Restore the original theme.
    await page.getByRole('button', { name: startDark ? 'Switch to dark theme' : 'Switch to light theme' }).click();
    expect(await html.evaluate((el) => el.classList.contains('dark'))).toBe(startDark);
    await context.close();
  });
});

test.describe('Global search', () => {
  test('finds a newly created lead from the topbar and on the search results page', async ({ browser }) => {
    // Create a uniquely named lead through the API so the search test is independent of seed data.
    const api = await apiAs(ACCOUNTS.owner);
    const tag = unique('Zephyr');
    const lastName = `Quasar${Date.now().toString(36)}`;
    const created = await readJson(
      await api.post('/api/v1/leads', { data: { firstName: tag, lastName, email: `zephyr-${Date.now()}@example.test`, status: 'New' } }),
    );
    const lead = created.data ?? created;
    expect(lead.id).toBeTruthy();

    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto('/dashboard');
    await expectAppReady(page);

    const search = page.getByRole('combobox', { name: 'Search leads, contacts, companies, deals and more' });
    await search.click();
    await search.fill(lastName);
    const results = page.locator('#global-search-results');
    await expect(results).toBeVisible();
    const option = results.getByRole('option').filter({ hasText: lastName }).first();
    await expect(option).toBeVisible();
    await option.click();
    await expect(page).toHaveURL(new RegExp(`/leads/${lead.id}`));
    await expect(page.getByRole('heading', { name: new RegExp(lastName) })).toBeVisible();

    // Full search page.
    await page.goto(`/search?q=${encodeURIComponent(lastName)}`);
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
    await expect(page.locator('#main-content')).toContainText(lastName);

    // A search with no matches explains that honestly.
    await page.goto('/search?q=zzzz-no-such-record-zzzz');
    await expectAppReady(page);
    await expect(page.locator('#main-content')).toContainText(/no (results|matches)/i);

    await context.close();
    await api.dispose();
  });
});
