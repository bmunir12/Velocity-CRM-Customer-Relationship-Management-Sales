import { test, expect, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

async function getJson(api: APIRequestContext, url: string): Promise<any> {
  const res = await api.get(url);
  expect(res.ok(), `GET ${url} failed: ${res.status()} ${await res.text()}`).toBeTruthy();
  const body = await readJson(res);
  return body.data ?? body;
}

async function listRows(api: APIRequestContext, url: string): Promise<any[]> {
  const body = await readJson(await api.get(url));
  return Array.isArray(body) ? body : (body.data ?? []);
}

test.describe('Products & Services', () => {
  test('creates, edits, deletes and restores a product with live margin and catalog stats', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);
    const stamp = Date.now().toString(36);
    const name = `${unique('Nebula Analytics Add-on')} - E2E`;
    const sku = `NEB-${stamp}`.toUpperCase();

    await page.goto('/products');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Products & Services', exact: true })).toBeVisible();

    // Create.
    await page.getByRole('button', { name: 'New product' }).first().click();
    const form = dialog(page, 'New product');
    await expect(form).toBeVisible();
    await form.locator('#product-name').fill(name);
    await form.locator('#product-sku').fill(sku);
    await form.locator('#product-category').fill('Software');
    await form.locator('#product-type').selectOption('SERVICE');
    await form.locator('#product-status').selectOption('ACTIVE');
    await form.locator('#product-unitPrice').fill('1200');
    await form.locator('#product-costPrice').fill('300');
    await form.locator('#product-taxRate').fill('10');
    await form.locator('#product-currency').fill('USD');
    await form.locator('#product-description').fill('Realtime product usage analytics bundle.');
    const createdRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/products') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Create product' }).click();
    const createdBody = await readJson(await createdRes);
    const product = createdBody.data ?? createdBody;
    const productId = product.id as string;
    expect(product.name).toBe(name);
    await expect(page.getByText('Product created.').first()).toBeVisible();
    await expect(form).toBeHidden();

    // The new row shows the price, computed margin (75%) and tax.
    const search = page.getByPlaceholder(/Search products by name, SKU, category or description/);
    await search.fill(name);
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    const row = page.locator('table.vc-table tbody tr').first();
    await expect(row).toContainText(name);
    await expect(row).toContainText(sku);
    await expect(row).toContainText('$1,200.00');
    await expect(row).toContainText('75.0%');
    await expect(row).toContainText('10.0%');
    await expect(row).toContainText('Service');

    // Server-side persistence.
    const saved = (await listRows(api, `/api/v1/products?q=${encodeURIComponent(sku)}`)).find((p) => p.id === productId);
    expect(saved?.unitPrice).toBe(1200);
    expect(saved?.costPrice).toBe(300);
    expect(saved?.sku).toBe(sku);

    // Edit: raise the price to 1500 → 80% margin, and mark inactive.
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Edit product' }).click();
    const edit = dialog(page, /^Edit product/);
    await expect(edit.locator('#product-name')).toHaveValue(name);
    await edit.locator('#product-unitPrice').fill('1500');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Product updated.').first()).toBeVisible();
    await expect(edit).toBeHidden();
    await expect(row).toContainText('$1,500.00');
    await expect(row).toContainText('80.0%');
    await expect
      .poll(async () => (await listRows(api, `/api/v1/products?q=${encodeURIComponent(sku)}`))[0]?.unitPrice)
      .toBe(1500);

    // Delete through the row menu → hidden from active, restorable from the Deleted view.
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete product' }).click();
    const confirm = dialog(page, 'Delete this product?');
    await confirm.getByRole('button', { name: 'Delete product' }).click();
    await expect(page.getByText('Product deleted. You can restore it from the Deleted view.').first()).toBeVisible();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(0);

    await page.getByRole('button', { name: 'Deleted', exact: true }).click();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await expect(page.locator('table.vc-table tbody tr').first()).toContainText(name);
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Restore product' }).click();
    await expect(page.getByText('Product restored.').first()).toBeVisible();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(0);

    // Back to active: the product is listed again.
    await page.getByRole('button', { name: 'Deleted products', exact: true }).click();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await expect(page.locator('table.vc-table tbody tr').first()).toContainText(name);
    await expect
      .poll(async () => (await listRows(api, `/api/v1/products?q=${encodeURIComponent(sku)}`))[0]?.deletedAt)
      .toBeFalsy();

    await context.close();
    await api.dispose();
  });
});

