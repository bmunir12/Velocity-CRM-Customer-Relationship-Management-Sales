import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase, type TestOrg, type TestUser } from '../helpers/db';
import { prisma } from '@/lib/prisma';
import { GET as listAutomations, POST as createAutomation } from '@/app/api/v1/automations/route';
import { GET as getAutomation, PATCH as patchAutomation, DELETE as deleteAutomation } from '@/app/api/v1/automations/[id]/route';
import { GET as listExecutions } from '@/app/api/v1/automations/executions/route';
import { POST as retryExecution } from '@/app/api/v1/automations/executions/[id]/retry/route';
import { POST as createLead } from '@/app/api/v1/leads/route';
import { PATCH as patchLead } from '@/app/api/v1/leads/[id]/route';
import { POST as createDeal } from '@/app/api/v1/deals/route';
import { PATCH as moveStage } from '@/app/api/v1/deals/[id]/stage/route';
import { POST as createTask } from '@/app/api/v1/tasks/route';

describe('workflow automation engine', () => {
  let org: TestOrg;
  let owner: TestUser;
  let cookie: string;

  const automate = (body: Record<string, unknown>) => invoke(createAutomation, 'POST', '/api/v1/automations', { cookie, body });

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    owner = await addMember(org.id, 'Organization Owner', org.roleIds, 'owner@acme.test', { firstName: 'Olive', lastName: 'Owner' });
    cookie = await cookieFor(owner.id, org.id);
  });

  it('runs matching automations when a lead is created and logs the execution', async () => {
    const created = await automate({
      name: 'Referral welcome',
      description: 'Create a follow-up task and notify the owner for every referral lead.',
      triggerType: 'lead.created',
      conditions: {
        logic: 'AND',
        rules: [{ field: 'source', operator: 'equals', value: 'Referral' }],
      },
      actions: [
        { type: 'create_task', title: 'Follow up with {{firstName}}', description: 'Reach out within 24 hours.', dueInDays: 2, priority: 'HIGH' },
        { type: 'send_notification', title: 'New referral lead', message: '{{name}} from {{companyName}} needs a call.', recipient: 'record_owner' },
      ],
    });
    expect(created.status).toBe(201);
    const automation = dataOf(created);
    expect(automation.name).toBe('Referral welcome');
    expect(automation.triggerType).toBe('lead.created');
    expect(automation.isActive).toBe(true);
    expect(automation.actions).toHaveLength(2);
    expect(automation.conditions.rules).toEqual([{ field: 'source', operator: 'equals', value: 'Referral' }]);
    expect(await prisma.auditLog.findFirst({ where: { organizationId: org.id, module: 'automation', action: 'create', recordId: automation.id } })).not.toBeNull();

    // A matching lead triggers both actions synchronously.
    const leadRes = await invoke(createLead, 'POST', '/api/v1/leads', {
      cookie,
      body: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', companyName: 'Analytical Engines', source: 'Referral' },
    });
    expect(leadRes.status).toBe(201);
    const lead = dataOf(leadRes);

    const executions = await prisma.automationExecution.findMany({ where: { automationId: automation.id } });
    expect(executions).toHaveLength(1);
    const execution = executions[0];
    expect(execution.status).toBe('SUCCESS');
    expect(execution.triggerType).toBe('lead.created');
    expect(execution.triggerRecordType).toBe('lead');
    expect(execution.triggerRecordId).toBe(lead.id);
    expect(execution.error).toBeNull();
    expect(execution.attempt).toBe(1);
    const log = JSON.parse(execution.log!);
    expect(log).toEqual([
      { action: 'create_task', status: 'success', detail: 'Task created: Follow up with Ada' },
      { action: 'send_notification', status: 'success', detail: 'Notification sent to 1 user(s).' },
    ]);
    const payload = JSON.parse(execution.payload!);
    expect(payload).toMatchObject({ recordId: lead.id, trigger: 'lead.created', actorId: owner.id, label: 'Ada Lovelace' });

    const task = await prisma.task.findFirst({ where: { organizationId: org.id, leadId: lead.id } });
    expect(task).not.toBeNull();
    expect(task!.title).toBe('Follow up with Ada');
    expect(task!.priority).toBe('HIGH');
    expect(task!.status).toBe('NOT_STARTED');
    expect(task!.assignedToId).toBe(owner.id);
    expect(task!.description).toBe('Reach out within 24 hours.');
    const dueDiffDays = (task!.dueDate!.getTime() - Date.now()) / 86_400_000;
    expect(dueDiffDays).toBeGreaterThan(1.5);
    expect(dueDiffDays).toBeLessThan(2.5);

    const notification = await prisma.notification.findFirst({ where: { organizationId: org.id, userId: owner.id, type: 'system', title: 'New referral lead' } });
    expect(notification).not.toBeNull();
    expect(notification!.body).toBe('Ada Lovelace from Analytical Engines needs a call.');
    expect(notification!.link).toBe(`/leads/${lead.id}`);

    const updatedAutomation = await prisma.automation.findUniqueOrThrow({ where: { id: automation.id } });
    expect(updatedAutomation.runCount).toBe(1);
    expect(updatedAutomation.lastRunAt).not.toBeNull();

    // Execution APIs expose the parsed log/payload and per-status counts.
    const detail = await invoke(getAutomation, 'GET', `/api/v1/automations/${automation.id}`, { cookie, params: { id: automation.id } });
    expect(detail.status).toBe(200);
    const detailData = dataOf(detail);
    expect(detailData.executions).toHaveLength(1);
    expect(detailData.automation.executionCount).toBe(1);

    const list = await invoke(listExecutions, 'GET', '/api/v1/automations/executions', { cookie });
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].log).toHaveLength(2);
    expect(list.body.data[0].payload.recordId).toBe(lead.id);
    expect(list.body.meta.statusCounts.SUCCESS).toBe(1);
    expect(list.body.meta.total).toBe(1);

    const automationsList = await invoke(listAutomations, 'GET', '/api/v1/automations', { cookie });
    expect(automationsList.status).toBe(200);
    expect(dataOf(automationsList)).toHaveLength(1);
  });

  it('skips automations whose conditions do not match and those that are inactive', async () => {
    const automation = dataOf(await automate({
      name: 'Enterprise only',
      triggerType: 'lead.created',
      conditions: {
        logic: 'AND',
        rules: [
          { field: 'source', operator: 'equals', value: 'Referral' },
          { field: 'estimatedBudget', operator: 'greater_than', value: '50000' },
        ],
      },
      actions: [{ type: 'create_task', title: 'Enterprise follow-up' }],
    }));

    // Wrong source.
    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'Cold', lastName: 'Lead', source: 'Cold Call', estimatedBudget: 90000 } });
    // Right source, budget too low.
    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'Small', lastName: 'Lead', source: 'Referral', estimatedBudget: 10000 } });
    // Right source, no budget at all.
    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'NoBudget', lastName: 'Lead', source: 'Referral' } });
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(0);
    expect(await prisma.task.count({ where: { organizationId: org.id } })).toBe(0);

    // Matching lead runs it.
    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'Big', lastName: 'Lead', source: 'Referral', estimatedBudget: 90000 } });
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(1);

    // Deactivating stops future runs.
    const off = await invoke(patchAutomation, 'PATCH', `/api/v1/automations/${automation.id}`, {
      cookie,
      params: { id: automation.id },
      body: { isActive: false },
    });
    expect(off.status).toBe(200);
    expect(dataOf(off).isActive).toBe(false);
    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'After', lastName: 'Off', source: 'Referral', estimatedBudget: 120000 } });
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(1);
    expect(await prisma.task.count({ where: { organizationId: org.id } })).toBe(1);

    const audit = await prisma.auditLog.findFirst({ where: { organizationId: org.id, module: 'automation', recordId: automation.id, action: 'deactivate' } });
    expect(audit).not.toBeNull();
  });

  it('records failed actions as PARTIAL, notifies the owner, never fakes email delivery, and supports retry', async () => {
    const automation = dataOf(await automate({
      name: 'Mixed results',
      triggerType: 'lead.created',
      actions: [
        { type: 'create_task', title: 'Always succeeds' },
        { type: 'send_email', to: 'not-an-email', subject: 'Hello {{firstName}}', body: 'Welcome!' },
      ],
    }));

    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' } });

    const executions = await prisma.automationExecution.findMany({ where: { automationId: automation.id } });
    expect(executions).toHaveLength(1);
    const execution = executions[0];
    expect(execution.status).toBe('PARTIAL');
    expect(execution.error).toMatch(/Send Email/i);
    expect(execution.error).toContain('no valid recipient');
    const log = JSON.parse(execution.log!);
    expect(log.map((l: any) => [l.action, l.status])).toEqual([
      ['create_task', 'success'],
      ['send_email', 'failed'],
    ]);
    // SMTP is not configured in tests, so nothing may be recorded as sent.
    expect(await prisma.email.count({ where: { organizationId: org.id, status: 'SENT' } })).toBe(0);

    const failureNotice = await prisma.notification.findFirst({ where: { organizationId: org.id, userId: owner.id, type: 'automation_failed' } });
    expect(failureNotice).not.toBeNull();
    expect(failureNotice!.link).toBe(`/automation?execution=${execution.id}`);

    // Retrying creates a follow-up execution with an incremented attempt counter.
    const retry = await invoke(retryExecution, 'POST', `/api/v1/automations/executions/${execution.id}/retry`, {
      cookie,
      params: { id: execution.id },
    });
    expect(retry.status).toBe(200);
    const retried = dataOf(retry);
    expect(retried.id).not.toBe(execution.id);
    expect(retried.status).toBe('PARTIAL');
    const retriedRow = await prisma.automationExecution.findUniqueOrThrow({ where: { id: retried.id } });
    expect(retriedRow.attempt).toBe(2);
    expect(retriedRow.automationId).toBe(automation.id);
    expect(retriedRow.triggerRecordId).toBe(execution.triggerRecordId);
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(2);

    // A fully successful execution cannot be retried.
    const okAutomation = dataOf(await automate({
      name: 'Task only',
      triggerType: 'lead.created',
      actions: [{ type: 'create_task', title: 'Quick task' }],
    }));
    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'Grace', lastName: 'Hopper' } });
    const okExecution = await prisma.automationExecution.findFirstOrThrow({ where: { automationId: okAutomation.id } });
    expect(okExecution.status).toBe('SUCCESS');
    const retryOk = await invoke(retryExecution, 'POST', `/api/v1/automations/executions/${okExecution.id}/retry`, {
      cookie,
      params: { id: okExecution.id },
    });
    expect(retryOk.status).toBe(409);
  });

  it('fails send_email honestly when SMTP is not configured instead of faking delivery', async () => {
    const automation = dataOf(await automate({
      name: 'Welcome email',
      triggerType: 'lead.created',
      actions: [{ type: 'send_email', to: '{{email}}', subject: 'Welcome {{firstName}}', body: 'Hi {{firstName}}, thanks for reaching out.' }],
    }));
    await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' } });

    const execution = await prisma.automationExecution.findFirstOrThrow({ where: { automationId: automation.id } });
    expect(execution.status).toBe('FAILED');
    const log = JSON.parse(execution.log!);
    expect(log[0].action).toBe('send_email');
    expect(log[0].status).toBe('failed');
    expect(log[0].detail).toMatch(/SMTP|mail|configured/i);
    const sent = await prisma.email.count({ where: { organizationId: org.id, status: 'SENT' } });
    expect(sent).toBe(0);
  });

  it('fires deal.won automations when a deal is moved to the Won stage', async () => {
    const automation = dataOf(await automate({
      name: 'Celebrate wins',
      triggerType: 'deal.won',
      conditions: { logic: 'OR', rules: [{ field: 'value', operator: 'greater_than', value: '10000' }] },
      actions: [
        { type: 'create_task', title: 'Hand off {{name}} to onboarding', dueInDays: 1 },
        { type: 'send_notification', title: 'Deal won!', message: '{{name}} closed at {{value}}.', recipient: 'record_owner' },
      ],
    }));

    const deal = dataOf(await invoke(createDeal, 'POST', '/api/v1/deals', { cookie, body: { name: 'Analytical Engines Platform', value: 48000 } }));
    // Creating the deal must not fire the deal.won automation.
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(0);

    const won = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie,
      params: { id: deal.id },
      body: { stageId: org.stages[6].id },
    });
    expect(won.status).toBe(200);

    const executions = await prisma.automationExecution.findMany({ where: { automationId: automation.id } });
    expect(executions).toHaveLength(1);
    expect(executions[0].status).toBe('SUCCESS');
    expect(executions[0].triggerRecordId).toBe(deal.id);
    expect(executions[0].triggerRecordType).toBe('deal');

    const task = await prisma.task.findFirst({ where: { organizationId: org.id, dealId: deal.id } });
    expect(task).not.toBeNull();
    expect(task!.title).toBe('Hand off Analytical Engines Platform to onboarding');

    const notice = await prisma.notification.findFirst({ where: { organizationId: org.id, userId: owner.id, title: 'Deal won!' } });
    expect(notice).not.toBeNull();
    expect(notice!.body).toBe('Analytical Engines Platform closed at 48000.');

    // A small deal that does not match the OR condition is ignored.
    const smallDeal = dataOf(await invoke(createDeal, 'POST', '/api/v1/deals', { cookie, body: { name: 'Starter plan', value: 500 } }));
    await invoke(moveStage, 'PATCH', `/api/v1/deals/${smallDeal.id}/stage`, { cookie, params: { id: smallDeal.id }, body: { stageId: org.stages[6].id } });
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(1);
  });

  it('prevents automation loops when an automation creates a record of its own trigger type', async () => {
    const automation = dataOf(await automate({
      name: 'Task spawner',
      triggerType: 'task.created',
      actions: [{ type: 'create_task', title: 'Auto follow-up for {{title}}' }],
    }));

    const res = await invoke(createTask, 'POST', '/api/v1/tasks', { cookie, body: { title: 'Original task' } });
    expect(res.status).toBe(201);
    const original = dataOf(res);

    const executions = await prisma.automationExecution.findMany({ where: { automationId: automation.id } });
    expect(executions).toHaveLength(1);
    expect(executions[0].status).toBe('SUCCESS');
    expect(executions[0].triggerRecordId).toBe(original.id);

    const tasks = await prisma.task.findMany({ where: { organizationId: org.id }, orderBy: { createdAt: 'asc' } });
    expect(tasks).toHaveLength(2);
    expect(tasks.map((t) => t.title).sort()).toEqual(['Auto follow-up for Original task', 'Original task']);
    const spawned = tasks.find((t) => t.id !== original.id)!;
    expect(spawned.createdById).toBe(owner.id);
  });

  it('supports lead.updated triggers, automation updates and deletion', async () => {
    const automation = dataOf(await automate({
      name: 'Tag when qualified',
      triggerType: 'lead.status_changed',
      conditions: { logic: 'AND', rules: [{ field: 'status', operator: 'equals', value: 'Qualified' }] },
      actions: [{ type: 'add_tag', tag: 'Qualified' }],
    }));

    const lead = dataOf(await invoke(createLead, 'POST', '/api/v1/leads', { cookie, body: { firstName: 'Ada', lastName: 'Lovelace' } }));
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(0);

    // Updating to Working does not match the condition.
    await invoke(patchLead, 'PATCH', `/api/v1/leads/${lead.id}`, { cookie, params: { id: lead.id }, body: { status: 'Working' } });
    expect(await prisma.automationExecution.count({ where: { automationId: automation.id } })).toBe(0);

    // Updating to Qualified matches and tags the lead.
    await invoke(patchLead, 'PATCH', `/api/v1/leads/${lead.id}`, { cookie, params: { id: lead.id }, body: { status: 'Qualified' } });
    const executions = await prisma.automationExecution.findMany({ where: { automationId: automation.id } });
    expect(executions).toHaveLength(1);
    expect(executions[0].status).toBe('SUCCESS');
    const tagged = await prisma.recordTag.findFirst({ where: { recordType: 'lead', recordId: lead.id }, include: { tag: true } });
    expect(tagged?.tag.name).toBe('Qualified');

    const renamed = await invoke(patchAutomation, 'PATCH', `/api/v1/automations/${automation.id}`, {
      cookie,
      params: { id: automation.id },
      body: { name: 'Tag when qualified (v2)', description: 'Updated' },
    });
    expect(renamed.status).toBe(200);
    expect(dataOf(renamed).name).toBe('Tag when qualified (v2)');
    expect(dataOf(renamed).description).toBe('Updated');

    const invalid = await automate({ name: 'Broken', triggerType: 'not.a.trigger', actions: [{ type: 'create_task', title: 'x' }] });
    expect(invalid.status).toBe(422);

    const deleted = await invoke(deleteAutomation, 'DELETE', `/api/v1/automations/${automation.id}`, { cookie, params: { id: automation.id } });
    expect(deleted.status).toBe(200);
    expect(await prisma.automation.findUnique({ where: { id: automation.id } })).toBeNull();
  });
});
