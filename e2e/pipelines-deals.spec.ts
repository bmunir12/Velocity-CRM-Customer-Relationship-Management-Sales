import { test, expect, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Deals (create, advance stage with note, delete/restore, duplicate) and the
 * visual pipeline board (drag a card to another stage, persisted; analytics tab).
 */

async function getJson(api: APIRequestContext, url: string): Promise<any> {
  const res = await api.get(url);
  expect(res.ok(), `GET ${url} failed: ${res.status()} ${await res.text()}`).toBeTruthy();
  const body = await readJson(res);
  return body.data ?? body;
}

async function pipelineStages(api: APIRequestContext): Promise<{ pipelineId: string; stages: Array<{ id: string; name: string }> }> {
  const pipelines = await getJson(api, '/api/v1/pipelines');
  const list: any[] = Array.isArray(pipelines) ? pipelines : (pipelines.data ?? []);
  const pipeline = list.find((p) => p.isDefault) ?? list[0];
  return { pipelineId: pipeline.id, stages: pipeline.stages };
}

async function createDealApi(api: APIRequestContext, data: Record<string, unknown>): Promise<any> {
  const res = await api.post('/api/v1/deals', { data });
  expect(res.ok(), `create deal failed: ${res.status()} ${await res.text()}`).toBeTruthy();
  const body = await readJson(res);
  return body.data ?? body;
}

test.describe('Deals', () => {
  test('creates a deal in the UI, advances its stage with a note, deletes/restores it and duplicates it', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);
    const { stages } = await pipelineStages(api);
    const name = `${unique('Helios Expansion')} - E2E`;

    await page.goto('/deals');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Deals', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'New deal' }).click();
    const form = dialog(page, 'New deal');
    await expect(form).toBeVisible();
    await form.locator('#deal-name').fill(name);
    await form.locator('#deal-value').fill('42000');
    await form.locator('#deal-priority').selectOption('HIGH');
    await form.locator('#deal-companyId').selectOption({ index: 1 });
    const created = page.waitForResponse((r) => r.url().endsWith('/api/v1/deals') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Create deal' }).click();
    const createdRes = await created;
    expect(createdRes.status()).toBe(201);
    const createdBody = await createdRes.json();
    const deal = createdBody.data ?? createdBody;
    const dealId = deal.id as string;
    await expect(page.getByText('Deal created.').first()).toBeVisible();
    await expect(form).toBeHidden();

    // New deals open their detail page straight away.
    await expect(page).toHaveURL(new RegExp(`/deals/${dealId}`));
    await expect(page.getByRole('heading', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toBeVisible();
    await expect(page.locator('#main-content')).toContainText('New Lead');

    // Advance to the next stage in the pipeline with a note.
    const currentIdx = stages.findIndex((s) => s.id === deal.stageId);
    expect(currentIdx, 'created deal stage should exist in the pipeline').toBeGreaterThanOrEqual(0);
    const expectedNext = stages[currentIdx + 1];
    const moveBtn = page.getByRole('button', { name: `Move to ${expectedNext.name}` });
    await expect(moveBtn).toBeVisible();
    const nextLabel = expectedNext.name;
    await moveBtn.click();
    const moveModal = dialog(page, `Move to ${nextLabel}`);
    await expect(moveModal).toBeVisible();
    await moveModal.locator('#stage-note').fill('Discovery call booked for next Tuesday');
    const moved = page.waitForResponse((r) => r.url().includes(`/api/v1/deals/${dealId}/stage`) && r.request().method() === 'PATCH');
    await moveModal.getByRole('button', { name: 'Move deal' }).click();
    expect((await moved).ok()).toBeTruthy();
    await expect(page.getByText(`Deal moved to ${nextLabel}.`).first()).toBeVisible();
    await expect(moveModal).toBeHidden();

    // The heading badge, stage history and API all reflect the new stage.
    await expect(page.locator('#main-content')).toContainText('Discovery call booked for next Tuesday');
    const afterMove = await getJson(api, `/api/v1/deals/${dealId}`);
    expect(afterMove.stageId).toBe(expectedNext.id);
    expect(afterMove.stage?.name).toBe(expectedNext.name);
    expect(afterMove.probability).toBeGreaterThan(Number(deal.probability ?? 0));

    // Persisted across reload.
    await page.reload();
    await expectAppReady(page);
    await expect(page.locator('#main-content')).toContainText('Discovery call booked for next Tuesday');
    await expect(page.getByRole('button', { name: `Move to ${nextLabel}` })).toHaveCount(0);

    // Delete from the actions menu → returns to the list.
    await page.getByRole('button', { name: 'More deal actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete deal' }).click();
    const confirmDelete = dialog(page, 'Delete this deal?');
    await confirmDelete.getByRole('button', { name: 'Delete deal' }).click();
    await expect(page.getByText('Deal moved to deleted.').first()).toBeVisible();
    await expect(page).toHaveURL(/\/deals$/);
    await expectAppReady(page);

    // Hidden from active deals, visible and restorable from the Deleted view.
    const search = page.getByPlaceholder(/Search deal, company, contact or deal number/);
    await search.fill(name);
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(0);
    await page.getByRole('button', { name: 'Deleted', exact: true }).click();
    await expect(page.getByText('You are viewing deleted deals')).toBeVisible();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Restore deal' }).click();
    await expect(page.getByText('Deal restored.').first()).toBeVisible();

    await expect.poll(async () => (await getJson(api, `/api/v1/deals/${dealId}?includeDeleted=true`)).deletedAt).toBeFalsy();

    // Duplicate the restored deal from its detail page.
    await page.goto(`/deals/${dealId}`);
    await expectAppReady(page);
    await page.getByRole('button', { name: 'More deal actions' }).click();
    const dupRes = page.waitForResponse((r) => r.url().includes(`/api/v1/deals/${dealId}/duplicate`) && r.request().method() === 'POST' && r.ok());
    await page.getByRole('menuitem', { name: 'Duplicate deal' }).click();
    const dupBody = await readJson(await dupRes);
    const copy = dupBody.data ?? dupBody;
    expect(copy.id).toBeTruthy();
    expect(copy.id).not.toBe(dealId);
    await expect(page.getByText('Deal duplicated.').first()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/deals/${copy.id}`));
    await expect(page.getByRole('heading', { name: /\(copy\)/ })).toBeVisible();

    await context.close();
    await api.dispose();
  });
});

test.describe('Pipeline board', () => {
  test('drags a deal card to the next stage, persists the move and shows pipeline analytics', async ({ browser }) => {
    const api = await apiAs(ACCOUNTS.owner);
    const { pipelineId, stages } = await pipelineStages(api);
    const source = stages.find((s) => s.name === 'New Lead') ?? stages[0];
    const target = stages.find((s) => s.name === 'Contacted') ?? stages[1];
    const name = `${unique('Draco Drag')} — Board`;
    const deal = await createDealApi(api, { name, pipelineId, stageId: source.id, value: 15000, probability: 10 });

    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    await page.goto('/pipelines');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Pipelines', exact: true })).toBeVisible();
    await expect(page.locator('section[aria-label^="New Lead"]')).toBeVisible();
    await expect(page.locator('section[aria-label^="Contacted"]')).toBeVisible();

    // Filter the board to just our deal so the drag target is unambiguous.
    const boardSearch = page.getByPlaceholder(/Search deals or companies on this board/);
    await boardSearch.fill(name);
    const sourceCol = page.locator(`section[aria-label^="${source.name}"]`);
    const cardLink = sourceCol.getByRole('link', { name });
    await expect(cardLink).toBeVisible();
    await expect.poll(async () => page.locator('section[aria-label] div.cursor-grab').count()).toBe(1);

    // Drag the card (grab the body below the link) into the target column.
    const card = sourceCol.locator('div.cursor-grab').first();
    const cardBox = await card.boundingBox();
    const targetBox = await page.locator(`section[aria-label^="${target.name}"]`).boundingBox();
    expect(cardBox, 'source card bounding box').toBeTruthy();
    expect(targetBox, 'target column bounding box').toBeTruthy();
    const startX = cardBox!.x + cardBox!.width / 2;
    const startY = cardBox!.y + cardBox!.height - 14;
    const endX = targetBox!.x + targetBox!.width / 2;
    const endY = targetBox!.y + Math.min(180, targetBox!.height / 2);

    const patch = page.waitForResponse(
      (r) => r.url().includes(`/api/v1/deals/${deal.id}/stage`) && r.request().method() === 'PATCH',
      { timeout: 20_000 },
    );
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 12, startY - 6, { steps: 6 });
    await page.mouse.move(endX, endY, { steps: 25 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    const patchRes = await patch;
    expect(patchRes.ok(), `stage move failed: ${patchRes.status()} ${await patchRes.text()}`).toBeTruthy();

    // Toast confirms the move; the API confirms persistence.
    await expect(page.getByText(new RegExp(`Moved .* to ${target.name}\\.`)).first()).toBeVisible();
    await expect
      .poll(async () => (await getJson(api, `/api/v1/deals/${deal.id}`)).stageId, { timeout: 15_000 })
      .toBe(target.id);
    // After the refresh the card lives in the new column.
    await expect(page.locator(`section[aria-label^="${target.name}"]`).getByRole('link', { name })).toBeVisible();

    // Analytics tab renders real, data-derived panels.
    await boardSearch.fill('');
    await page.getByRole('tab', { name: 'Analytics' }).click();
    await expect(page).toHaveURL(/tab=analytics/);
    await expect(page.getByText('Stage conversion funnel')).toBeVisible();
    await expect(page.getByText('Pipeline value by stage')).toBeVisible();
    await expect(page.getByText('Weighted forecast', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Avg\. days/ })).toBeVisible();

    await context.close();
    await api.dispose();
  });
});
