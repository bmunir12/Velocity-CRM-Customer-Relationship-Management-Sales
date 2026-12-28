import { test, expect } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Communications hub: unconfigured-SMTP state (never fakes delivery), template
 * CRUD + composer prefill/preview with sending disabled, signature CRUD and
 * default selection, and SMTP settings save/remove.
 */
test.describe('Communications', () => {
  test('manages templates, signatures, composer preview and SMTP settings', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const templateName = unique('Follow-up Nudge');
    const signatureName = unique('E2E Signoff');
    const subject = `${templateName} subject`;
    const editedSubject = `${subject} (edited)`;

    await page.goto('/communications');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Communications', exact: true })).toBeVisible();

    // The workspace has no SMTP configured: banner explains it and offers setup.
    await expect(page.getByText('Email delivery is not configured').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Configure SMTP' })).toBeVisible();
    const sections = page.getByRole('tablist', { name: 'Communications sections' });
    await expect(sections.getByRole('tab', { name: 'Email history' })).toHaveAttribute('aria-selected', 'true');

    // ---- Templates: create, edit ----
    await sections.getByRole('tab', { name: 'Templates' }).click();
    await expect(page).toHaveURL(/tab=templates/);
    await page.getByRole('button', { name: 'New template' }).first().click();
    const tplModal = dialog(page, 'New template');
    await expect(tplModal).toBeVisible();
    await tplModal.locator('#tpl-name').fill(templateName);
    await tplModal.locator('#tpl-category').fill('Sales');
    await tplModal.locator('#tpl-subject').fill(subject);
    await tplModal.locator('#tpl-body').fill('Hi there,\n\nThanks for your time today. I have attached the rollout plan.');
    await tplModal.getByRole('button', { name: 'Create template' }).click();
    await expect(page.getByText('Template created.').first()).toBeVisible();
    await expect(tplModal).toBeHidden();
    await expect(page.getByRole('heading', { name: templateName, exact: true })).toBeVisible();

    await page.getByRole('button', { name: `Edit template ${templateName}` }).click();
    const tplEdit = dialog(page, 'Edit template');
    await expect(tplEdit.locator('#tpl-name')).toHaveValue(templateName);
    await tplEdit.locator('#tpl-subject').fill(editedSubject);
    await tplEdit.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Template updated.').first()).toBeVisible();
    await expect(tplEdit).toBeHidden();
    await expect(page.getByText(`Subject: ${editedSubject}`)).toBeVisible();

    // ---- Composer: template fills subject/body, preview renders, sending is disabled ----
    await sections.getByRole('tab', { name: 'Compose' }).click();
    await expect(page).toHaveURL(/tab=send/);
    await expect(page.getByText('Email delivery is not configured.').first()).toBeVisible();
    const tplValue = await page.locator('#email-template option', { hasText: templateName }).first().getAttribute('value');
    expect(tplValue).toBeTruthy();
    await page.locator('#email-template').selectOption(tplValue!);
    await expect(page.locator('#email-subject')).toHaveValue(editedSubject);
    await expect(page.locator('#email-body')).toHaveValue(/Thanks for your time today/);
    await page.locator('#email-to').fill('buyer@example.test');
    await page.getByRole('button', { name: /Add Cc \/ Bcc/ }).click();
    await page.locator('#email-cc').fill('colleague@example.test');
    await page.locator('#email-bcc').fill('archive@example.test');
    await expect(page.getByText('buyer@example.test').first()).toBeVisible();
    await expect(page.getByText('archive@example.test').first()).toBeVisible();

    const preview = page.frameLocator('iframe[title="Message preview"]');
    await expect(preview.locator('body')).toContainText('Thanks for your time today');
    await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
    await expect(page.getByText('Sending as Olivia Bennett')).toBeVisible();
    await page.getByRole('button', { name: 'View history' }).click();
    await expect(page).toHaveURL(/tab=history/);

    // ---- Signatures: create, make default, delete ----
    await sections.getByRole('tab', { name: 'Signatures' }).click();
    await expect(page).toHaveURL(/tab=signatures/);
    await page.getByRole('button', { name: 'New signature' }).first().click();
    const sigModal = dialog(page, 'New signature');
    await sigModal.locator('#sig-name').fill(signatureName);
    await sigModal.locator('#sig-body').fill('Best regards,\nOlivia Bennett\nVelocity CRM');
    await sigModal.getByRole('button', { name: 'Create signature' }).click();
    await expect(page.getByText('Signature created.').first()).toBeVisible();
    await expect(sigModal).toBeHidden();
    await expect(page.getByRole('heading', { name: signatureName, exact: true })).toBeVisible();
    // Make it the default from its card (the innermost container holding both its Delete and Set default buttons).
    const sigCard = page
      .locator('div')
      .filter({ has: page.getByRole('button', { name: `Delete signature ${signatureName}` }) })
      .filter({ has: page.getByRole('button', { name: 'Set default' }) })
      .last();
    await sigCard.getByRole('button', { name: 'Set default' }).click();
    await expect(page.getByText(/is now your default signature\./).first()).toBeVisible();

    // The composer now offers the new default signature.
    await sections.getByRole('tab', { name: 'Compose' }).click();
    const sigOptions = page.locator('#email-signature option');
    await expect(sigOptions.filter({ hasText: signatureName }).first()).toBeAttached();

    // Back to signatures: delete ours.
    await sections.getByRole('tab', { name: 'Signatures' }).click();
    await page.getByRole('button', { name: `Delete signature ${signatureName}` }).click();
    const sigConfirm = dialog(page, 'Delete this signature?');
    await sigConfirm.getByRole('button', { name: 'Delete signature' }).click();
    await expect(page.getByText('Signature deleted.').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: signatureName, exact: true })).toHaveCount(0);

    // ---- Delete the template ----
    await sections.getByRole('tab', { name: 'Templates' }).click();
    await page.getByRole('button', { name: `Delete template ${templateName}` }).click();
    const tplConfirm = dialog(page, 'Delete this template?');
    await tplConfirm.getByRole('button', { name: 'Delete template' }).click();
    await expect(page.getByText('Template deleted.').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: templateName, exact: true })).toHaveCount(0);

    // ---- SMTP settings: save a configuration, then remove it (leaves the workspace unconfigured) ----
    await sections.getByRole('tab', { name: 'Email settings' }).click();
    await expect(page).toHaveURL(/tab=settings/);
    await expect(page.getByText('Email delivery is not configured').first()).toBeVisible();
    await page.locator('#smtp-host').fill('smtp.e2e-mail.test');
    await page.locator('#smtp-port').fill('587');
    await page.locator('#smtp-username').fill('e2e-smtp-user');
    await page.locator('#smtp-password').fill('e2e-smtp-secret');
    await page.locator('#smtp-fromName').fill('Velocity E2E Sales');
    await page.locator('#smtp-fromEmail').fill('e2e-sales@velocitycrm.test');
    const savedRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/email-settings') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save settings' }).click();
    expect((await savedRes).ok()).toBeTruthy();
    await expect(page.getByText(/SMTP settings saved/).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Email delivery is configured' })).toBeVisible();
    await expect(page.getByText('smtp.e2e-mail.test').first()).toBeVisible();

    // Verify via API that the password is never returned.
    const api = await apiAs(ACCOUNTS.owner);
    const settingsRes = await api.get('/api/v1/email-settings');
    const settingsBody = await readJson(settingsRes);
    const settings = settingsBody.data ?? settingsBody;
    expect(settings.status.configured).toBe(true);
    expect(settings.config.host).toBe('smtp.e2e-mail.test');
    expect(settings.config.hasPassword).toBe(true);
    expect(JSON.stringify(settings)).not.toContain('e2e-smtp-secret');

    await page.getByRole('button', { name: 'Remove saved configuration' }).click();
    const removeConfirm = dialog(page, 'Remove saved SMTP configuration?');
    await removeConfirm.getByRole('button', { name: 'Remove configuration' }).click();
    await expect(page.getByText('Saved SMTP configuration removed.').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Email delivery is not configured' })).toBeVisible();
    const afterRemove = await readJson(await api.get('/api/v1/email-settings'));
    expect((afterRemove.data ?? afterRemove).status.configured).toBe(false);
    await api.dispose();

    await context.close();
  });
});
