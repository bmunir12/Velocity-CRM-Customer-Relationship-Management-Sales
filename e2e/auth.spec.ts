import { test, expect, request as playwrightRequest } from '@playwright/test';
import * as OTPAuth from 'otpauth';
import { ACCOUNTS, BASE_URL, DEMO_PASSWORD, alerts, expectAppReady, openAs, readJson, signInViaUi, storageStateFor, unique } from './helpers';

/**
 * Authentication journeys: password login/logout, guarded routes, registration
 * + email verification, password reset, TOTP two-factor (with recovery codes),
 * and accepting a team invitation.
 */

function totpCode(secret: string): string {
  return new OTPAuth.TOTP({
    issuer: 'Velocity CRM',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  }).generate();
}

async function registerViaApi(email: string, password: string, extras: Record<string, unknown> = {}) {
  const req = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const res = await req.post('/api/v1/auth/register', {
    data: {
      firstName: 'Test',
      lastName: 'Owner',
      email,
      password,
      organizationName: unique('QA Workspace'),
      currency: 'USD',
      country: 'United States',
      ...extras,
    },
  });
  const body = await readJson(res);
  return { req, body: body.data ?? body };
}

test.describe('Authentication', () => {
  test('signs in with email and password, then signs out from the account menu', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('#login-email')).toBeVisible();

    await page.locator('#login-email').fill(ACCOUNTS.owner);
    await page.locator('#login-password').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expectAppReady(page);
    await expect(page.getByRole('button', { name: /Switch organization\. Current: Velocity Demo/ })).toBeVisible();

    // Sign out from the account menu and confirm the session is really gone.
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('#login-email')).toBeVisible();
    await context.close();
  });

  test('rejects invalid credentials with an honest error alert', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL });
    const page = await context.newPage();
    await signInViaUi(page, 'nobody@velocitycrm.test', 'WrongPassword999');
    await expect(alerts(page)).toContainText(/Invalid email or password/i);
    await expect(page).toHaveURL(/\/login/);
    await context.close();
  });

  test('registers a new workspace, verifies the email, and lands on the dashboard', async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const stamp = Date.now().toString(36);
    const email = `founder-${stamp}@example.test`;
    const orgName = `Northwind Labs ${stamp}`;

    await page.goto('/register');
    await page.locator('#reg-first').fill('Ada');
    await page.locator('#reg-last').fill('Lovelace');
    await page.locator('#reg-email').fill(email);
    await page.locator('#reg-password').fill('SecurePass123');
    await page.locator('#reg-org').fill(orgName);
    await page.locator('#reg-industry').selectOption('Technology');
    await page.locator('#reg-country').fill('United States');
    await page.locator('#reg-currency').selectOption('USD');
    await page.getByRole('button', { name: 'Create my workspace' }).click();

    // With SMTP blank the app routes straight to the verification link so the account can be verified for real.
    await expect(page).toHaveURL(/\/verify-email\?token=/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
    await page.getByRole('link', { name: 'Continue to dashboard' }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expectAppReady(page);
    await expect(page.getByRole('button', { name: new RegExp(`Switch organization\\. Current: ${orgName}`) })).toBeVisible();
    await context.close();
  });

  test('resets a forgotten password through the emailed link and signs in with the new password', async ({ browser }) => {
    const stamp = Date.now().toString(36);
    const email = `reset-${stamp}@example.test`;
    const { req } = await registerViaApi(email, 'OldPass12345');

    const context = await browser.newContext({ baseURL: BASE_URL });
    const page = await context.newPage();
    await page.goto('/forgot-password');
    await page.locator('#forgot-email').fill(email);
    await page.getByRole('button', { name: 'Send reset instructions' }).click();

    await expect(page.getByText('Check your inbox')).toBeVisible();
    const resetLink = page.getByRole('link', { name: /\/reset-password\?token=/ });
    await expect(resetLink).toBeVisible();
    await resetLink.click();

    await expect(page).toHaveURL(/\/reset-password\?token=/);
    await page.locator('#reset-password').fill('BrandNewPass456');
    await page.locator('#reset-confirm').fill('BrandNewPass456');
    await page.getByRole('button', { name: 'Update password' }).click();

    await expect(page).toHaveURL(/\/login/);
    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill('BrandNewPass456');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expectAppReady(page);

    // The old password no longer works.
    const second = await browser.newContext({ baseURL: BASE_URL });
    const secondPage = await second.newPage();
    await signInViaUi(secondPage, email, 'OldPass12345');
    await expect(alerts(secondPage)).toContainText(/Invalid email or password/i);
    await second.close();
    await context.close();
    await req.dispose();
  });

  test('enforces TOTP two-factor sign-in and accepts a single-use recovery code', async ({ browser }) => {
    const stamp = Date.now().toString(36);
    const email = `twofa-${stamp}@example.test`;
    const password = 'TwoFactorPass123';
    const { req } = await registerViaApi(email, password);

    const setup = (await readJson(await req.post('/api/v1/auth/2fa/setup', { data: {} }))).data;
    expect(setup.secret).toBeTruthy();
    const enabled = (await readJson(await req.post('/api/v1/auth/2fa/enable', { data: { secret: setup.secret, code: totpCode(setup.secret) } }))).data;
    expect(enabled.enabled).toBe(true);
    expect(enabled.recoveryCodes.length).toBeGreaterThanOrEqual(8);

    // 1) Authenticator app code.
    const context = await browser.newContext({ baseURL: BASE_URL });
    const page = await context.newPage();
    await signInViaUi(page, email, password);
    await expect(page).toHaveURL(/\/two-factor\?token=/);
    await page.locator('#totp-code').fill(totpCode(setup.secret));
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expectAppReady(page);
    await context.close();

    // 2) Recovery code (second sign-in requires a fresh challenge).
    const recoveryContext = await browser.newContext({ baseURL: BASE_URL });
    const recoveryPage = await recoveryContext.newPage();
    await signInViaUi(recoveryPage, email, password);
    await expect(recoveryPage).toHaveURL(/\/two-factor\?token=/);
    await recoveryPage.getByRole('button', { name: /Use a recovery code instead/i }).click();
    await recoveryPage.locator('#recovery-code').fill(enabled.recoveryCodes[0]);
    await recoveryPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(recoveryPage).toHaveURL(/\/dashboard/);
    await expectAppReady(recoveryPage);
    await recoveryContext.close();

    // 3) The same recovery code cannot be used twice.
    const thirdContext = await browser.newContext({ baseURL: BASE_URL });
    const thirdPage = await thirdContext.newPage();
    await signInViaUi(thirdPage, email, password);
    await expect(thirdPage).toHaveURL(/\/two-factor\?token=/);
    await thirdPage.getByRole('button', { name: /Use a recovery code instead/i }).click();
    await thirdPage.locator('#recovery-code').fill(enabled.recoveryCodes[0]);
    await thirdPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(alerts(thirdPage)).toContainText(/recovery code/i);
    await expect(thirdPage).toHaveURL(/\/two-factor/);
    await thirdContext.close();

    await req.dispose();
  });

  test('invites a teammate and lets them accept the invitation into the workspace', async ({ browser }) => {
    const adminApi = await playwrightRequest.newContext({ baseURL: BASE_URL, storageState: await storageStateFor(ACCOUNTS.owner) });
    const roles = (await readJson(await adminApi.get('/api/v1/roles'))).data as Array<{ id: string; name: string }>;
    const repRole = roles.find((r) => r.name === 'Sales Representative');
    expect(repRole, 'Sales Representative role should exist').toBeTruthy();

    const stamp = Date.now().toString(36);
    const email = `invitee-${stamp}@example.test`;
    const invite = (await readJson(await adminApi.post('/api/v1/invitations', { data: { email, roleId: repRole!.id, title: 'Account Executive' } }))).data;
    expect(invite.emailDelivered).toBe(false);
    expect(invite.inviteUrl).toContain('/accept-invitation?token=');

    const context = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(invite.inviteUrl);
    await expect(page.getByText('Create your account to join')).toBeVisible();
    await expect(page.locator('body')).toContainText('Velocity Demo');
    await page.locator('#invite-first').fill('Grace');
    await page.locator('#invite-last').fill('Hopper');
    await page.locator('#invite-password').fill('InvitePass123');
    await page.locator('#invite-confirm').fill('InvitePass123');
    await page.getByRole('button', { name: /Accept invitation & create account/i }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
    await expectAppReady(page);
    await expect(page.getByRole('button', { name: /Switch organization\. Current: Velocity Demo/ })).toBeVisible();
    await context.close();

    // The one-time link is now spent.
    const replay = await browser.newContext({ baseURL: BASE_URL });
    const replayPage = await replay.newPage();
    await replayPage.goto(invite.inviteUrl);
    await expect(replayPage.getByText(/already been accepted/i)).toBeVisible();
    await replay.close();
    await adminApi.dispose();
  });

  test('seeded workspace navigation is scoped to the signed-in organization', async ({ browser }) => {
    // Lumen Labs is a separate tenant; its owner sees Lumen Labs, never Velocity Demo.
    const { context, page } = await openAs(browser, ACCOUNTS.lumenOwner);
    await page.goto('/dashboard');
    await expectAppReady(page);
    await expect(page.getByRole('button', { name: /Switch organization\. Current: Lumen Labs/ })).toBeVisible();
    await page.getByRole('button', { name: /Switch organization/ }).click();
    // The switcher only lists organizations this account is a member of.
    const menu = page.getByRole('menu');
    await expect(menu).toContainText('Lumen Labs');
    await expect(menu).not.toContainText('Velocity Demo');
    await context.close();
  });
});
