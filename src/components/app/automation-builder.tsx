'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, GitBranch, Info, Plus, Trash2 } from 'lucide-react';
import { Button, Checkbox, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { useDirectory } from '@/components/app/common';
import { FormError, FormGrid, useLookups } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { api } from '@/lib/client/api';
import { useApi } from '@/lib/client/hooks';
import {
  ACTIVITY_TYPES,
  LEAD_RATINGS,
  LEAD_RATING_LABELS,
  LEAD_STATUSES,
  PRIORITIES,
  PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
} from '@/lib/constants';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AutomationMeta {
  triggers: Array<{ value: string; label: string; entity: string }>;
  fields: Record<string, Array<{ value: string; label: string; type: string }>>;
  operators: Array<{ value: string; label: string }>;
  actionTypes: Array<{ value: string; label: string; entity: string }>;
}

export interface AutomationConditionRule {
  field: string;
  operator: string;
  value: string;
}

export interface AutomationConditions {
  logic: 'AND' | 'OR';
  rules: AutomationConditionRule[];
}

export interface AutomationAction {
  type: string;
  userId?: string | null;
  status?: string | null;
  stageId?: string | null;
  title?: string | null;
  description?: string | null;
  dueInDays?: number | null;
  priority?: string | null;
  activityType?: string | null;
  templateId?: string | null;
  subject?: string | null;
  body?: string | null;
  to?: string | null;
  message?: string | null;
  tag?: string | null;
  field?: string | null;
  value?: string | null;
  recipient?: string | null;
}

export interface AutomationRecord {
  id: string;
  name: string;
  description: string | null;
  triggerType: string;
  conditions: AutomationConditions;
  actions: AutomationAction[];
  isActive: boolean;
  runCount: number;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy?: { id: string; firstName: string; lastName: string } | null;
  executionCount?: number;
}

interface PipelineLite {
  id: string;
  name: string;
  stages: Array<{ id: string; name: string; isWon?: boolean; isLost?: boolean }>;
}

interface TemplateLite {
  id: string;
  name: string;
  subject?: string;
}

// ---------------------------------------------------------------------------
// Labels & descriptions (shared with the list page)
// ---------------------------------------------------------------------------

export function triggerLabel(meta: AutomationMeta | null, value: string): string {
  return meta?.triggers.find((t) => t.value === value)?.label ?? value.replace(/[._]/g, ' ');
}

export function triggerEntity(meta: AutomationMeta | null, value: string): string {
  return meta?.triggers.find((t) => t.value === value)?.entity ?? 'lead';
}

export function actionLabel(meta: AutomationMeta | null, value: string): string {
  return meta?.actionTypes.find((a) => a.value === value)?.label ?? value.replace(/_/g, ' ');
}

export function operatorLabel(meta: AutomationMeta | null, value: string): string {
  return meta?.operators.find((o) => o.value === value)?.label ?? value.replace(/_/g, ' ');
}

function fieldLabel(meta: AutomationMeta | null, entity: string, field: string): string {
  return meta?.fields[entity]?.find((f) => f.value === field)?.label ?? field;
}

export function describeRule(meta: AutomationMeta | null, entity: string, rule: AutomationConditionRule): string {
  const label = fieldLabel(meta, entity, rule.field);
  if (rule.operator === 'is_empty' || rule.operator === 'not_empty') return `${label} ${operatorLabel(meta, rule.operator).toLowerCase()}`;
  return `${label} ${operatorLabel(meta, rule.operator).toLowerCase()} “${rule.value}”`;
}

/** One-line human summary of an action for the automation cards. */
export function describeAction(meta: AutomationMeta | null, action: AutomationAction, members: Array<{ id: string; firstName: string; lastName: string; email?: string }>): string {
  const member = (id?: string | null) => {
    if (!id) return 'record owner';
    const m = members.find((x) => x.id === id);
    return m ? `${m.firstName} ${m.lastName}`.trim() : 'a team member';
  };
  switch (action.type) {
    case 'assign_lead':
    case 'assign_deal':
      return `Assign to ${member(action.userId)}`;
    case 'change_status':
      return `Set lead status to “${action.status || '—'}”`;
    case 'change_stage':
      return `Move deal to stage ${action.stageId ? 'selected' : '—'}`;
    case 'create_task':
      return `Create task “${action.title || 'Follow-up task'}”${action.dueInDays != null ? ` due in ${action.dueInDays}d` : ''}`;
    case 'create_activity':
      return `Log ${String(action.activityType || 'FOLLOW_UP').replace('_', ' ').toLowerCase()} “${action.title || 'Automated activity'}”`;
    case 'create_followup':
      return `Create follow-up “${action.title || 'Follow up'}”${action.dueInDays != null ? ` due in ${action.dueInDays}d` : ''}`;
    case 'send_email':
      return action.templateId ? 'Send email from template' : `Send email “${action.subject || 'Hello'}”`;
    case 'send_notification':
      return `Notify ${action.userId ? member(action.userId) : action.recipient === 'actor' ? 'the acting user' : action.recipient === 'admins' ? 'workspace admins' : 'the record owner'}`;
    case 'notify_manager':
      return 'Notify sales managers';
    case 'add_tag':
      return `Add tag “${action.tag || '—'}”`;
    case 'update_field':
      return `Set ${String(action.field || 'field').replace(/([A-Z])/g, ' $1').toLowerCase()} to “${action.value || '—'}”`;
    default:
      return actionLabel(meta, action.type);
  }
}

// ---------------------------------------------------------------------------
// Field configuration per action type
// ---------------------------------------------------------------------------

const UPDATE_FIELDS: Record<string, Array<{ value: string; label: string; options?: readonly string[] }>> = {
  lead: [
    { value: 'status', label: 'Status', options: LEAD_STATUSES },
    { value: 'source', label: 'Lead Source' },
    { value: 'industry', label: 'Industry' },
    { value: 'jobTitle', label: 'Job Title' },
    { value: 'companyName', label: 'Company Name' },
    { value: 'country', label: 'Country' },
    { value: 'city', label: 'City' },
    { value: 'estimatedBudget', label: 'Estimated Budget' },
    { value: 'expectedPurchaseDate', label: 'Expected Purchase Date' },
  ],
  deal: [
    { value: 'priority', label: 'Priority', options: PRIORITIES },
    { value: 'source', label: 'Deal Source' },
    { value: 'type', label: 'Deal Type' },
    { value: 'value', label: 'Deal Value' },
    { value: 'expectedCloseDate', label: 'Expected Close Date' },
  ],
  contact: [
    { value: 'jobTitle', label: 'Job Title' },
    { value: 'department', label: 'Department' },
    { value: 'city', label: 'City' },
    { value: 'country', label: 'Country' },
  ],
  task: [
    { value: 'priority', label: 'Priority', options: PRIORITIES },
    { value: 'status', label: 'Status', options: TASK_STATUSES },
  ],
  activity: [{ value: 'priority', label: 'Priority', options: PRIORITIES }],
};

const RECIPIENT_OPTIONS = [
  { value: 'record_owner', label: 'Record owner' },
  { value: 'actor', label: 'User who triggered it' },
  { value: 'admins', label: 'Workspace admins & owners' },
];

interface ActionDraft extends AutomationAction {
  _key: string;
}

function newKey() {
  return `a-${Math.random().toString(36).slice(2, 9)}`;
}

function toActionDraft(a: AutomationAction, _idx: number): ActionDraft {
  return {
    _key: newKey(),
    type: a.type,
    userId: a.userId ?? '',
    status: a.status ?? '',
    stageId: a.stageId ?? '',
    title: a.title ?? '',
    description: a.description ?? '',
    dueInDays: a.dueInDays ?? undefined,
    priority: a.priority ?? 'MEDIUM',
    activityType: a.activityType ?? 'FOLLOW_UP',
    templateId: a.templateId ?? '',
    subject: a.subject ?? '',
    body: a.body ?? '',
    to: a.to ?? '',
    message: a.message ?? '',
    tag: a.tag ?? '',
    field: a.field ?? '',
    value: a.value ?? '',
    recipient: a.recipient ?? 'record_owner',
  };
}

/** Keep only the fields relevant to the chosen action type and drop blanks. */
function cleanAction(a: ActionDraft): AutomationAction {
  const base: AutomationAction = { type: a.type };
  const str = (v: unknown) => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s ? s : undefined;
  };
  const days = (v: unknown) => {
    if (v === '' || v === null || v === undefined) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  switch (a.type) {
    case 'assign_lead':
    case 'assign_deal':
      return { ...base, userId: a.userId || undefined };
    case 'change_status':
      return { ...base, status: str(a.status) };
    case 'change_stage':
      return { ...base, stageId: a.stageId || undefined };
    case 'create_task':
      return { ...base, title: str(a.title), description: str(a.description), dueInDays: days(a.dueInDays), priority: a.priority || 'MEDIUM', userId: a.userId || undefined };
    case 'create_activity':
      return { ...base, activityType: a.activityType || 'FOLLOW_UP', title: str(a.title), description: str(a.description), dueInDays: days(a.dueInDays), userId: a.userId || undefined };
    case 'create_followup':
      return { ...base, title: str(a.title), description: str(a.description), dueInDays: days(a.dueInDays), userId: a.userId || undefined };
    case 'send_email':
      return { ...base, templateId: a.templateId || undefined, to: str(a.to), subject: str(a.subject), body: str(a.body) };
    case 'send_notification':
      return { ...base, title: str(a.title), message: str(a.message), ...(a.userId ? { userId: a.userId } : { recipient: a.recipient || 'record_owner' }) };
    case 'notify_manager':
      return { ...base, title: str(a.title), message: str(a.message) };
    case 'add_tag':
      return { ...base, tag: str(a.tag) };
    case 'update_field':
      return { ...base, field: str(a.field), value: str(a.value) };
    default:
      return base;
  }
}

const ACTION_DEFAULTS: Record<string, Partial<ActionDraft>> = {
  assign_lead: { userId: '' },
  assign_deal: { userId: '' },
  change_status: { status: '' },
  change_stage: { stageId: '' },
  create_task: { title: 'Follow up with {{name}}', description: '', dueInDays: 3, priority: 'MEDIUM', userId: '' },
  create_activity: { activityType: 'FOLLOW_UP', title: 'Follow up with {{name}}', description: '', dueInDays: 1, userId: '' },
  create_followup: { title: 'Follow up with {{name}}', description: '', dueInDays: 1, userId: '' },
  send_email: { templateId: '', to: '', subject: '', body: '' },
  send_notification: { title: 'Notification from {{orgName}}', message: '', recipient: 'record_owner', userId: '' },
  notify_manager: { title: 'Deal alert: {{name}}', message: '' },
  add_tag: { tag: '' },
  update_field: { field: '', value: '' },
};

// ---------------------------------------------------------------------------
// Builder modal
// ---------------------------------------------------------------------------

const FORM_ID = 'automation-builder-form';

export function AutomationFormModal({
  open,
  onClose,
  automation,
  meta,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  automation: AutomationRecord | null;
  meta: AutomationMeta | null;
  onSaved: (saved: AutomationRecord) => void;
}) {
  const editing = Boolean(automation?.id);
  const { members } = useDirectory();
  const lookups = useLookups();
  const pipelinesRes = useApi<PipelineLite[]>('/pipelines', undefined, { enabled: open });
  const templatesRes = useApi<TemplateLite[]>('/email-templates', undefined, { enabled: open });
  const tagsRes = useApi<Array<{ id: string; name: string }>>('/tags', undefined, { enabled: open });
  const pipelines = React.useMemo(() => pipelinesRes.data ?? [], [pipelinesRes.data]);
  const templates = React.useMemo(() => templatesRes.data ?? [], [templatesRes.data]);
  const tags = React.useMemo(() => tagsRes.data ?? [], [tagsRes.data]);
  const allStages = React.useMemo(
    () =>
      pipelines.flatMap((p) => p.stages.map((s) => ({ value: s.id, label: `${p.name} · ${s.name}`, isWon: s.isWon, isLost: s.isLost }))),
    [pipelines],
  );

  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [triggerType, setTriggerType] = React.useState('lead.created');
  const [isActive, setIsActive] = React.useState(true);
  const [logic, setLogic] = React.useState<'AND' | 'OR'>('AND');
  const [rules, setRules] = React.useState<AutomationConditionRule[]>([]);
  const [actions, setActions] = React.useState<ActionDraft[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const entity = triggerEntity(meta, triggerType);
  const conditionFields = meta?.fields[entity] ?? [];
  const updateFields = UPDATE_FIELDS[entity] ?? [];

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (automation) {
      setName(automation.name);
      setDescription(automation.description ?? '');
      setTriggerType(automation.triggerType);
      setIsActive(automation.isActive);
      setLogic(automation.conditions?.logic === 'OR' ? 'OR' : 'AND');
      setRules((automation.conditions?.rules ?? []).map((r) => ({ field: r.field, operator: r.operator, value: r.value ?? '' })));
      setActions((automation.actions ?? []).map((a, i) => toActionDraft(a, i)));
    } else {
      setName('');
      setDescription('');
      setTriggerType(meta?.triggers[0]?.value ?? 'lead.created');
      setIsActive(true);
      setLogic('AND');
      setRules([]);
      setActions([{ _key: newKey(), type: 'create_task', ...(ACTION_DEFAULTS.create_task as object) } as ActionDraft]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, automation]);

  // When the trigger's entity changes, reset conditions that refer to fields of the old entity.
  const prevEntity = React.useRef(entity);
  React.useEffect(() => {
    if (prevEntity.current === entity) return;
    prevEntity.current = entity;
    setRules((list) => list.map((r) => ({ ...r, field: '', value: '' })));
    setActions((list) => list.map((a) => ({ ...a, field: '', value: '' })));
  }, [entity]);

  // Keep the selected trigger valid once the catalog loads.
  React.useEffect(() => {
    if (!open || !meta || meta.triggers.length === 0) return;
    if (!meta.triggers.some((t) => t.value === triggerType)) setTriggerType(meta.triggers[0].value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, meta]);

  const addRule = () => {
    setRules((list) => [...list, { field: conditionFields[0]?.value ?? '', operator: 'equals', value: '' }]);
  };
  const updateRule = (idx: number, patch: Partial<AutomationConditionRule>) => {
    setRules((list) => list.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
    setErrors((e) => (e.conditions ? { ...e, conditions: '' } : e));
  };
  const removeRule = (idx: number) => setRules((list) => list.filter((_, i) => i !== idx));

  const addAction = () => {
    if (actions.length >= 10) {
      setFormError('An automation can have at most 10 actions.');
      return;
    }
    setActions((list) => [...list, { _key: newKey(), type: 'create_task', ...(ACTION_DEFAULTS.create_task as object) } as ActionDraft]);
  };
  const updateAction = (idx: number, patch: Partial<ActionDraft>) => {
    setActions((list) => list.map((a, i) => (i === idx ? { ...a, ...patch } : a)));
    setErrors((e) => (e.actions ? { ...e, actions: '' } : e));
  };
  const changeActionType = (idx: number, type: string) => {
    const defaults = ACTION_DEFAULTS[type] ?? {};
    setActions((list) => list.map((a, i) => (i === idx ? ({ _key: a._key, type, ...defaults } as ActionDraft) : a)));
    setErrors((e) => (e.actions ? { ...e, actions: '' } : e));
  };
  const removeAction = (idx: number) => setActions((list) => list.filter((_, i) => i !== idx));
  const moveAction = (idx: number, dir: -1 | 1) => {
    setActions((list) => {
      const next = [...list];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return list;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    if (!name.trim()) {
      setErrors({ name: 'Automation name is required.' });
      setFormError('Give your automation a name.');
      return;
    }
    if (actions.length === 0) {
      setFormError('Add at least one action for this automation to perform.');
      return;
    }
    const invalidRule = rules.findIndex((r) => !r.field);
    if (invalidRule >= 0) {
      setErrors({ conditions: `Condition ${invalidRule + 1}: choose a field.` });
      setFormError('Every condition needs a field.');
      return;
    }
    const needsValue = rules.findIndex((r) => !['is_empty', 'not_empty'].includes(r.operator) && r.value.trim() === '');
    if (needsValue >= 0) {
      setErrors({ conditions: `Condition ${needsValue + 1}: enter a value to compare against.` });
      setFormError('Every condition needs a value to compare against.');
      return;
    }
    setSaving(true);
    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      triggerType,
      conditions: { logic, rules: rules.map((r) => ({ field: r.field, operator: r.operator, value: ['is_empty', 'not_empty'].includes(r.operator) ? '' : r.value.trim() })) },
      actions: actions.map(cleanAction),
      isActive,
    };
    try {
      const saved = editing
        ? await api<AutomationRecord>(`/automations/${automation!.id}`, { method: 'PATCH', body: payload })
        : await api<AutomationRecord>('/automations', { method: 'POST', body: payload });
      toast.success(editing ? 'Automation updated.' : 'Automation created.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save automation.');
    } finally {
      setSaving(false);
    }
  };

  const selectedTrigger = meta?.triggers.find((t) => t.value === triggerType);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="2xl"
      title={editing ? `Edit automation · ${automation?.name}` : 'New automation'}
      description="Choose when the automation runs, optionally narrow it with conditions, then pick the actions Velocity performs automatically."
      footer={
        <>
          <span className="mr-auto hidden text-[12px] text-muted sm:inline">
            {actions.length} action{actions.length === 1 ? '' : 's'} · {rules.length} condition{rules.length === 1 ? '' : 's'}
          </span>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Create automation'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="space-y-5">
        <FormError message={formError} />

        <FormGrid>
          <Field label="Automation name" htmlFor="auto-name" required error={errors.name}>
            <Input id="auto-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Assign new leads to a rep and create a follow-up task" />
          </Field>
          <Field label="Status" htmlFor="auto-active" hint="Inactive automations are saved but never run.">
            <div className="flex h-11 items-center gap-2.5">
              <Checkbox checked={isActive} onChange={setIsActive} label={isActive ? 'Active — runs when triggered' : 'Inactive — paused'} />
            </div>
          </Field>
          <Field label="Trigger" htmlFor="auto-trigger" required error={errors.triggerType} hint={selectedTrigger ? `Applies to records of type: ${selectedTrigger.entity}` : undefined} className="sm:col-span-2">
            <Select id="auto-trigger" value={triggerType} onChange={(e) => setTriggerType(e.target.value)}>
              {(meta?.triggers ?? []).map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Description" htmlFor="auto-description" error={errors.description} hint="Optional — shown on the automation card." className="sm:col-span-2">
            <Textarea id="auto-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} placeholder="What does this automation do, and for whom?" />
          </Field>
        </FormGrid>

        {/* Conditions */}
        <section>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                <GitBranch className="h-3.5 w-3.5" /> Conditions (optional)
              </h3>
              <p className="mt-0.5 text-[12px] text-muted">Only continue when the record matches these rules. Leave empty to always run.</p>
            </div>
            <div className="flex items-center gap-2">
              {rules.length > 1 ? (
                <div className="inline-flex rounded-[10px] border border-border bg-surface-2 p-0.5" role="group" aria-label="Match logic">
                  {(['AND', 'OR'] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLogic(l)}
                      aria-pressed={logic === l}
                      className={`h-8 rounded-[8px] px-3 text-[12px] font-bold transition-colors ${logic === l ? 'bg-primary text-white shadow-sm' : 'text-muted hover:text-fg'}`}
                    >
                      Match {l === 'AND' ? 'all' : 'any'}
                    </button>
                  ))}
                </div>
              ) : null}
              <Button type="button" variant="secondary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={addRule} disabled={rules.length >= 20 || conditionFields.length === 0}>
                Add condition
              </Button>
            </div>
          </div>
          {errors.conditions ? <p role="alert" className="mb-2 rounded-[10px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-danger">{errors.conditions}</p> : null}
          {rules.length === 0 ? (
            <p className="rounded-[12px] border border-dashed border-border px-3 py-3 text-[12.5px] text-muted">
              No conditions — this automation runs for every <span className="font-semibold text-fg-2">{selectedTrigger?.label.toLowerCase() ?? triggerType}</span> event.
            </p>
          ) : (
            <div className="space-y-2">
              {rules.map((rule, idx) => {
                const fieldMeta = conditionFields.find((f) => f.value === rule.field);
                const needsValue = !['is_empty', 'not_empty'].includes(rule.operator);
                const presets = (() => {
                  if (entity === 'lead' && rule.field === 'status') return (lookups?.LEAD_STATUS?.map((l) => l.name) ?? [...LEAD_STATUSES]) as string[];
                  if (entity === 'lead' && rule.field === 'rating') return [...LEAD_RATINGS];
                  if (entity === 'lead' && rule.field === 'source' && lookups?.LEAD_SOURCE?.length) return lookups.LEAD_SOURCE.map((l) => l.name);
                  if (rule.field === 'priority') return [...PRIORITIES];
                  if (rule.field === 'status' && entity === 'task') return [...TASK_STATUSES];
                  if (entity === 'activity' && rule.field === 'type') return [...ACTIVITY_TYPES];
                  if (entity === 'activity' && rule.field === 'status') return ['PENDING', 'COMPLETED', 'CANCELLED'];
                  if (rule.field === 'stageId') return allStages.map((s) => s.value);
                  return null;
                })();
                const presetLabels: Record<string, string> = {
                  ...LEAD_RATING_LABELS,
                  ...PRIORITY_LABELS,
                  ...TASK_STATUS_LABELS,
                  ...Object.fromEntries(allStages.map((s) => [s.value, s.label])),
                };
                return (
                  <div key={idx} className="grid gap-2 rounded-[12px] border border-border bg-surface-2/50 p-2.5 sm:grid-cols-[1fr_170px_1fr_36px] sm:items-center">
                    <Select
                      aria-label={`Condition ${idx + 1} field`}
                      value={rule.field}
                      onChange={(e) => updateRule(idx, { field: e.target.value, value: '' })}
                      className="!h-10 text-[13px]"
                    >
                      {conditionFields.length === 0 ? <option value="">No fields available</option> : null}
                      {conditionFields.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label={`Condition ${idx + 1} operator`}
                      value={rule.operator}
                      onChange={(e) => updateRule(idx, { operator: e.target.value })}
                      className="!h-10 text-[13px]"
                    >
                      {(meta?.operators ?? []).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                    {needsValue ? (
                      presets && presets.length > 0 ? (
                        <Select aria-label={`Condition ${idx + 1} value`} value={rule.value} onChange={(e) => updateRule(idx, { value: e.target.value })} className="!h-10 text-[13px]">
                          <option value="">Select a value…</option>
                          {presets.map((p) => (
                            <option key={p} value={p}>
                              {presetLabels[p] ?? p}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          aria-label={`Condition ${idx + 1} value`}
                          type={fieldMeta?.type === 'date' ? 'date' : fieldMeta?.type === 'number' ? 'number' : 'text'}
                          value={rule.value}
                          onChange={(e) => updateRule(idx, { value: e.target.value })}
                          placeholder={fieldMeta?.type === 'number' ? 'e.g. 10000' : fieldMeta?.type === 'user' ? 'User ID' : 'Value to compare'}
                          className="!h-10 text-[13px]"
                        />
                      )
                    ) : (
                      <p className="px-1 text-[12.5px] italic text-muted">No value needed</p>
                    )}
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove condition ${idx + 1}`} onClick={() => removeRule(idx)} className="justify-self-end hover:!bg-danger-soft hover:!text-danger">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
              {rules.length > 1 ? (
                <p className="flex items-center gap-1.5 text-[12px] text-muted">
                  <Info className="h-3.5 w-3.5" /> All {rules.length} conditions are combined with <span className="font-bold text-fg-2">{logic === 'AND' ? 'AND (all must match)' : 'OR (any may match)'}</span>.
                </p>
              ) : null}
            </div>
          )}
        </section>

        {/* Actions */}
        <section>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <div>
              <h3 className="text-[12px] font-bold uppercase tracking-wide text-muted">Actions ({actions.length}/10)</h3>
              <p className="mt-0.5 text-[12px] text-muted">
                Run in order each time the trigger fires and conditions match. Use variables like <code className="rounded bg-surface-3 px-1 text-[12px] text-fg-2">{'{{name}}'}</code>,{' '}
                <code className="rounded bg-surface-3 px-1 text-[12px] text-fg-2">{'{{ownerName}}'}</code>, <code className="rounded bg-surface-3 px-1 text-[12px] text-fg-2">{'{{company}}'}</code>,{' '}
                <code className="rounded bg-surface-3 px-1 text-[12px] text-fg-2">{'{{email}}'}</code>.
              </p>
            </div>
            <Button type="button" variant="secondary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={addAction} disabled={actions.length >= 10}>
              Add action
            </Button>
          </div>
          {errors.actions ? <p role="alert" className="mb-2 rounded-[10px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-danger">{errors.actions}</p> : null}
          {actions.length === 0 ? (
            <p className="rounded-[12px] border border-dashed border-border px-3 py-4 text-center text-[12.5px] text-muted">No actions yet. Add an action for this automation to perform.</p>
          ) : (
            <div className="space-y-3">
              {actions.map((action, idx) => {
                const typeInfo = meta?.actionTypes.find((a) => a.value === action.type);
                const memberSelect = (id: string, label: string, hint?: string, allowOwner?: boolean) => (
                  <Field label={label} htmlFor={id} hint={hint}>
                    <Select id={id} value={action.userId ?? ''} onChange={(e) => updateAction(idx, { userId: e.target.value })} className="!h-10 text-[13px]">
                      <option value="">{allowOwner ? 'Record owner (fallback)' : 'Select a team member…'}</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {`${m.firstName} ${m.lastName}`.trim() || m.email}
                        </option>
                      ))}
                    </Select>
                  </Field>
                );
                return (
                  <div key={action._key} className="rounded-[14px] border border-border bg-surface-2/40 p-3.5">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-extrabold text-primary">{idx + 1}</span>
                      <Select
                        aria-label={`Action ${idx + 1} type`}
                        value={action.type}
                        onChange={(e) => changeActionType(idx, e.target.value)}
                        className="!h-10 min-w-[200px] flex-1 text-[13px] font-semibold"
                      >
                        {(meta?.actionTypes ?? []).map((a) => (
                          <option key={a.value} value={a.value}>
                            {a.label}
                          </option>
                        ))}
                      </Select>
                      <div className="flex items-center gap-0.5">
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move action ${idx + 1} up`} disabled={idx === 0} onClick={() => moveAction(idx, -1)}>
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move action ${idx + 1} down`} disabled={idx === actions.length - 1} onClick={() => moveAction(idx, 1)}>
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove action ${idx + 1}`} onClick={() => removeAction(idx)} className="hover:!bg-danger-soft hover:!text-danger">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    {typeInfo && typeInfo.entity !== '*' && typeInfo.entity !== entity ? (
                      <div className="mb-3 flex items-start gap-2 rounded-[10px] border border-warning/40 bg-warning-soft px-3 py-2 text-[12px] text-fg-2">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                        <span>
                          “{typeInfo.label}” only works on <span className="font-semibold">{typeInfo.entity}</span> records, but this trigger fires on <span className="font-semibold">{entity}</span> records — the step will be skipped when it runs.
                        </span>
                      </div>
                    ) : null}

                    <div className="grid gap-3 sm:grid-cols-2">
                      {(action.type === 'assign_lead' || action.type === 'assign_deal') ? (
                        <div className="sm:col-span-2">{memberSelect(`act-${action._key}-user`, 'Assign to', 'Choose the team member who should own the record.')}</div>
                      ) : null}

                      {action.type === 'change_status' ? (
                        <Field label="New lead status" htmlFor={`act-${action._key}-status`} hint="Matches your configured lead statuses.">
                          <Select id={`act-${action._key}-status`} value={action.status ?? ''} onChange={(e) => updateAction(idx, { status: e.target.value })} className="!h-10 text-[13px]">
                            <option value="">Select a status…</option>
                            {(lookups?.LEAD_STATUS?.length ? lookups.LEAD_STATUS.map((l) => l.name) : [...LEAD_STATUSES]).map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      ) : null}

                      {action.type === 'change_stage' ? (
                        <Field label="Move deal to stage" htmlFor={`act-${action._key}-stage`} hint="Won/Lost stages close the deal and stamp the outcome.">
                          <Select id={`act-${action._key}-stage`} value={action.stageId ?? ''} onChange={(e) => updateAction(idx, { stageId: e.target.value })} className="!h-10 text-[13px]">
                            <option value="">Select a stage…</option>
                            {allStages.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                                {s.isWon ? ' (Won)' : s.isLost ? ' (Lost)' : ''}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      ) : null}

                      {action.type === 'create_task' ? (
                        <>
                          <Field label="Task title" htmlFor={`act-${action._key}-title`} hint="Supports {{name}}, {{company}} and other variables.">
                            <Input id={`act-${action._key}-title`} value={action.title ?? ''} onChange={(e) => updateAction(idx, { title: e.target.value })} maxLength={150} placeholder="Follow up with {{name}}" />
                          </Field>
                          <Field label="Due in (days)" htmlFor={`act-${action._key}-days`} hint="0 = due today.">
                            <Input id={`act-${action._key}-days`} type="number" min={0} max={365} value={action.dueInDays ?? ''} onChange={(e) => updateAction(idx, { dueInDays: e.target.value === '' ? undefined : Number(e.target.value) })} />
                          </Field>
                          <Field label="Priority" htmlFor={`act-${action._key}-priority`}>
                            <Select id={`act-${action._key}-priority`} value={action.priority ?? 'MEDIUM'} onChange={(e) => updateAction(idx, { priority: e.target.value })}>
                              {PRIORITIES.map((p) => (
                                <option key={p} value={p}>
                                  {PRIORITY_LABELS[p]}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          {memberSelect(`act-${action._key}-user`, 'Assign task to', 'Defaults to the record owner when left blank.', true)}
                          <Field label="Description" htmlFor={`act-${action._key}-desc`} className="sm:col-span-2">
                            <Textarea id={`act-${action._key}-desc`} rows={2} value={action.description ?? ''} onChange={(e) => updateAction(idx, { description: e.target.value })} maxLength={500} placeholder="Details for the assignee…" />
                          </Field>
                        </>
                      ) : null}

                      {action.type === 'create_activity' ? (
                        <>
                          <Field label="Activity type" htmlFor={`act-${action._key}-atype`}>
                            <Select id={`act-${action._key}-atype`} value={action.activityType ?? 'FOLLOW_UP'} onChange={(e) => updateAction(idx, { activityType: e.target.value })}>
                              {ACTIVITY_TYPES.map((t) => (
                                <option key={t} value={t}>
                                  {t === 'FOLLOW_UP' ? 'Follow-up' : t.charAt(0) + t.slice(1).toLowerCase()}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field label="Due in (days)" htmlFor={`act-${action._key}-days`}>
                            <Input id={`act-${action._key}-days`} type="number" min={0} max={365} value={action.dueInDays ?? ''} onChange={(e) => updateAction(idx, { dueInDays: e.target.value === '' ? undefined : Number(e.target.value) })} />
                          </Field>
                          <Field label="Activity title" htmlFor={`act-${action._key}-title`} className="sm:col-span-2">
                            <Input id={`act-${action._key}-title`} value={action.title ?? ''} onChange={(e) => updateAction(idx, { title: e.target.value })} maxLength={150} placeholder="Call {{name}} about their needs" />
                          </Field>
                          {memberSelect(`act-${action._key}-user`, 'Assign activity to', 'Defaults to the record owner when left blank.', true)}
                          <Field label="Description" htmlFor={`act-${action._key}-desc`} className="sm:col-span-2">
                            <Textarea id={`act-${action._key}-desc`} rows={2} value={action.description ?? ''} onChange={(e) => updateAction(idx, { description: e.target.value })} maxLength={500} />
                          </Field>
                        </>
                      ) : null}

                      {action.type === 'create_followup' ? (
                        <>
                          <Field label="Follow-up title" htmlFor={`act-${action._key}-title`}>
                            <Input id={`act-${action._key}-title`} value={action.title ?? ''} onChange={(e) => updateAction(idx, { title: e.target.value })} maxLength={150} placeholder="Follow up with {{name}}" />
                          </Field>
                          <Field label="Due in (days)" htmlFor={`act-${action._key}-days`}>
                            <Input id={`act-${action._key}-days`} type="number" min={0} max={365} value={action.dueInDays ?? ''} onChange={(e) => updateAction(idx, { dueInDays: e.target.value === '' ? undefined : Number(e.target.value) })} />
                          </Field>
                          {memberSelect(`act-${action._key}-user`, 'Assign follow-up to', 'Defaults to the record owner when left blank.', true)}
                          <Field label="Description" htmlFor={`act-${action._key}-desc`} className="sm:col-span-2">
                            <Textarea id={`act-${action._key}-desc`} rows={2} value={action.description ?? ''} onChange={(e) => updateAction(idx, { description: e.target.value })} maxLength={500} />
                          </Field>
                        </>
                      ) : null}

                      {action.type === 'send_email' ? (
                        <>
                          <Field label="Email template" htmlFor={`act-${action._key}-tpl`} hint="Used for subject and body unless overridden below. Sent through your real SMTP configuration." className="sm:col-span-2">
                            <Select
                              id={`act-${action._key}-tpl`}
                              value={action.templateId ?? ''}
                              onChange={(e) => {
                                const t = templates.find((x) => x.id === e.target.value);
                                updateAction(idx, { templateId: e.target.value, ...(t && !action.subject ? { subject: t.subject ?? '' } : {}) });
                              }}
                              className="!h-10 text-[13px]"
                            >
                              <option value="">No template — use subject & body below</option>
                              {templates.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field label="To (optional override)" htmlFor={`act-${action._key}-to`} hint="Leave blank to email the record's email address. Supports {{email}}.">
                            <Input id={`act-${action._key}-to`} value={action.to ?? ''} onChange={(e) => updateAction(idx, { to: e.target.value })} maxLength={200} placeholder="{{email}}" />
                          </Field>
                          <Field label="Subject" htmlFor={`act-${action._key}-subject`} hint="Overrides the template subject.">
                            <Input id={`act-${action._key}-subject`} value={action.subject ?? ''} onChange={(e) => updateAction(idx, { subject: e.target.value })} maxLength={250} placeholder="Hello {{firstName}}" />
                          </Field>
                          <Field label="Body" htmlFor={`act-${action._key}-body`} hint="Plain text; line breaks are preserved. Overrides the template body." className="sm:col-span-2">
                            <Textarea id={`act-${action._key}-body`} rows={4} value={action.body ?? ''} onChange={(e) => updateAction(idx, { body: e.target.value })} maxLength={5000} placeholder="Hi {{firstName}}, thanks for your interest…" />
                          </Field>
                        </>
                      ) : null}

                      {action.type === 'send_notification' ? (
                        <>
                          <Field label="Notification title" htmlFor={`act-${action._key}-title`} className="sm:col-span-2">
                            <Input id={`act-${action._key}-title`} value={action.title ?? ''} onChange={(e) => updateAction(idx, { title: e.target.value })} maxLength={150} placeholder="Notification from {{orgName}}" />
                          </Field>
                          <Field label="Message" htmlFor={`act-${action._key}-message`} className="sm:col-span-2">
                            <Textarea id={`act-${action._key}-message`} rows={2} value={action.message ?? ''} onChange={(e) => updateAction(idx, { message: e.target.value })} maxLength={1000} placeholder="Optional details shown in the notification." />
                          </Field>
                          <Field label="Send to" htmlFor={`act-${action._key}-recipient`} hint="Pick a specific member below or choose a dynamic recipient.">
                            <Select
                              id={`act-${action._key}-recipient`}
                              value={action.recipient ?? 'record_owner'}
                              onChange={(e) => updateAction(idx, { recipient: e.target.value, userId: '' })}
                              disabled={Boolean(action.userId)}
                              className="!h-10 text-[13px]"
                            >
                              {RECIPIENT_OPTIONS.map((r) => (
                                <option key={r.value} value={r.value}>
                                  {r.label}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field label="…or a specific member" htmlFor={`act-${action._key}-user`} hint="Overrides the recipient above.">
                            <Select
                              id={`act-${action._key}-user`}
                              value={action.userId ?? ''}
                              onChange={(e) => updateAction(idx, { userId: e.target.value })}
                              className="!h-10 text-[13px]"
                            >
                              <option value="">Use recipient above</option>
                              {members.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {`${m.firstName} ${m.lastName}`.trim() || m.email}
                                </option>
                              ))}
                            </Select>
                          </Field>
                        </>
                      ) : null}

                      {action.type === 'notify_manager' ? (
                        <>
                          <Field label="Notification title" htmlFor={`act-${action._key}-title`} className="sm:col-span-2">
                            <Input id={`act-${action._key}-title`} value={action.title ?? ''} onChange={(e) => updateAction(idx, { title: e.target.value })} maxLength={150} placeholder="Deal alert: {{name}}" />
                          </Field>
                          <Field label="Message" htmlFor={`act-${action._key}-message`} hint="Sent to Sales Managers, Administrators and Owners." className="sm:col-span-2">
                            <Textarea id={`act-${action._key}-message`} rows={2} value={action.message ?? ''} onChange={(e) => updateAction(idx, { message: e.target.value })} maxLength={1000} placeholder="{{ownerName}} moved {{name}} to {{stage}}." />
                          </Field>
                        </>
                      ) : null}

                      {action.type === 'add_tag' ? (
                        <Field label="Tag name" htmlFor={`act-${action._key}-tag`} hint="Created automatically if it doesn't exist yet." className="sm:col-span-2">
                          <Input id={`act-${action._key}-tag`} value={action.tag ?? ''} onChange={(e) => updateAction(idx, { tag: e.target.value })} maxLength={40} placeholder="e.g. Hot lead" list={`tag-suggestions-${action._key}`} />
                          <datalist id={`tag-suggestions-${action._key}`}>
                            {tags.map((t) => (
                              <option key={t.id} value={t.name} />
                            ))}
                          </datalist>
                        </Field>
                      ) : null}

                      {action.type === 'update_field' ? (
                        <>
                          <Field label="Field to update" htmlFor={`act-${action._key}-field`} hint={`Available for ${entity} records.`}>
                            <Select id={`act-${action._key}-field`} value={action.field ?? ''} onChange={(e) => updateAction(idx, { field: e.target.value, value: '' })} className="!h-10 text-[13px]">
                              <option value="">Select a field…</option>
                              {updateFields.map((f) => (
                                <option key={f.value} value={f.value}>
                                  {f.label}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field label="New value" htmlFor={`act-${action._key}-value`} hint="Supports variables like {{name}}.">
                            {(() => {
                              const def = updateFields.find((f) => f.value === action.field);
                              if (def?.options) {
                                return (
                                  <Select id={`act-${action._key}-value`} value={action.value ?? ''} onChange={(e) => updateAction(idx, { value: e.target.value })} className="!h-10 text-[13px]">
                                    <option value="">Select a value…</option>
                                    {def.options.map((o) => (
                                      <option key={o} value={o}>
                                        {PRIORITY_LABELS[o] ?? TASK_STATUS_LABELS[o] ?? o}
                                      </option>
                                    ))}
                                  </Select>
                                );
                              }
                              return (
                                <Input
                                  id={`act-${action._key}-value`}
                                  type={action.field === 'value' || action.field === 'estimatedBudget' ? 'number' : action.field === 'expectedPurchaseDate' || action.field === 'expectedCloseDate' ? 'date' : 'text'}
                                  value={action.value ?? ''}
                                  onChange={(e) => updateAction(idx, { value: e.target.value })}
                                  maxLength={200}
                                  placeholder="New value"
                                />
                              );
                            })()}
                          </Field>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </form>
    </Modal>
  );
}
