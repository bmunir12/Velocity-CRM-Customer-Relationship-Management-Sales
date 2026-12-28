import 'server-only';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ACTIVITY_TYPES, PRIORITIES, type AutomationTrigger } from '@/lib/constants';
import type { automationActionSchema, automationConditionsSchema } from '@/lib/validation';
import { addDays, parseJson } from '@/lib/utils';
import { notifyRoles, notifyUsers } from '@/lib/notifications';
import { sendTrackedEmail } from '@/lib/email-service';
import { changeDealStageCore } from '@/lib/deal-stage';
import { recomputeLeadScore } from '@/lib/scoring';
import { emitDomainEvent, type DomainEvent } from '@/lib/events';
import { escapeHtml } from '@/lib/mailer';

export type AutomationConditions = z.infer<typeof automationConditionsSchema>;
export type AutomationAction = z.infer<typeof automationActionSchema>;

const MAX_DEPTH = 3;
const TIME_BASED_TRIGGERS: string[] = ['task.overdue', 'deal.close_date_approaching'];

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

export function matchConditionRule(rule: { field: string; operator: string; value: string }, record: Record<string, unknown>): boolean {
  const actual = record[rule.field];
  const actualStr = actual === null || actual === undefined ? '' : actual instanceof Date ? actual.toISOString() : String(actual);
  const expected = (rule.value ?? '').trim();
  const isEmpty = actualStr.trim() === '';

  switch (rule.operator) {
    case 'equals':
      return !isEmpty && actualStr.trim().toLowerCase() === expected.toLowerCase();
    case 'not_equals':
      return actualStr.trim().toLowerCase() !== expected.toLowerCase();
    case 'contains':
      return !isEmpty && actualStr.toLowerCase().includes(expected.toLowerCase());
    case 'is_empty':
      return isEmpty;
    case 'not_empty':
      return !isEmpty;
    case 'greater_than': {
      if (isEmpty) return false;
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    case 'less_than': {
      if (isEmpty) return false;
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    case 'date_before': {
      const a = actual ? new Date(actual as string | Date).getTime() : NaN;
      const b = new Date(expected).getTime();
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    case 'date_after': {
      const a = actual ? new Date(actual as string | Date).getTime() : NaN;
      const b = new Date(expected).getTime();
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    default:
      return false;
  }
}

export function matchConditions(conditions: AutomationConditions | null | undefined, record: Record<string, unknown>): boolean {
  if (!conditions || !conditions.rules || conditions.rules.length === 0) return true;
  const results = conditions.rules.map((r) => matchConditionRule(r, record));
  return conditions.logic === 'OR' ? results.some(Boolean) : results.every(Boolean);
}

export function mergeTemplate(template: string, vars: Record<string, string>): string {
  return (template || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => vars[key] ?? '');
}

export function plainTextToHtml(text: string): string {
  return `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#172033;">${escapeHtml(text).replace(/\r?\n/g, '<br />')}</div>`;
}

function buildVars(entityType: string, record: any, orgName: string, actorName: string): Record<string, string> {
  const owner = record.owner ?? record.assignedTo ?? null;
  const contact = record.contact ?? null;
  const personName =
    [record.firstName, record.lastName].filter(Boolean).join(' ') || [contact?.firstName, contact?.lastName].filter(Boolean).join(' ');
  return {
    firstName: record.firstName || contact?.firstName || '',
    lastName: record.lastName || contact?.lastName || '',
    name: record.name || record.title || personName || '',
    company: record.companyName || record.company?.name || '',
    companyName: record.companyName || record.company?.name || '',
    dealName: record.name && entityType === 'deal' ? record.name : '',
    title: record.title || '',
    ownerName: owner ? `${owner.firstName} ${owner.lastName}`.trim() : '',
    actorName,
    orgName,
    status: record.status || '',
    stage: record.stage?.name || '',
    value: record.value !== undefined ? String(record.value) : '',
    email: record.email || record.contact?.email || '',
  };
}

// ---------------------------------------------------------------------------
// Record loading
// ---------------------------------------------------------------------------

async function loadRecord(entityType: string, recordId: string, organizationId: string) {
  switch (entityType) {
    case 'lead':
      return prisma.lead.findFirst({
        where: { id: recordId, organizationId },
        include: { owner: true, team: true, convertedContact: true, convertedCompany: true, convertedDeal: true },
      });
    case 'contact':
      return prisma.contact.findFirst({ where: { id: recordId, organizationId }, include: { owner: true, company: true } });
    case 'deal':
      return prisma.deal.findFirst({
        where: { id: recordId, organizationId },
        include: { owner: true, stage: true, pipeline: true, contact: true, company: true },
      });
    case 'task':
      return prisma.task.findFirst({ where: { id: recordId, organizationId }, include: { assignedTo: true, lead: true, contact: true, company: true, deal: true } });
    case 'activity':
      return prisma.activity.findFirst({ where: { id: recordId, organizationId }, include: { assignedTo: true, lead: true, contact: true, company: true, deal: true } });
    default:
      return null;
  }
}

function recordToContext(record: any): Record<string, unknown> {
  const ctx: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (v instanceof Date || v === null || typeof v !== 'object') ctx[k] = v;
  }
  return ctx;
}

function recordLabel(entityType: string, record: any): string {
  if (entityType === 'deal') return record.name;
  if (entityType === 'task' || entityType === 'activity') return record.title;
  return [record.firstName, record.lastName].filter(Boolean).join(' ') || record.name || record.id;
}

// ---------------------------------------------------------------------------
// Action execution
// ---------------------------------------------------------------------------

interface ActionContext {
  automation: { id: string; name: string; organizationId: string; createdById: string | null };
  organizationId: string;
  entityType: string;
  record: any;
  actorId: string | null;
  depth: number;
  chain: string[];
  orgName: string;
  actorName: string;
}

interface ActionResult {
  status: 'success' | 'failed' | 'skipped';
  detail: string;
}

async function assertOrgUser(organizationId: string, userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const membership = await prisma.organizationMember.findFirst({ where: { organizationId, userId, status: 'ACTIVE' }, select: { id: true } });
  return membership ? userId : null;
}

function linkFields(entityType: string, record: any) {
  const out: { leadId?: string; contactId?: string; companyId?: string; dealId?: string } = {};
  if (entityType === 'lead') out.leadId = record.id;
  if (entityType === 'contact') out.contactId = record.id;
  if (entityType === 'deal') out.dealId = record.id;
  if (entityType === 'task' || entityType === 'activity') {
    if (record.leadId) out.leadId = record.leadId;
    if (record.contactId) out.contactId = record.contactId;
    if (record.companyId) out.companyId = record.companyId;
    if (record.dealId) out.dealId = record.dealId;
  }
  return out;
}

function recordTypeForEntity(entityType: string): string | null {
  return ['lead', 'contact', 'company', 'deal'].includes(entityType) ? entityType : null;
}

async function runAction(action: AutomationAction, ctx: ActionContext): Promise<ActionResult> {
  const { organizationId, entityType, record } = ctx;
  const vars = buildVars(entityType, record, ctx.orgName, ctx.actorName);
  const emit = async (trigger: AutomationTrigger, extra: Partial<DomainEvent> = {}) => {
    await emitDomainEvent({
      organizationId,
      trigger,
      entityType: entityType as DomainEvent['entityType'],
      recordId: record.id,
      actorId: ctx.actorId,
      depth: ctx.depth + 1,
      chain: [...ctx.chain, ctx.automation.id],
      ...extra,
    });
  };

  switch (action.type) {
    case 'assign_lead': {
      if (entityType !== 'lead') return { status: 'skipped', detail: 'Record is not a lead.' };
      const uid = await assertOrgUser(organizationId, action.userId);
      if (!uid) return { status: 'failed', detail: 'Assign Lead: select an active organization member.' };
      await prisma.lead.update({ where: { id: record.id }, data: { ownerId: uid } });
      ctx.record = await loadRecord('lead', record.id, organizationId);
      await notifyUsers(organizationId, [uid], {
        type: 'lead_assigned',
        title: `Lead assigned to you: ${recordLabel('lead', ctx.record)}`,
        body: `Assigned automatically by automation "${ctx.automation.name}".`,
        link: `/leads/${record.id}`,
      });
      await emit('lead.assigned');
      return { status: 'success', detail: 'Lead assigned.' };
    }

    case 'assign_deal': {
      if (entityType !== 'deal') return { status: 'skipped', detail: 'Record is not a deal.' };
      const uid = await assertOrgUser(organizationId, action.userId);
      if (!uid) return { status: 'failed', detail: 'Assign Deal: select an active organization member.' };
      await prisma.deal.update({ where: { id: record.id }, data: { ownerId: uid } });
      await notifyUsers(organizationId, [uid], {
        type: 'deal_assigned',
        title: `Deal assigned to you: ${record.name}`,
        body: `Assigned automatically by automation "${ctx.automation.name}".`,
        link: `/deals/${record.id}`,
      });
      return { status: 'success', detail: 'Deal assigned.' };
    }

    case 'change_status': {
      if (entityType !== 'lead') return { status: 'skipped', detail: 'Record is not a lead.' };
      const status = (action.status || '').trim();
      if (!status) return { status: 'failed', detail: 'Change Status: status is required.' };
      if (record.status === status) return { status: 'skipped', detail: `Status is already "${status}".` };
      await prisma.lead.update({ where: { id: record.id }, data: { status } });
      await recomputeLeadScore(organizationId, record.id);
      ctx.record = await loadRecord('lead', record.id, organizationId);
      await emit('lead.status_changed', { meta: { from: record.status, to: status } });
      await emit('lead.updated');
      return { status: 'success', detail: `Lead status changed to ${status}.` };
    }

    case 'change_stage': {
      if (entityType !== 'deal') return { status: 'skipped', detail: 'Record is not a deal.' };
      if (!action.stageId) return { status: 'failed', detail: 'Change Stage: stage is required.' };
      try {
        const res = await changeDealStageCore({
          organizationId,
          dealId: record.id,
          stageId: action.stageId,
          actorId: null,
          note: `Automation: ${ctx.automation.name}`,
        });
        ctx.record = await loadRecord('deal', record.id, organizationId);
        if (res.changed) {
          await emit('deal.stage_changed', { meta: { fromStageId: res.previousStage.id, toStageId: res.newStage.id } });
          if (res.newStage.isWon) await emit('deal.won');
          if (res.newStage.isLost) await emit('deal.lost');
          await emit('deal.updated');
        }
        return { status: 'success', detail: `Deal moved to ${res.newStage.name}.` };
      } catch (err) {
        return { status: 'failed', detail: err instanceof Error ? err.message : 'Could not change stage.' };
      }
    }

    case 'create_task': {
      const title = mergeTemplate(action.title || 'Follow-up task', vars).trim() || 'Follow-up task';
      const assignee = (await assertOrgUser(organizationId, action.userId)) || record.ownerId || record.assignedToId || ctx.actorId || null;
      const priority = PRIORITIES.includes((action.priority || '') as (typeof PRIORITIES)[number]) ? (action.priority as string) : 'MEDIUM';
      const task = await prisma.task.create({
        data: {
          organizationId,
          title,
          description: mergeTemplate(action.description || '', vars) || `Created by automation "${ctx.automation.name}".`,
          status: 'NOT_STARTED',
          priority,
          dueDate: addDays(new Date(), action.dueInDays ?? 2),
          assignedToId: assignee,
          createdById: ctx.actorId || ctx.automation.createdById,
          ...linkFields(entityType, record),
        },
      });
      if (assignee) {
        await notifyUsers(organizationId, [assignee], {
          type: 'task_assigned',
          title: `New task: ${task.title}`,
          body: `Created by automation "${ctx.automation.name}".`,
          link: `/tasks?task=${task.id}`,
        });
      }
      await emitDomainEvent({
        organizationId,
        trigger: 'task.created',
        entityType: 'task',
        recordId: task.id,
        actorId: ctx.actorId,
        depth: ctx.depth + 1,
        chain: [...ctx.chain, ctx.automation.id],
      });
      return { status: 'success', detail: `Task created: ${title}` };
    }

    case 'create_activity': {
      const type = ACTIVITY_TYPES.includes((action.activityType || '') as (typeof ACTIVITY_TYPES)[number]) ? (action.activityType as string) : 'FOLLOW_UP';
      const title = mergeTemplate(action.title || 'Automated activity', vars).trim() || 'Automated activity';
      const assignee = (await assertOrgUser(organizationId, action.userId)) || record.ownerId || record.assignedToId || ctx.actorId || null;
      await prisma.activity.create({
        data: {
          organizationId,
          type,
          title,
          description: mergeTemplate(action.description || '', vars) || `Created by automation "${ctx.automation.name}".`,
          status: 'PENDING',
          priority: 'MEDIUM',
          dueAt: addDays(new Date(), action.dueInDays ?? 1),
          assignedToId: assignee,
          createdById: ctx.actorId || ctx.automation.createdById,
          ...linkFields(entityType, record),
        },
      });
      return { status: 'success', detail: `Activity created: ${title}` };
    }

    case 'create_followup': {
      const title = mergeTemplate(action.title || 'Follow up with {{name}}', vars).trim() || 'Follow-up';
      const assignee = (await assertOrgUser(organizationId, action.userId)) || record.ownerId || record.assignedToId || ctx.actorId || null;
      await prisma.activity.create({
        data: {
          organizationId,
          type: 'FOLLOW_UP',
          title,
          description: mergeTemplate(action.description || '', vars) || `Created by automation "${ctx.automation.name}".`,
          status: 'PENDING',
          priority: 'HIGH',
          dueAt: addDays(new Date(), action.dueInDays ?? 1),
          assignedToId: assignee,
          createdById: ctx.actorId || ctx.automation.createdById,
          ...linkFields(entityType, record),
        },
      });
      return { status: 'success', detail: `Follow-up created: ${title}` };
    }

    case 'send_email': {
      let template: { subject: string; body: string } | null = null;
      if (action.templateId) {
        template = await prisma.emailTemplate.findFirst({ where: { id: action.templateId, organizationId }, select: { subject: true, body: true } });
        if (!template) return { status: 'failed', detail: 'Email template not found.' };
      }
      const subject = mergeTemplate(action.subject || template?.subject || 'Hello {{firstName}}', vars).trim();
      const bodyText = mergeTemplate(action.body || template?.body || '', vars);
      const to = (action.to ? mergeTemplate(action.to, vars) : vars.email || '').trim();
      if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { status: 'failed', detail: 'Send Email: no valid recipient address is available on the record.' };
      const senderId = (await assertOrgUser(organizationId, ctx.actorId)) || ctx.automation.createdById || (await assertOrgUser(organizationId, record.ownerId));
      if (!senderId) return { status: 'failed', detail: 'Send Email: no sender user available.' };
      const email = await sendTrackedEmail({
        organizationId,
        userId: senderId,
        to,
        subject,
        bodyHtml: plainTextToHtml(bodyText),
        bodyText,
        leadId: entityType === 'lead' ? record.id : record.leadId || record.lead?.id || null,
        contactId: entityType === 'contact' ? record.id : record.contactId || record.contact?.id || null,
        dealId: entityType === 'deal' ? record.id : record.dealId || record.deal?.id || null,
      });
      if (email.status === 'SENT') return { status: 'success', detail: `Email sent to ${to}.` };
      return { status: 'failed', detail: email.error || 'Email delivery failed.' };
    }

    case 'send_notification': {
      const title = mergeTemplate(action.title || 'Notification from {{orgName}}', vars).trim();
      const body = mergeTemplate(action.message || action.body || '', vars).trim();
      const recipient = action.recipient || 'record_owner';
      let ids: string[] = [];
      if (action.userId) {
        const uid = await assertOrgUser(organizationId, action.userId);
        if (uid) ids = [uid];
      } else if (recipient === 'actor') {
        ids = ctx.actorId ? [ctx.actorId] : [];
      } else if (recipient === 'admins') {
        const admins = await prisma.organizationMember.findMany({
          where: { organizationId, status: 'ACTIVE', role: { name: { in: ['Administrator', 'Organization Owner', 'Super Administrator'] } } },
          select: { userId: true },
        });
        ids = admins.map((a) => a.userId);
      } else {
        const owner = record.ownerId || record.assignedToId || null;
        if (owner) ids = [owner];
      }
      if (ids.length === 0) return { status: 'failed', detail: 'Send Notification: no recipient resolved.' };
      const link = entityType === 'deal' ? `/deals/${record.id}` : entityType === 'lead' ? `/leads/${record.id}` : entityType === 'contact' ? `/contacts/${record.id}` : entityType === 'task' ? `/tasks?task=${record.id}` : undefined;
      await notifyUsers(organizationId, ids, { type: 'system', title, body: body || null, link: link || null });
      return { status: 'success', detail: `Notification sent to ${ids.length} user(s).` };
    }

    case 'notify_manager': {
      const title = mergeTemplate(action.title || 'Automation alert: {{name}}', vars).trim();
      const body = mergeTemplate(action.message || action.body || `Automation "${ctx.automation.name}" was triggered.`, vars).trim();
      const ids = await notifyRoles(organizationId, ['Sales Manager', 'Administrator', 'Organization Owner', 'Super Administrator'], {
        type: 'system',
        title,
        body,
        link: entityType === 'deal' ? `/deals/${record.id}` : entityType === 'lead' ? `/leads/${record.id}` : null,
      });
      return { status: 'success', detail: `Manager notification sent to ${ids.length} user(s).` };
    }

    case 'add_tag': {
      const name = mergeTemplate(action.tag || '', vars).trim();
      const recordType = recordTypeForEntity(entityType);
      if (!name) return { status: 'failed', detail: 'Add Tag: tag name is required.' };
      if (!recordType) return { status: 'skipped', detail: 'Record type does not support tags.' };
      const tag = await prisma.tag.upsert({
        where: { organizationId_name: { organizationId, name } },
        update: {},
        create: { organizationId, name, color: '#7657F6' },
      });
      const existing = await prisma.recordTag.findUnique({
        where: { tagId_recordType_recordId: { tagId: tag.id, recordType, recordId: record.id } },
      });
      if (!existing) await prisma.recordTag.create({ data: { tagId: tag.id, recordType, recordId: record.id } });
      return { status: 'success', detail: `Tag "${name}" added.` };
    }

    case 'update_field': {
      const field = (action.field || '').trim();
      const rawValue = mergeTemplate(action.value || '', vars).trim();
      const allowed: Record<string, string[]> = {
        lead: ['status', 'source', 'industry', 'jobTitle', 'companyName', 'country', 'city', 'estimatedBudget', 'expectedPurchaseDate'],
        deal: ['priority', 'source', 'type', 'value', 'expectedCloseDate'],
        contact: ['jobTitle', 'department', 'city', 'country'],
        task: ['priority', 'status'],
        activity: ['priority'],
      };
      if (!allowed[entityType]?.includes(field)) return { status: 'failed', detail: `Update Field: "${field}" cannot be updated on ${entityType}.` };
      const numericFields = ['estimatedBudget', 'value'];
      const dateFields = ['expectedPurchaseDate', 'expectedCloseDate'];
      const data: Record<string, unknown> = {};
      if (numericFields.includes(field)) {
        const n = Number(rawValue);
        if (!Number.isFinite(n)) return { status: 'failed', detail: `Update Field: "${rawValue}" is not a valid number.` };
        data[field] = n;
      } else if (dateFields.includes(field)) {
        const d = rawValue ? new Date(rawValue) : null;
        if (rawValue && Number.isNaN(d?.getTime())) return { status: 'failed', detail: `Update Field: "${rawValue}" is not a valid date.` };
        data[field] = d;
      } else {
        if (!rawValue) return { status: 'failed', detail: 'Update Field: value is required.' };
        if (field === 'priority' && !PRIORITIES.includes(rawValue.toUpperCase() as (typeof PRIORITIES)[number])) {
          return { status: 'failed', detail: `Update Field: invalid priority "${rawValue}".` };
        }
        data[field] = field === 'priority' ? rawValue.toUpperCase() : rawValue;
      }
      const model = entityType as 'lead' | 'deal' | 'contact' | 'task' | 'activity';
      const delegate = (prisma as unknown as Record<string, { update: (args: any) => Promise<any> }>)[model];
      await delegate.update({ where: { id: record.id }, data });
      ctx.record = await loadRecord(entityType, record.id, organizationId);
      if (entityType === 'lead') {
        await recomputeLeadScore(organizationId, record.id);
        if (field === 'status') await emit('lead.status_changed');
        await emit('lead.updated');
      } else if (entityType === 'deal') {
        await emit('deal.updated');
      }
      return { status: 'success', detail: `Updated ${field} to "${rawValue}".` };
    }

    default:
      return { status: 'failed', detail: `Unknown action type: ${(action as { type?: string }).type}` };
  }
}

// ---------------------------------------------------------------------------
// Event processing
// ---------------------------------------------------------------------------

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function runAutomationsForEvent(event: DomainEvent): Promise<void> {
  const depth = event.depth ?? 0;
  if (depth > MAX_DEPTH) return;
  const chain = event.chain ?? [];

  const automations = await prisma.automation.findMany({
    where: { organizationId: event.organizationId, triggerType: event.trigger, isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  if (automations.length === 0) return;

  const record = await loadRecord(event.entityType, event.recordId, event.organizationId);
  if (!record) return;

  const [org, actor] = await Promise.all([
    prisma.organization.findUnique({ where: { id: event.organizationId }, select: { name: true } }),
    event.actorId ? prisma.user.findUnique({ where: { id: event.actorId }, select: { firstName: true, lastName: true } }) : Promise.resolve(null),
  ]);
  const orgName = org?.name ?? 'Our team';
  const actorName = actor ? `${actor.firstName} ${actor.lastName}`.trim() : 'System';

  for (const automation of automations) {
    if (chain.includes(automation.id)) continue; // loop prevention

    const conditions = parseJson<AutomationConditions | null>(automation.conditions, null);
    const contextFields = recordToContext(record as any);
    const merged = { ...contextFields, ...(event.meta ?? {}) };
    if (!matchConditions(conditions, merged)) continue;

    const dedupeKey = TIME_BASED_TRIGGERS.includes(event.trigger) ? `${automation.id}:${event.trigger}:${event.recordId}:${todayKey()}` : null;
    if (dedupeKey) {
      const existing = await prisma.automationExecution.findUnique({ where: { dedupeKey } });
      if (existing) continue; // duplicate prevention for time-based triggers
    }

    const actions = parseJson<AutomationAction[]>(automation.actions, []);
    const started = Date.now();
    const log: Array<{ action: string; status: string; detail: string }> = [];
    const ctx: ActionContext = {
      automation: { id: automation.id, name: automation.name, organizationId: automation.organizationId, createdById: automation.createdById },
      organizationId: event.organizationId,
      entityType: event.entityType,
      record,
      actorId: event.actorId ?? null,
      depth,
      chain,
      orgName,
      actorName,
    };

    for (const action of actions) {
      try {
        const res = await runAction(action, ctx);
        log.push({ action: action.type, status: res.status, detail: res.detail });
      } catch (err) {
        log.push({ action: action.type, status: 'failed', detail: err instanceof Error ? err.message : 'Unexpected error' });
      }
    }

    const failed = log.filter((l) => l.status === 'failed').length;
    const succeeded = log.filter((l) => l.status === 'success').length;
    const status = failed === 0 ? 'SUCCESS' : succeeded === 0 ? 'FAILED' : 'PARTIAL';
    const errorSummary = failed > 0 ? log.filter((l) => l.status === 'failed').map((l) => `${l.action}: ${l.detail}`).join(' | ').slice(0, 1000) : null;
    const payload = {
      recordId: record.id,
      label: recordLabel(event.entityType, record),
      trigger: event.trigger,
      actorId: event.actorId ?? null,
      meta: event.meta ?? {},
    };

    let execution;
    try {
      execution = await prisma.automationExecution.create({
        data: {
          automationId: automation.id,
          organizationId: event.organizationId,
          status,
          triggerType: event.trigger,
          triggerRecordType: event.entityType,
          triggerRecordId: record.id,
          payload: JSON.stringify(payload),
          log: JSON.stringify(log),
          error: errorSummary,
          attempt: 1,
          durationMs: Date.now() - started,
          dedupeKey,
        },
      });
    } catch (err) {
      // Unique dedupeKey race: another process already executed this time-based automation.
      if (dedupeKey) continue;
      throw err;
    }

    await prisma.automation.update({ where: { id: automation.id }, data: { runCount: { increment: 1 }, lastRunAt: new Date() } }).catch(() => {});

    if (failed > 0) {
      const recipients = automation.createdById ? [automation.createdById] : [];
      await notifyRoles(event.organizationId, ['Administrator', 'Organization Owner'], {
        type: 'automation_failed',
        title: `Automation "${automation.name}" had a failed action`,
        body: errorSummary || 'One or more actions failed.',
        link: `/automation?execution=${execution.id}`,
      });
      if (automation.createdById) {
        await notifyUsers(event.organizationId, recipients, {
          type: 'automation_failed',
          title: `Automation "${automation.name}" had a failed action`,
          body: errorSummary || 'One or more actions failed.',
          link: `/automation?execution=${execution.id}`,
        });
      }
    }
  }
}

/** Re-run the actions of a failed execution against the current state of the record. */
export async function retryAutomationExecution(executionId: string, organizationId: string): Promise<{ id: string; status: string } | null> {
  const execution = await prisma.automationExecution.findFirst({
    where: { id: executionId, organizationId },
    include: { automation: true },
  });
  if (!execution) return null;
  if (execution.status === 'SUCCESS') return { id: execution.id, status: execution.status };

  const payload = parseJson<{ recordId?: string; trigger?: string; actorId?: string | null }>(execution.payload, {});
  const recordId = execution.triggerRecordId || payload.recordId;
  const entityType = execution.triggerRecordType || 'lead';
  if (!recordId) return null;

  const automation = execution.automation;
  const actions = parseJson<AutomationAction[]>(automation.actions, []);
  const [record, org, actor] = await Promise.all([
    loadRecord(entityType, recordId, organizationId),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
    payload.actorId ? prisma.user.findUnique({ where: { id: payload.actorId }, select: { firstName: true, lastName: true } }) : Promise.resolve(null),
  ]);
  if (!record) return null;

  const started = Date.now();
  const ctx: ActionContext = {
    automation: { id: automation.id, name: automation.name, organizationId, createdById: automation.createdById },
    organizationId,
    entityType,
    record,
    actorId: payload.actorId ?? null,
    depth: 0,
    chain: [automation.id],
    orgName: org?.name ?? 'Our team',
    actorName: actor ? `${actor.firstName} ${actor.lastName}`.trim() : 'System',
  };

  const log: Array<{ action: string; status: string; detail: string }> = [];
  for (const action of actions) {
    try {
      const res = await runAction(action, ctx);
      log.push({ action: action.type, status: res.status, detail: res.detail });
    } catch (err) {
      log.push({ action: action.type, status: 'failed', detail: err instanceof Error ? err.message : 'Unexpected error' });
    }
  }
  const failed = log.filter((l) => l.status === 'failed').length;
  const succeeded = log.filter((l) => l.status === 'success').length;
  const status = failed === 0 ? 'SUCCESS' : succeeded === 0 ? 'FAILED' : 'PARTIAL';
  const newExecution = await prisma.automationExecution.create({
    data: {
      automationId: automation.id,
      organizationId,
      status,
      triggerType: execution.triggerType,
      triggerRecordType: entityType,
      triggerRecordId: recordId,
      payload: execution.payload,
      log: JSON.stringify(log),
      error: failed > 0 ? log.filter((l) => l.status === 'failed').map((l) => `${l.action}: ${l.detail}`).join(' | ').slice(0, 1000) : null,
      attempt: execution.attempt + 1,
      durationMs: Date.now() - started,
    },
  });
  await prisma.automation.update({ where: { id: automation.id }, data: { runCount: { increment: 1 }, lastRunAt: new Date() } }).catch(() => {});
  return { id: newExecution.id, status: newExecution.status };
}
