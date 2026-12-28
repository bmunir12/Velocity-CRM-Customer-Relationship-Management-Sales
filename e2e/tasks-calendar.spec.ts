import { test, expect } from '@playwright/test';
import { ACCOUNTS, apiAs, dialog, expectAppReady, openAs, readJson, unique } from './helpers';

/**
 * Tasks (create, comment, complete/reopen, edit, delete/restore, board + calendar
 * views) and the calendar (schedule with attendees, agenda, edit, delete).
 */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

test.describe('Tasks', () => {
  test('creates a task, comments on it, completes/reopens it, edits it and deletes/restores it', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);
    const title = `${unique('Follow up with Nova')} Task`;
    const editedTitle = `${title} (edited)`;
    const due = new Date();
    due.setDate(due.getDate() + 3);
    const dueValue = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`;

    await page.goto('/tasks');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();

    // Create.
    await page.getByRole('button', { name: 'New task' }).click();
    const form = dialog(page, 'New task');
    await expect(form).toBeVisible();
    await form.locator('#task-title').fill(title);
    await form.locator('#task-priority').selectOption('HIGH');
    await form.locator('#task-due').fill(dueValue);
    await form.locator('#task-description').fill('Confirm budget and timeline with the buying team.');
    const createdRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/tasks') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Create task' }).click();
    const createdBody = await (await createdRes).json();
    const task = createdBody.data ?? createdBody;
    const taskId = task.id as string;
    await expect(page.getByText('Task created.').first()).toBeVisible();
    await expect(form).toBeHidden();

    // Find it via the (debounced) search.
    const search = page.getByPlaceholder(/Search tasks by title or description/);
    await search.fill(title);
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await expect(page.getByText(title, { exact: true })).toBeVisible();

    // Open the detail modal by clicking the task title.
    await page.getByText(title, { exact: true }).click();
    const detail = dialog(page, title);
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('HIGH');
    await expect(detail).toContainText('Confirm budget and timeline with the buying team.');

    // Comment, then delete the comment.
    await detail.locator('#task-comment-input').fill('Called the buyer - follow up Friday.');
    await detail.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(detail).toContainText('Called the buyer - follow up Friday.');
    await detail.getByRole('button', { name: 'Delete comment' }).click();
    await expect(detail).not.toContainText('Called the buyer - follow up Friday.');

    // Complete → Reopen, verified against the API.
    await detail.getByRole('button', { name: 'Mark complete' }).click();
    await expect(page.getByText('Task completed.').first()).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Reopen task' })).toBeVisible();
    const getTask = async () => {
      const res = await api.get(`/api/v1/tasks/${taskId}`);
      const body = await readJson(res);
      return body.data ?? body;
    };
    await expect.poll(async () => (await getTask()).status).toBe('COMPLETED');

    await detail.getByRole('button', { name: 'Reopen task' }).click();
    await expect(page.getByText('Task reopened.').first()).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Mark complete' })).toBeVisible();
    await expect.poll(async () => (await getTask()).status).not.toBe('COMPLETED');

    // Edit from the detail modal: renames the task and raises the priority.
    await detail.getByRole('button', { name: 'Edit task' }).click();
    const edit = dialog(page, 'Edit task');
    await expect(edit).toBeVisible();
    await edit.locator('#task-title').fill(editedTitle);
    await edit.locator('#task-priority').selectOption('URGENT');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Task updated.').first()).toBeVisible();
    await expect(edit).toBeHidden();
    await expect.poll(async () => (await getTask()).title).toBe(editedTitle);
    expect((await getTask()).priority).toBe('URGENT');

    // Search for the renamed task, then delete it through the row actions menu.
    await search.fill(editedTitle);
    await expect(page.getByText(editedTitle, { exact: true })).toBeVisible();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await page.getByRole('button', { name: `Actions for ${editedTitle}` }).click();
    await page.getByRole('menuitem', { name: 'Delete task' }).click();
    const confirm = dialog(page, 'Delete this task?');
    await confirm.getByRole('button', { name: 'Delete task' }).click();
    await expect(page.getByText('Task deleted. You can restore it from the Deleted view.').first()).toBeVisible();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(0);

    // Restore from the Deleted view.
    await page.getByRole('button', { name: 'Deleted', exact: true }).click();
    await expect.poll(async () => page.locator('table.vc-table tbody tr').count()).toBe(1);
    await expect(page.getByText(editedTitle, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: `Actions for ${editedTitle}` }).click();
    await page.getByRole('menuitem', { name: 'Restore task' }).click();
    await expect(page.getByText('Task restored.').first()).toBeVisible();
    await expect.poll(async () => (await getTask()).deletedAt).toBeFalsy();

    // Board and calendar views are reachable and render columns / month grid.
    await page.goto('/tasks?view=board');
    await expectAppReady(page);
    await expect(page.locator('section[aria-label^="Not Started"]')).toBeVisible();
    await expect(page.locator('section[aria-label^="Completed"]')).toBeVisible();
    await expect(page.locator('section[aria-label^="Not Started"]')).toContainText(editedTitle);

    await page.goto('/tasks?view=calendar');
    await expectAppReady(page);
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();

    await context.close();
    await api.dispose();
  });
});

test.describe('Calendar', () => {
  test('schedules an event with attendees, finds it in the agenda, edits and deletes it', async ({ browser }) => {
    const { context, page } = await openAs(browser, ACCOUNTS.owner);
    const api = await apiAs(ACCOUNTS.owner);
    const title = `${unique('Discovery Sync')} - E2E`;
    const editedTitle = `${title} (rescheduled)`;

    const startDate = new Date();
    startDate.setDate(startDate.getDate() + 21);
    startDate.setHours(10, 0, 0, 0);
    const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);

    await page.goto('/calendar');
    await expectAppReady(page);
    await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();

    // View switching and period navigation.
    const views = page.getByRole('tablist', { name: 'Calendar views' });
    await expect(views.getByRole('tab', { name: 'Month' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Next period' }).click();
    await expect(page).toHaveURL(/date=\d{4}-\d{2}-\d{2}/);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await views.getByRole('tab', { name: 'Week' }).click();
    await expect(page).toHaveURL(/view=week/);
    await views.getByRole('tab', { name: 'Day' }).click();
    await expect(page).toHaveURL(/view=day/);
    await views.getByRole('tab', { name: 'Agenda' }).click();
    await expect(page).toHaveURL(/view=agenda/);
    await page.getByRole('button', { name: 'Today', exact: true }).click();

    // Schedule an event (the header button; the agenda empty state may also offer one).
    await page.getByRole('button', { name: 'New event' }).first().click();
    const form = dialog(page, 'Schedule event');
    await expect(form).toBeVisible();
    await form.locator('#event-title').fill(title);
    await form.locator('#event-type').selectOption('MEETING');
    await form.locator('#event-start').fill(toLocalInput(startDate));
    await form.locator('#event-end').fill(toLocalInput(endDate));
    await form.locator('#event-location').fill('Boardroom B / Zoom');
    await form.locator('#event-description').fill('Walk through the rollout plan and success criteria.');

    // Invite a teammate (the team-member list is loaded asynchronously) and an external guest.
    const teammate = form.locator('label', { hasText: 'Marcus Chen' }).locator('input[type="checkbox"]');
    await expect(teammate).toBeVisible();
    await teammate.check();
    await form.locator('#event-ext-name').fill('Jordan Guest');
    await form.locator('#event-ext-email').fill('jordan.guest@example.test');
    await form.getByRole('button', { name: 'Add guest' }).click();
    await expect(form).toContainText('jordan.guest@example.test');

    const createdRes = page.waitForResponse((r) => r.url().endsWith('/api/v1/events') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Schedule event' }).click();
    const createdBody = await (await createdRes).json();
    const event = createdBody.data ?? createdBody;
    const eventId = event.id as string;
    await expect(page.getByText('Event scheduled.').first()).toBeVisible();
    await expect(form).toBeHidden();

    // Agenda (next 60 days) lists the new event; opening it shows details and attendees.
    const agenda = page.getByRole('tablist', { name: 'Calendar views' });
    await agenda.getByRole('tab', { name: 'Agenda' }).click();
    const eventButton = page.getByRole('button', { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first();
    await expect(eventButton).toBeVisible();
    await eventButton.click();
    let detail = dialog(page, new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Boardroom B / Zoom');
    await expect(detail).toContainText('Attendees (2)');
    await expect(detail).toContainText('Jordan Guest');
    await expect(detail).toContainText('jordan.guest@example.test');
    await expect(detail).toContainText('Walk through the rollout plan and success criteria.');

    // Edit the event.
    await detail.getByRole('button', { name: 'Edit event' }).click();
    const edit = dialog(page, 'Edit event');
    await expect(edit).toBeVisible();
    await edit.locator('#event-title').fill(editedTitle);
    await edit.locator('#event-location').fill('Executive Briefing Center');
    await edit.locator('#event-notes').fill('Bring the updated pricing sheet.');
    const patched = page.waitForResponse((r) => r.url().includes(`/api/v1/events/${eventId}`) && r.request().method() === 'PATCH');
    await edit.getByRole('button', { name: 'Save changes' }).click();
    expect((await patched).ok()).toBeTruthy();
    await expect(page.getByText('Event updated.').first()).toBeVisible();
    await expect(edit).toBeHidden();

    // The agenda now shows the renamed event; reopening it shows the new details.
    const editedButton = page.getByRole('button', { name: new RegExp(editedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first();
    await expect(editedButton).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') })).toHaveCount(0);
    await editedButton.click();
    detail = dialog(page, editedTitle);
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Executive Briefing Center');
    await expect(detail).toContainText('Bring the updated pricing sheet.');

    // Delete it from the detail modal.
    await detail.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirm = dialog(page, 'Delete this event?');
    await confirm.getByRole('button', { name: 'Delete event' }).click();
    await expect(page.getByText('Event deleted.').first()).toBeVisible();
    await expect(detail).toBeHidden();
    await expect(editedButton).toHaveCount(0);

    // The API no longer returns it in the range either.
    const from = new Date(startDate.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const to = new Date(endDate.getTime() + 24 * 60 * 60 * 1000).toISOString();
    const res = await api.get(`/api/v1/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    const body = await readJson(res);
    const rows: Array<{ id: string }> = Array.isArray(body) ? body : (body.data ?? []);
    expect(rows.some((e) => e.id === eventId)).toBeFalsy();

    await context.close();
    await api.dispose();
  });
});