test.describe('Quotes', () => {
  test('builds a quote from catalog + custom lines, downloads its PDF, moves status, duplicates, edits and deletes/restores', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);
    const title = `${unique('Q1 Platform Rollout')} - E2E`;

    await page.goto('/quotes');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Quotes', exact: true })).toBeVisible();
    const statusTabs = page.getByRole('tablist', { name: 'Filter quotes by status' });
    await expect(statusTabs.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');

    // ---- Create: one catalog product + one custom line ----
    await page.getByRole('button', { name: 'New quote' }).first().click();
    const form = dialog(page, 'New quote');
    await expect(form).toBeVisible();
    await form.locator('#quote-title').fill(title);
    await form.locator('#quote-companyId').selectOption({ index: 1 });
    const companyName = (await form.locator('#quote-companyId option:checked').textContent())!.trim();
    await form.locator('#quote-terms').fill('Net 30. Valid for 30 days.');
    await form.locator('#quote-notes').fill('Internal: confirm procurement timeline.');

    // Pick a product from the catalog (loaded asynchronously).
    const productSelect = form.locator('select[aria-label="Add product from catalog"]');
    await expect(productSelect.locator('option')).not.toHaveCount(1);
    const productValue = await productSelect.locator('option').nth(1).getAttribute('value');
    await productSelect.selectOption(productValue!);
    const names = form.locator('input[id^="qi-name-"]');
    const prices = form.locator('input[id^="qi-price-"]');
    await expect(names).toHaveCount(1);
    const productName = await names.nth(0).inputValue();
    const productPrice = Number(await prices.nth(0).inputValue());
    expect(productName.length).toBeGreaterThan(0);
    expect(productPrice).toBeGreaterThan(0);

    // Add a custom line and price it.
    await form.getByRole('button', { name: 'Custom line' }).click();
    await expect(names).toHaveCount(2);
    await names.nth(1).fill('Onboarding & training');
    await prices.nth(1).fill('500');
    // Line total for the custom line renders immediately.
    await expect(form.getByText('$500.00').first()).toBeVisible();

    const createdRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/quotes') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Create quote' }).click();
    const createdBody = await readJson(await createdRes);
    const quote = createdBody.data ?? createdBody;
    const quoteId = quote.id as string;
    const quoteNumber = quote.quoteNumber as string;
    expect(quoteNumber).toBeTruthy();
    await expect(page.getByText(`Quote ${quoteNumber} created.`).first()).toBeVisible();

    // The detail modal opens for the new quote; check stored totals from the API.
    const detail = dialog(page, new RegExp(quoteNumber));
    await expect(detail).toBeVisible();
    await expect(detail).toContainText(title);
    await expect(detail).toContainText(companyName);
    await expect(detail).toContainText('Onboarding & training');
    await expect(detail).toContainText('Net 30. Valid for 30 days.');
    const stored = await getJson(api, `/api/v1/quotes/${quoteId}`);
    expect(stored.items).toHaveLength(2);
    expect(stored.status).toBe('DRAFT');
    expect(stored.subtotal).toBeCloseTo(productPrice + 500, 2);
    expect(stored.grandTotal).toBeGreaterThanOrEqual(productPrice + 500);
    expect(stored.grandTotal).toBeCloseTo(stored.subtotal - stored.discountTotal + stored.taxTotal, 2);
    expect(stored.company?.name).toBe(companyName);

    // ---- PDF: API returns a real PDF; the footer button downloads it ----
    const pdfRes = await api.get(`/api/v1/quotes/${quoteId}/pdf`);
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()['content-type']).toContain('application/pdf');
    expect(pdfRes.headers()['content-disposition']).toContain(`${quoteNumber}.pdf`);
    const pdfBuf = await pdfRes.body();
    expect(pdfBuf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const downloadPromise = page.waitForEvent('download');
    await detail.getByRole('button', { name: 'PDF', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${quoteNumber}.pdf`);
    await expect(page.getByText('PDF downloaded.').first()).toBeVisible();

    // ---- Status transitions: Draft → Sent → Accepted (locked) ----
    await detail.getByRole('button', { name: 'Mark as sent' }).click();
    await expect(page.getByText('Quote marked as Sent.').first()).toBeVisible();
    await expect.poll(async () => (await getJson(api, `/api/v1/quotes/${quoteId}`)).status).toBe('SENT');
    await expect(detail.getByText('Sent', { exact: true }).first()).toBeVisible();

    await detail.getByRole('button', { name: 'Mark accepted' }).click();
    await expect(page.getByText('Quote marked as Accepted.').first()).toBeVisible();
    await expect.poll(async () => (await getJson(api, `/api/v1/quotes/${quoteId}`)).status).toBe('ACCEPTED');
    await expect(detail).toContainText('This quote has been accepted');
    await expect(detail.getByRole('button', { name: 'Edit quote' })).toHaveCount(0);
    await expect(detail.getByRole('button', { name: 'Mark accepted' })).toHaveCount(0);

    // ---- Duplicate → opens the draft copy ----
    const dupRes = page.waitForResponse((r) => r.url().includes(`/api/v1/quotes/${quoteId}/duplicate`) && r.request().method() === 'POST');
    await detail.getByRole('button', { name: 'Duplicate' }).click();
    const dupBody = await readJson(await dupRes);
    const copy = dupBody.data ?? dupBody;
    const copyId = copy.id as string;
    const copyNumber = copy.quoteNumber as string;
    expect(copyNumber).not.toBe(quoteNumber);
    await expect(page.getByText(`Quote duplicated as ${copyNumber}.`).first()).toBeVisible();
    const copyDialog = dialog(page, new RegExp(copyNumber));
    await expect(copyDialog).toBeVisible();
    await expect(copyDialog.getByText('Draft', { exact: true }).first()).toBeVisible();

    // ---- Edit the copy: rename + adjust the custom line ----
    await copyDialog.getByRole('button', { name: 'Edit quote' }).click();
    const edit = dialog(page, /^Edit quote/);
    await expect(edit).toBeVisible();
    // Duplicating appends " (Copy)" to the title.
    await expect(edit.locator('#quote-title')).toHaveValue(`${title} (Copy)`);
    const editedTitle = `${title} (revised)`;
    await edit.locator('#quote-title').fill(editedTitle);
    await edit.locator('input[id^="qi-price-"]').nth(1).fill('750');
    const patchRes = page.waitForResponse((r) => r.url().includes(`/api/v1/quotes/${copyId}`) && r.request().method() === 'PATCH');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    expect((await patchRes).ok()).toBeTruthy();
    await expect(page.getByText('Quote updated.').first()).toBeVisible();
    const copyDetail = dialog(page, new RegExp(copyNumber));
    await expect(copyDetail).toBeVisible();
    await expect(copyDetail).toContainText(editedTitle);
    const updatedCopy = await getJson(api, `/api/v1/quotes/${copyId}`);
    expect(updatedCopy.title).toBe(editedTitle);
    expect(updatedCopy.subtotal).toBeCloseTo(productPrice + 750, 2);
    expect(updatedCopy.grandTotal).toBeGreaterThanOrEqual(productPrice + 750);
    expect(updatedCopy.status).toBe('DRAFT');

    // ---- Delete the copy from its detail modal, find it in Deleted quotes, restore ----
    await copyDetail.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirm = dialog(page, 'Delete this quote?');
    await confirm.getByRole('button', { name: 'Delete quote' }).click();
    await expect(page.getByText('Quote deleted. You can restore it from the Deleted view.').first()).toBeVisible();
    await expect(copyDetail).toBeHidden();
    const deletedCopy = (await listRows(api, `/api/v1/quotes?deleted=only&q=${encodeURIComponent(copyNumber)}`)).find((q) => q.id === copyId);
    expect(deletedCopy?.deletedAt, 'deleted copy should be listed in the Deleted view').toBeTruthy();

    const search = page.getByPlaceholder(/Search by quote number, title, company or contact/);
    await search.fill(copyNumber);
    await expect.poll(async () => page.locator('table.vc-table tbody tr').filter({ hasText: copyNumber }).count()).toBe(0);
    await page.getByRole('button', { name: 'Deleted', exact: true }).click();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').filter({ hasText: copyNumber }).count()).toBe(1);
    await page.getByRole('button', { name: `Actions for quote ${copyNumber}` }).click();
    await page.getByRole('menuitem', { name: 'Restore quote' }).click();
    await expect(page.getByText('Quote restored.').first()).toBeVisible();
    await expect
      .poll(async () => (await listRows(api, `/api/v1/quotes?deleted=only&q=${encodeURIComponent(copyNumber)}`)).some((q) => q.id === copyId))
      .toBe(false);
    await expect.poll(async () => page.locator('table.vc-table tbody tr').filter({ hasText: copyNumber }).count()).toBe(0);

    // Active list shows the restored copy again.
    await page.getByRole('button', { name: 'Deleted quotes', exact: true }).click();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').filter({ hasText: copyNumber }).count()).toBe(1);
    await expect(page.locator('table.vc-table tbody tr').filter({ hasText: copyNumber })).toContainText(editedTitle);

    await context.close();
    await api.dispose();
  });
});
