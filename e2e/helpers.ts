import { expect, request as playwrightRequest, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DEMO_PASSWORD = 'Demo@12345';
export const BASE_URL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;

// Playwright transpiles these files to CommonJS, so resolve paths from the project root (the cwd).
const AUTH_DIR = resolve(process.cwd(), 'e2e', '.auth');

/** Seeded accounts (password: Demo@12345). */
export const ACCOUNTS = {
  owner: 'owner@velocitycrm.test',
  admin: 'admin@velocitycrm.test',
  manager: 'manager@velocitycrm.test',
  rep: 'rep@velocitycrm.test',
  rep2: 'rep2@velocitycrm.test',
  viewer: 'viewer@velocitycrm.test',
  lumenOwner: 'owner@lumenlabs.test',
  lumenRep: 'rep@lumenlabs.test',
} as const;

/**
 * Returns a Playwright storage-state file with a real session cookie for the
 * given account. Logging in through the API once per account keeps the suite
 * well inside the login rate limit (the session is then reused by every test).
 */
export async function storageStateFor(email: string, password: string = DEMO_PASSWORD): Promise<string> {
  const safe = email.replace(/[^a-z0-9]+/gi, '_');
  const file = join(AUTH_DIR, `${safe}.json`);
  if (!existsSync(file)) {
    mkdirSync(AUTH_DIR, { recursive: true });
    const req = await playwrightRequest.newContext({ baseURL: BASE_URL });
    try {
      const res = await req.post('/api/v1/auth/login', { data: { email, password, rememberMe: true } });
      if (!res.ok()) throw new Error(`API login failed for ${email}: ${res.status()} ${await res.text()}`);
      await req.storageState({ path: file });
    } finally {
      await req.dispose();
    }
  }
  return file;
}

/** Opens a page authenticated as the given seeded account. */
export async function openAs(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const storageState = await storageStateFor(email);
  const context = await browser.newContext({ baseURL: BASE_URL, storageState, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  return { context, page };
}

/** An API request context authenticated as the given seeded account. */
export async function apiAs(email: string): Promise<APIRequestContext> {
  const storageState = await storageStateFor(email);
  return playwrightRequest.newContext({ baseURL: BASE_URL, storageState });
}

let counter = 0;
/** A short, unique, human-readable label so each run creates distinct records. */
export function unique(prefix: string): string {
  counter += 1;
  const stamp = Date.now().toString(36).slice(-5);
  return `${prefix} ${stamp}-${counter}`;
}

/** Signs in through the real login form. */
export async function signInViaUi(page: Page, email: string, password: string = DEMO_PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Waits for the app shell to be ready (sidebar + main region). */
export async function expectAppReady(page: Page): Promise<void> {
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await expect(page.locator('#main-content')).toBeVisible();
}

/** Clicks a sidebar navigation entry by its visible label. */
export async function navTo(page: Page, label: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: label, exact: true }).click();
}

/** Locates the open modal dialog by (partial) title. */
export function dialog(page: Page, title: string | RegExp) {
  return page.getByRole('dialog', { name: title });
}

/**
 * Inline form error/success alerts. Excludes Next.js's built-in route announcer,
 * which also carries role="alert" and would otherwise trip strict locators.
 */
export function alerts(page: Page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer__)');
}

/** Reads the JSON body of an API response, failing loudly on non-2xx. */
export async function readJson<T = any>(res: { ok(): boolean; status(): number; text(): Promise<string> }): Promise<T> {
  const text = await res.text();
  if (!res.ok()) throw new Error(`API request failed (${res.status()}): ${text.slice(0, 400)}`);
  return JSON.parse(text) as T;
}
