import { test, expect } from '@playwright/test';
import { ACCOUNTS, expectAppReady, openAs } from './helpers';

/**
 * Smoke-navigates every module (and every settings tab) as the workspace owner.
 * Fails on HTTP errors, uncaught page errors, or an empty main region, which
 * catches broken routes, crashing client components and placeholder pages.
 */

const MODULE_ROUTES = [
  '/dashboard',
  '/leads',
  '/contacts',
  '/companies',
  '/deals',
  '/pipelines',
  '/activities',
  '/tasks',
  '/calendar',
  '/communications',
  '/products',
  '/quotes',
  '/reports',
  '/automation',
  '/team',
  '/notifications',
  '/settings',
  '/search?q=Acme',
  '/help',
];

const SETTINGS_TABS = [
  'profile',
  'notifications',
  'organization',
  'security',
  'members',
  'roles',
  'teams',
  'targets',
  'pipelines',
  'custom-fields',
  'scoring',
  'lookups',
  'tags',
  'email',
  'automation',
  'saved-reports',
  'audit',
];

test.describe('Module navigation', () => {
  test('every module route renders real content without errors', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(`${page.url()}: ${err.message}`));

    for (const route of MODULE_ROUTES) {
      const res = await page.goto(route);
      expect(res?.status(), `HTTP status for ${route}`).toBeLessThan(400);
      await expectAppReady(page);
      const main = page.locator('#main-content');
      await expect(main, `${route} should render a heading`).not.toBeEmpty();
      // Real content, not a blank shell.
      await expect
        .poll(async () => (await main.innerText()).trim().length, { message: `${route} main content length`, timeout: 15_000 })
        .toBeGreaterThan(60);
      const text = await main.innerText();
      expect(text, `${route} should not show an application error`).not.toMatch(/Application error|Unhandled Runtime Error|Something went wrong/i);
      // Pages that use PageHeader render an h1.
      await expect(page.locator('h1').first(), `${route} should have an h1 heading`).toBeVisible();
    }

    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    await context.close();
  });

  test('every settings tab renders its panel', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(`${page.url()}: ${err.message}`));

    for (const tab of SETTINGS_TABS) {
      await page.goto(`/settings?tab=${tab}`);
      await expectAppReady(page);
      await expect(page.locator('h1').first()).toBeVisible();
      const main = page.locator('#main-content');
      await expect
        .poll(async () => (await main.innerText()).trim().length, { message: `settings tab ${tab} content length` })
        .toBeGreaterThan(80);
      const text = await main.innerText();
      expect(text, `settings tab ${tab} should not show an application error`).not.toMatch(/Application error|Unhandled Runtime Error|Something went wrong/i);
      // The tab description from the navigation is shown as the page sub-heading; make sure a panel rendered.
      await expect(page.locator('nav[aria-label="Settings sections"], aside, [role="tablist"]').first()).toBeVisible();
    }

    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    await context.close();
  });

  test('command palette style quick create and help are reachable from the topbar', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto('/dashboard');
    await expectAppReady(page);

    await page.getByRole('button', { name: 'Quick create' }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'New Lead' }).click();
    await expect(page).toHaveURL(/\/leads\?new=1/);
    await expect(page.getByRole('dialog', { name: 'New lead' })).toBeVisible();

    await page.goto('/help');
    await expectAppReady(page);
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.locator('#main-content')).toContainText(/Velocity CRM/);
    await context.close();
  });
});
