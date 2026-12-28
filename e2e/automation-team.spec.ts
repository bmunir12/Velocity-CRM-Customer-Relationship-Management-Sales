import { test, expect, type Page } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Automation builder + execution log, and Sales Team (leaderboard, targets, teams).
 */

function unwrap(body: any): any {
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  return body;
}

/** Dismiss any visible toast (hovering a Sonner toast pauses its auto-dismiss timer). */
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

test.describe('Automation & sales team', () => {
  test('builds an automation, runs it on a new lead, inspects the execution log and deletes it', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);

    const suffix = unique('Auto');
    const slug = suffix.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const name = `Route new leads ${suffix}`;
    const taskToken = `auto-task-${slug}`;
    const tagName = `auto-tag-${slug}`.slice(0, 40);
    const condValue = 'auto-e2e';

    await page.goto('/automation');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Automation', exact: true })).toBeVisible();

    // ---- Create through the builder (including validation feedback) ----
    await page.getByRole('button', { name: 'New automation' }).first().click();
    const modal = dialog(page, 'New automation');
    await expect(modal).toBeVisible();

    await modal.getByRole('button', { name: 'Create automation' }).click();
    await expect(modal.getByText('Give your automation a name.')).toBeVisible();

    await modal.locator('#auto-name').fill(name);
    await modal.locator('#auto-trigger').selectOption('lead.created');
    await modal.locator('#auto-description').fill('E2E automation: creates a follow-up task and tags the lead.');
    await modal.locator('input[id^="act-"][id$="-title"]').first().fill(`Automation follow-up ${taskToken}`);
    await modal.locator('input[id^="act-"][id$="-days"]').first().fill('2');
    await modal.locator('select[id^="act-"][id$="-priority"]').first().selectOption('HIGH');

    await modal.getByRole('button', { name: 'Add action' }).click();
    await modal.locator('select[aria-label="Action 2 type"]').selectOption('add_tag');
    await modal.locator('input[id^="act-"][id$="-tag"]').fill(tagName);

    const createWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/automations') && r.request().method() === 'POST');
    await modal.getByRole('button', { name: 'Create automation' }).click();
    const createRes = await createWait;
    expect(createRes.status()).toBe(201);
    const created = unwrap(await createRes.json());
    await expect(toast(page, 'Automation created.')).toBeVisible();
    await expect(modal).toBeHidden();

    expect(created.name).toBe(name);
    expect(created.triggerType).toBe('lead.created');
    expect(created.isActive).toBe(true);
    expect(created.conditions).toEqual({ logic: 'AND', rules: [] });
    expect(created.actions).toHaveLength(2);
    expect(created.actions[0]).toMatchObject({ type: 'create_task', priority: 'HIGH', dueInDays: 2, title: `Automation follow-up ${taskToken}` });
    expect(created.actions[1]).toMatchObject({ type: 'add_tag', tag: tagName });

    // The new card renders the trigger, action summary and an active switch.
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByText('Lead Created').first()).toBeVisible();
    await expect(page.getByText(new RegExp(`Create task .*Automation follow-up ${taskToken}.* due in 2d`))).toBeVisible();
    await expect(page.getByText(new RegExp(`Add tag .*${tagName}`))).toBeVisible();
    await expect(page.getByRole('switch', { name: `Pause automation ${name}` })).toBeVisible();

    // ---- Edit: narrow the automation with a condition ----
    await clearToasts(page);
    await page.getByRole('button', { name: `Actions for automation ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Edit automation' }).click();
    const editModal = dialog(page, /^Edit automation/);
    await expect(editModal).toBeVisible();
    await expect(editModal.locator('#auto-name')).toHaveValue(name);
    await expect(editModal.locator('#auto-trigger')).toHaveValue('lead.created');
    await expect(editModal.locator('#auto-description')).toHaveValue('E2E automation: creates a follow-up task and tags the lead.');

    await editModal.getByRole('button', { name: 'Add condition' }).click();
    await editModal.locator('select[aria-label="Condition 1 field"]').selectOption('email');
    await editModal.locator('select[aria-label="Condition 1 operator"]').selectOption('contains');
    await editModal.locator('input[aria-label="Condition 1 value"]').fill(condValue);

    const patchWait = page.waitForResponse((r) => r.url().includes(`/api/v1/automations/${created.id}`) && r.request().method() === 'PATCH');
    await editModal.getByRole('button', { name: 'Save changes' }).click();
    expect((await patchWait).ok()).toBeTruthy();
    await expect(toast(page, 'Automation updated.')).toBeVisible();
    await expect(editModal).toBeHidden();

    const listAfterEdit = unwrap(await readJson(await api.get('/api/v1/automations'))) as any[];
    const edited = listAfterEdit.find((a) => a.id === created.id);
    expect(edited.conditions).toEqual({ logic: 'AND', rules: [{ field: 'email', operator: 'contains', value: condValue }] });
    await expect(page.getByText(/Email contains/).first()).toBeVisible();

    // ---- Pause / activate ----
    await clearToasts(page);
    await page.getByRole('switch', { name: `Pause automation ${name}` }).click();
    await expect(toast(page, name).filter({ hasText: /paused\./ })).toBeVisible();
    await expect(page.getByRole('switch', { name: `Activate automation ${name}` })).toBeVisible();
    await expect
      .poll(async () => {
        const rows = unwrap(await readJson(await api.get('/api/v1/automations'))) as any[];
        return rows.find((a) => a.id === created.id)?.isActive;
      })
      .toBe(false);

    await clearToasts(page);
    await page.getByRole('switch', { name: `Activate automation ${name}` }).click();
    await expect(toast(page, /is now active\./)).toBeVisible();
    await expect(page.getByRole('switch', { name: `Pause automation ${name}` })).toBeVisible();
    await expect
      .poll(async () => {
        const rows = unwrap(await readJson(await api.get('/api/v1/automations'))) as any[];
        return rows.find((a) => a.id === created.id)?.isActive;
      })
      .toBe(true);

    // ---- Trigger it for real: create a lead that matches the condition ----
    const leadEmail = `${condValue}-${slug}@example.test`;
    const firstName = 'Nova';
    const lastName = `Lead ${suffix}`;
    const leadRes = await api.post('/api/v1/leads', {
      data: { firstName, lastName, email: leadEmail, companyName: `Automation Co ${suffix}`, status: 'New' },
    });
    expect(leadRes.ok(), `create lead failed: ${leadRes.status()} ${await leadRes.text()}`).toBeTruthy();
    const lead = unwrap(await leadRes.json());

    let execution: any = null;
    await expect
      .poll(
        async () => {
          const body = await readJson(await api.get(`/api/v1/automations/executions?automationId=${created.id}&pageSize=10`));
          execution = ((body.data ?? []) as any[]).find((e) => e.triggerRecordId === lead.id) ?? null;
          return execution?.status ?? null;
        },
        { timeout: 30_000, intervals: [250, 500, 750, 1000] },
      )
      .toBe('SUCCESS');

    expect(execution.triggerType).toBe('lead.created');
    expect(execution.triggerRecordType).toBe('lead');
    expect(execution.attempt).toBe(1);
    expect(execution.error).toBeNull();
    expect(execution.automation?.name).toBe(name);
    expect(execution.log).toHaveLength(2);
    expect(execution.log.map((l: any) => l.action)).toEqual(['create_task', 'add_tag']);
    expect(execution.log.every((l: any) => l.status === 'success')).toBe(true);
    expect(execution.log[0].detail).toBe(`Task created: Automation follow-up ${taskToken}`);
    expect(execution.log[1].detail).toBe(`Tag "${tagName}" added.`);
    expect(execution.payload.label).toBe(`${firstName} ${lastName}`);

    // The automation's side effects are real: the lead has the tag and a task exists.
    const leadAfterBody = await readJson(await api.get(`/api/v1/leads/${lead.id}`));
    const leadAfter = leadAfterBody.data ?? leadAfterBody;
    expect((leadAfter.tags ?? []).map((t: any) => t.name)).toContain(tagName);

    const tasksBody = await readJson(await api.get(`/api/v1/tasks?q=${encodeURIComponent(taskToken)}&pageSize=50`));
    const task = ((tasksBody.data ?? []) as any[]).find((t) => t.title === `Automation follow-up ${taskToken}`);
    expect(task, 'automation-created task should exist').toBeTruthy();
    expect(task.leadId).toBe(lead.id);
    expect(task.priority).toBe('HIGH');

    // The automation now reports a run.
    await expect
      .poll(async () => {
        const rows = unwrap(await readJson(await api.get('/api/v1/automations'))) as any[];
        return rows.find((a) => a.id === created.id)?.runCount;
      })
      .toBeGreaterThanOrEqual(1);

    // ---- Execution log tab ----
    await clearToasts(page);
    const tabs = page.getByRole('tablist', { name: 'Automation sections' });
    await tabs.getByRole('tab', { name: /Execution log/ }).click();
    const automationFilter = page.locator('select[aria-label="Filter executions by automation"]');
    await expect(automationFilter).toBeVisible();
    await automationFilter.selectOption(created.id);

    const execAction = page.getByRole('button', { name: `Actions for execution ${execution.id}` });
    await expect(execAction).toBeVisible();
    await execAction.click();
    await page.getByRole('menuitem', { name: 'View execution' }).click();

    const execModal = dialog(page, /Execution/);
    await expect(execModal).toBeVisible();
    await expect(execModal.getByText('Every action completed successfully.')).toBeVisible();
    await expect(execModal.getByText('Action log')).toBeVisible();
    await expect(execModal.getByText('Create Task', { exact: true })).toBeVisible();
    await expect(execModal.getByText('Add Tag', { exact: true })).toBeVisible();
    await expect(execModal.getByText(`Task created: Automation follow-up ${taskToken}`)).toBeVisible();
    await expect(execModal.getByText(`Tag "${tagName}" added.`)).toBeVisible();
    await expect(execModal.getByRole('link', { name: `${firstName} ${lastName}` })).toBeVisible();
    await execModal.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(execModal).toBeHidden();

    // A successful execution offers no retry action.
    await clearToasts(page);
    await page.getByRole('button', { name: `Actions for execution ${execution.id}` }).click();
    await expect(page.getByRole('menuitem', { name: 'View execution' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Retry actions' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // ---- Delete the automation ----
    await tabs.getByRole('tab', { name: /Automations/ }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await clearToasts(page);
    await page.getByRole('button', { name: `Actions for automation ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete automation' }).click();
    const delModal = dialog(page, 'Delete this automation?');
    await expect(delModal).toBeVisible();
    await expect(delModal).toContainText(name);
    const delWait = page.waitForResponse((r) => r.url().includes(`/api/v1/automations/${created.id}`) && r.request().method() === 'DELETE');
    await delModal.getByRole('button', { name: 'Delete automation' }).click();
    expect((await delWait).ok()).toBeTruthy();
    await expect(toast(page, 'Automation deleted.')).toBeVisible();
    await expect(delModal).toBeHidden();
    await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0);

    const listAfterDelete = unwrap(await readJson(await api.get('/api/v1/automations'))) as any[];
    expect(listAfterDelete.some((a) => a.id === created.id)).toBe(false);

    await context.close();
    await api.dispose();
  });

  test('sets, updates and removes sales targets, and creates, edits and deletes a team', async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);

    const teamName = `Pod ${unique('Tiger')}`;
    const teamDesc = 'E2E sales pod focused on mid-market accounts.';
    const stamp = Date.now();
    const memberPeriod = `${2100 + (stamp % 800)}-${String(1 + (stamp % 12)).padStart(2, '0')}`;
    const teamPeriod = `${2100 + ((stamp + 17) % 800)}-${String(1 + ((stamp + 5) % 12)).padStart(2, '0')}`;

    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    await page.goto('/team');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Sales Team', exact: true })).toBeVisible();
    const tabs = page.getByRole('tablist', { name: 'Sales team sections' });
    await expect(tabs.getByRole('tab', { name: 'Leaderboard' })).toHaveAttribute('aria-selected', 'true');

    // ---- Leaderboard: real, API-consistent data for the current month ----
    const lbBody = unwrap(await readJson(await api.get(`/api/v1/leaderboard?period=${currentMonth}`)));
    expect(lbBody.period).toBe(currentMonth);
    expect(lbBody.rows.length).toBeGreaterThan(0);
    expect(lbBody.rows.map((r: any) => r.rank)).toEqual(lbBody.rows.map((_: any, i: number) => i + 1));
    expect(lbBody.totals.revenue).toBeCloseTo(lbBody.rows.reduce((s: number, r: any) => s + r.revenue, 0), 1);
    const top = lbBody.rows[0];
    await expect(page.getByRole('heading', { name: 'All representatives', exact: true })).toBeVisible();
    await expect(page.getByText(`${top.user.firstName} ${top.user.lastName}`).first()).toBeVisible();
    await expect(page.getByRole('table').getByText(`${top.user.firstName} ${top.user.lastName}`).first()).toBeVisible();

    // ---- Month navigation ----
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(page).toHaveURL(new RegExp(`period=${prevMonth}`));
    await expect(page.getByText('Past month').first()).toBeVisible();
    const prevBody = unwrap(await readJson(await api.get(`/api/v1/leaderboard?period=${prevMonth}`)));
    expect(prevBody.period).toBe(prevMonth);
    await expect(page.getByRole('button', { name: 'This month' })).toBeVisible();
    await page.getByRole('button', { name: 'This month' }).click();
    await expect(page).toHaveURL(new RegExp(`period=${currentMonth}`));
    await expect(page.getByText('Current month').first()).toBeVisible();

    // ---- Teams: create ----
    await tabs.getByRole('tab', { name: /^Teams/ }).click();
    await clearToasts(page);
    await page.getByRole('button', { name: 'New team' }).first().click();
    const teamModal = dialog(page, 'New sales team');
    await expect(teamModal).toBeVisible();
    await teamModal.locator('#team-name').fill(teamName);
    await teamModal.locator('#team-description').fill(teamDesc);

    const managerOptions = await teamModal.locator('#team-manager option').evaluateAll((opts) => opts.map((o) => ({ value: (o as HTMLOptionElement).value, label: (o as HTMLOptionElement).textContent ?? '' })));
    const managerOption = managerOptions.find((o) => o.value);
    expect(managerOption, 'a member should be available as team manager').toBeTruthy();
    await teamModal.locator('#team-manager').selectOption(managerOption!.value);

    // The manager is auto-included; add one more member from the picker.
    const memberButtons = teamModal.locator('button[aria-pressed]');
    let addedExtra = false;
    for (let i = 0; i < (await memberButtons.count()); i++) {
      const b = memberButtons.nth(i);
      if ((await b.getAttribute('aria-pressed')) === 'false') {
        await b.click();
        await expect(b).toHaveAttribute('aria-pressed', 'true');
        addedExtra = true;
        break;
      }
    }
    expect(addedExtra, 'an additional member should be selectable').toBeTruthy();
    await expect(teamModal.getByText(/2 members selected/)).toBeVisible();

    const teamCreateWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/teams') && r.request().method() === 'POST');
    await teamModal.getByRole('button', { name: 'Create team' }).click();
    const teamCreateRes = await teamCreateWait;
    expect(teamCreateRes.status()).toBe(201);
    const team = unwrap(await teamCreateRes.json());
    await expect(toast(page, 'Team created.')).toBeVisible();
    await expect(teamModal).toBeHidden();

    expect(team.name).toBe(teamName);
    expect(team.description).toBe(teamDesc);
    expect(team.managerId).toBe(managerOption!.value);
    expect(team.members.map((m: any) => m.userId)).toContain(managerOption!.value);
    expect(team.memberCount).toBe(2);
    await expect(page.getByRole('heading', { name: teamName, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: `Actions for team ${teamName}` })).toBeVisible();

    // ---- Teams: edit ----
    await clearToasts(page);
    await page.getByRole('button', { name: `Actions for team ${teamName}` }).click();
    await page.getByRole('menuitem', { name: 'Edit team' }).click();
    const editTeamModal = dialog(page, /^Edit team/);
    await expect(editTeamModal).toBeVisible();
    await expect(editTeamModal.locator('#team-name')).toHaveValue(teamName);
    await expect(editTeamModal.locator('#team-description')).toHaveValue(teamDesc);
    await editTeamModal.locator('#team-description').fill(`${teamDesc} Updated.`);
    const teamEditWait = page.waitForResponse((r) => r.url().includes(`/api/v1/teams/${team.id}`) && r.request().method() === 'PATCH');
    await editTeamModal.getByRole('button', { name: 'Save changes' }).click();
    expect((await teamEditWait).ok()).toBeTruthy();
    await expect(toast(page, 'Team updated.')).toBeVisible();
    await expect(editTeamModal).toBeHidden();
    await expect(page.getByText(`${teamDesc} Updated.`).first()).toBeVisible();

    // ---- Targets: create an individual target for a unique period ----
    await tabs.getByRole('tab', { name: 'Targets', exact: true }).click();
    await clearToasts(page);
    await page.getByRole('button', { name: 'New target' }).first().click();
    const targetModal = dialog(page, 'New sales target');
    await expect(targetModal).toBeVisible();
    await targetModal.locator('#target-period').fill(memberPeriod);
    const userOptions = await targetModal.locator('#target-user option').evaluateAll((opts) => opts.map((o) => ({ value: (o as HTMLOptionElement).value, label: (o as HTMLOptionElement).textContent ?? '' })));
    const memberChoice = userOptions.find((o) => o.value);
    expect(memberChoice, 'a member should be available for a target').toBeTruthy();
    await targetModal.locator('#target-user').selectOption(memberChoice!.value);
    await targetModal.locator('#target-amount').fill('123456');

    const targetPostWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/targets') && r.request().method() === 'POST');
    await targetModal.getByRole('button', { name: 'Set target' }).click();
    const targetPostRes = await targetPostWait;
    expect(targetPostRes.status()).toBe(201);
    const createdTarget = unwrap(await targetPostRes.json());
    expect(createdTarget.target.amount).toBe(123456);
    expect(createdTarget.target.period).toBe(memberPeriod);
    expect(createdTarget.target.userId).toBe(memberChoice!.value);
    expect(createdTarget.target.teamId).toBeNull();
    await expect(toast(page, /Target created\.|Existing target updated for that period\./)).toBeVisible();
    await expect(targetModal).toBeHidden();

    const listForPeriod = async (period: string): Promise<any[]> => {
      const body = unwrap(await readJson(await api.get(`/api/v1/targets?period=${period}`)));
      return body.targets as any[];
    };
    let periodTargets = await listForPeriod(memberPeriod);
    expect(periodTargets.filter((t) => t.userId === memberChoice!.value)).toHaveLength(1);
    expect(periodTargets.find((t) => t.userId === memberChoice!.value)?.amount).toBe(123456);

    // ---- Targets: setting the same member + period again updates in place ----
    await clearToasts(page);
    await page.getByRole('button', { name: 'New target' }).first().click();
    const targetModal2 = dialog(page, 'New sales target');
    await expect(targetModal2).toBeVisible();
    await targetModal2.locator('#target-period').fill(memberPeriod);
    await targetModal2.locator('#target-user').selectOption(memberChoice!.value);
    await targetModal2.locator('#target-amount').fill('150000');
    const targetUpdateWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/targets') && r.request().method() === 'POST');
    await targetModal2.getByRole('button', { name: 'Set target' }).click();
    const targetUpdateRes = await targetUpdateWait;
    expect(targetUpdateRes.status()).toBe(201);
    const updatedTarget = unwrap(await targetUpdateRes.json());
    expect(updatedTarget.updated).toBe(true);
    expect(updatedTarget.target.id).toBe(createdTarget.target.id);
    expect(updatedTarget.target.amount).toBe(150000);
    await expect(toast(page, 'Existing target updated for that period.')).toBeVisible();
    await expect(targetModal2).toBeHidden();

    periodTargets = await listForPeriod(memberPeriod);
    expect(periodTargets).toHaveLength(1);
    expect(periodTargets[0].amount).toBe(150000);

    // The table shows the single up-to-date target row.
    await expect(page.getByRole('button', { name: `Actions for target ${memberPeriod}` })).toHaveCount(1);

    // ---- Targets: create a team target ----
    await clearToasts(page);
    await page.getByRole('button', { name: 'New target' }).first().click();
    const teamTargetModal = dialog(page, 'New sales target');
    await expect(teamTargetModal).toBeVisible();
    await teamTargetModal.locator('#target-period').fill(teamPeriod);
    await teamTargetModal.locator('#target-scope').selectOption('team');
    await teamTargetModal.locator('#target-team').selectOption(team.id);
    await teamTargetModal.locator('#target-amount').fill('500000');
    const teamTargetWait = page.waitForResponse((r) => r.url().endsWith('/api/v1/targets') && r.request().method() === 'POST');
    await teamTargetModal.getByRole('button', { name: 'Set target' }).click();
    const teamTargetRes = await teamTargetWait;
    expect(teamTargetRes.status()).toBe(201);
    const teamTarget = unwrap(await teamTargetRes.json());
    expect(teamTarget.target.teamId).toBe(team.id);
    expect(teamTarget.target.userId).toBeNull();
    expect(teamTarget.target.amount).toBe(500000);
    await expect(toast(page, /Target created\.|Existing target updated for that period\./)).toBeVisible();
    await expect(teamTargetModal).toBeHidden();
    expect(await listForPeriod(teamPeriod)).toHaveLength(1);
    await expect(page.getByRole('button', { name: `Actions for target ${teamPeriod}` })).toHaveCount(1);

    // ---- Targets: delete both targets ----
    for (const period of [teamPeriod, memberPeriod]) {
      await clearToasts(page);
      await page.getByRole('button', { name: `Actions for target ${period}` }).click();
      await page.getByRole('menuitem', { name: 'Delete target' }).click();
      const delModal = dialog(page, 'Delete this target?');
      await expect(delModal).toBeVisible();
      const delWait = page.waitForResponse((r) => r.url().includes('/api/v1/targets/') && r.request().method() === 'DELETE');
      await delModal.getByRole('button', { name: 'Delete target' }).click();
      expect((await delWait).ok()).toBeTruthy();
      await expect(toast(page, 'Target removed.')).toBeVisible();
      await expect(delModal).toBeHidden();
      await expect(page.getByRole('button', { name: `Actions for target ${period}` })).toHaveCount(0);
      expect(await listForPeriod(period)).toHaveLength(0);
    }

    // ---- Teams: delete (API confirms) ----
    await clearToasts(page);
    await tabs.getByRole('tab', { name: /^Teams/ }).click();
    await expect(page.getByRole('heading', { name: teamName, exact: true })).toBeVisible();
    await page.getByRole('button', { name: `Actions for team ${teamName}` }).click();
    await page.getByRole('menuitem', { name: 'Delete team' }).click();
    const delTeamModal = dialog(page, 'Delete this team?');
    await expect(delTeamModal).toBeVisible();
    const teamDelWait = page.waitForResponse((r) => r.url().includes(`/api/v1/teams/${team.id}`) && r.request().method() === 'DELETE');
    await delTeamModal.getByRole('button', { name: 'Delete team' }).click();
    expect((await teamDelWait).ok()).toBeTruthy();
    await expect(toast(page, /Team deleted\./)).toBeVisible();
    await expect(delTeamModal).toBeHidden();
    await expect(page.getByRole('heading', { name: teamName, exact: true })).toHaveCount(0);

    const teamsAfter = unwrap(await readJson(await api.get('/api/v1/teams'))) as any[];
    expect(teamsAfter.some((t) => t.id === team.id)).toBe(false);

    await context.close();
    await api.dispose();
  });
});
