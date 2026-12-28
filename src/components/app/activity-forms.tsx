'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { CheckCircle2 } from 'lucide-react';
import { Button, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { useDirectory } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { FormError, FormGrid, OwnerSelect } from '@/components/app/form';
import { RelationFields, useCrmRelations } from '@/components/app/relation-fields';
import { applyApiError } from '@/components/app/crm-forms';
import { api } from '@/lib/client/api';
import { datetimeLocalValue } from '@/lib/client/format';
import {
  ACTIVITY_STATUSES,
  ACTIVITY_STATUS_LABELS,
  ACTIVITY_TYPES,
  ACTIVITY_TYPE_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
} from '@/lib/constants';

export interface ActivityRecord {
  id: string;
  type: string;
  title: string;
  description: string | null;
  leadId: string | null;
  contactId: string | null;
  companyId: string | null;
  dealId: string | null;
  assignedToId: string | null;
  startAt: string | null;
  dueAt: string | null;
  priority: string;
  status: string;
  reminderAt: string | null;
  outcome: string | null;
  durationMinutes: number | null;
  direction: string | null;
  callResult: string | null;
}

function toIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function defaultStart(): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return datetimeLocalValue(d);
}

const ACTIVITY_FORM_ID = 'activity-form';

export function ActivityFormModal({
  open,
  onClose,
  activity,
  defaults,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  activity?: ActivityRecord | null;
  defaults?: Partial<Record<string, any>>;
  onSaved: (saved: any) => void;
}) {
  const editing = Boolean(activity?.id);
  const { me } = useAuth();
  const { members } = useDirectory();
  const relations = useCrmRelations(open);
  const [values, setValues] = React.useState<Record<string, any>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (activity?.id) {
      setValues({
        type: activity.type,
        title: activity.title,
        description: activity.description ?? '',
        leadId: activity.leadId ?? '',
        contactId: activity.contactId ?? '',
        companyId: activity.companyId ?? '',
        dealId: activity.dealId ?? '',
        assignedToId: activity.assignedToId ?? '',
        startAt: datetimeLocalValue(activity.startAt),
        dueAt: datetimeLocalValue(activity.dueAt),
        priority: activity.priority ?? 'MEDIUM',
        status: activity.status ?? 'PENDING',
        direction: activity.direction ?? '',
        durationMinutes: activity.durationMinutes ?? '',
        callResult: activity.callResult ?? '',
      });
    } else {
      setValues({
        type: defaults?.type || 'CALL',
        title: '',
        description: '',
        leadId: defaults?.leadId || '',
        contactId: defaults?.contactId || '',
        companyId: defaults?.companyId || '',
        dealId: defaults?.dealId || '',
        assignedToId: defaults?.assignedToId ?? me?.user?.id ?? '',
        startAt: defaultStart(),
        dueAt: '',
        priority: defaults?.priority || 'MEDIUM',
        status: 'PENDING',
        direction: defaults?.type === 'CALL' ? 'OUTBOUND' : '',
        durationMinutes: '',
        callResult: '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activity]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload: Record<string, any> = {
      type: values.type,
      title: values.title,
      description: values.description || null,
      leadId: values.leadId || null,
      contactId: values.contactId || null,
      companyId: values.companyId || null,
      dealId: values.dealId || null,
      assignedToId: values.assignedToId || null,
      startAt: toIso(values.startAt),
      dueAt: toIso(values.dueAt),
      priority: values.priority || 'MEDIUM',
      status: values.status || 'PENDING',
      direction: values.direction || null,
      durationMinutes: values.durationMinutes === '' || values.durationMinutes === null ? null : Number(values.durationMinutes),
      callResult: values.callResult || null,
    };
    try {
      const saved = editing ? await api(`/activities/${activity!.id}`, { method: 'PATCH', body: payload }) : await api('/activities', { method: 'POST', body: payload });
      toast.success(editing ? 'Activity updated.' : 'Activity logged.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save activity.');
    } finally {
      setSaving(false);
    }
  };

  const isCall = values.type === 'CALL';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Edit activity' : 'Log activity'}
      description="Calls, meetings, emails and follow-ups are tracked on the related records' timelines and count toward lead engagement."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={ACTIVITY_FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Log activity'}
          </Button>
        </>
      }
    >
      <form id={ACTIVITY_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-4">
          <FormGrid>
            <Field label="Activity type" htmlFor="activity-type" required error={errors.type}>
              <Select id="activity-type" value={values.type ?? 'CALL'} onChange={(e) => set('type', e.target.value)}>
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTIVITY_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Title" htmlFor="activity-title" required error={errors.title} className="sm:col-span-2">
              <Input
                id="activity-title"
                value={values.title ?? ''}
                onChange={(e) => set('title', e.target.value)}
                required
                maxLength={150}
                placeholder={isCall ? 'e.g. Discovery call with procurement' : 'e.g. Product walkthrough'}
              />
            </Field>
            <Field label="Assigned to" htmlFor="activity-assignedTo" error={errors.assignedToId}>
              <OwnerSelect id="activity-assignedTo" value={values.assignedToId} onChange={(v) => set('assignedToId', v ?? '')} members={members} placeholder="Unassigned" />
            </Field>
            <Field label="Priority" htmlFor="activity-priority" error={errors.priority}>
              <Select id="activity-priority" value={values.priority ?? 'MEDIUM'} onChange={(e) => set('priority', e.target.value)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Status" htmlFor="activity-status" error={errors.status}>
              <Select id="activity-status" value={values.status ?? 'PENDING'} onChange={(e) => set('status', e.target.value)}>
                {ACTIVITY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {ACTIVITY_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Start time" htmlFor="activity-startAt" error={errors.startAt}>
              <Input id="activity-startAt" type="datetime-local" value={values.startAt ?? ''} onChange={(e) => set('startAt', e.target.value)} />
            </Field>
            <Field label="Due at" htmlFor="activity-dueAt" error={errors.dueAt} hint="Used for overdue tracking and reminders.">
              <Input id="activity-dueAt" type="datetime-local" value={values.dueAt ?? ''} onChange={(e) => set('dueAt', e.target.value)} />
            </Field>
            {values.type === 'CALL' || values.type === 'EMAIL' || values.type === 'MEETING' ? (
              <Field label="Direction" htmlFor="activity-direction" error={errors.direction}>
                <Select id="activity-direction" value={values.direction ?? ''} onChange={(e) => set('direction', e.target.value)}>
                  <option value="">Not set</option>
                  <option value="OUTBOUND">Outbound</option>
                  <option value="INBOUND">Inbound</option>
                </Select>
              </Field>
            ) : null}
            <Field label="Duration (minutes)" htmlFor="activity-duration" error={errors.durationMinutes}>
              <Input
                id="activity-duration"
                type="number"
                min={0}
                max={1440}
                value={values.durationMinutes ?? ''}
                onChange={(e) => set('durationMinutes', e.target.value)}
                placeholder="e.g. 30"
              />
            </Field>
            {isCall ? (
              <Field label="Call result" htmlFor="activity-callResult" error={errors.callResult}>
                <Input id="activity-callResult" value={values.callResult ?? ''} onChange={(e) => set('callResult', e.target.value)} maxLength={80} placeholder="e.g. Connected, Left voicemail" />
              </Field>
            ) : null}
            <Field label="Description" htmlFor="activity-description" error={errors.description} className="sm:col-span-2">
              <Textarea id="activity-description" rows={3} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="What was discussed, next steps, etc." />
            </Field>
          </FormGrid>

          <div>
            <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Related to</h3>
            <FormGrid>
              <RelationFields idPrefix="activity" values={values} set={set} errors={errors} relations={relations} />
            </FormGrid>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export function CompleteActivityModal({
  open,
  onClose,
  activity,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  activity: ActivityRecord | null;
  onDone: () => void;
}) {
  const [outcome, setOutcome] = React.useState('');
  const [durationMinutes, setDurationMinutes] = React.useState('');
  const [callResult, setCallResult] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setOutcome(activity?.outcome ?? '');
    setDurationMinutes(activity?.durationMinutes != null ? String(activity.durationMinutes) : '');
    setCallResult(activity?.callResult ?? '');
    setErrors({});
    setFormError(null);
  }, [open, activity]);

  if (!activity) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    try {
      await api(`/activities/${activity.id}/complete`, {
        method: 'POST',
        body: {
          outcome: outcome.trim() || null,
          durationMinutes: durationMinutes === '' ? null : Number(durationMinutes),
          callResult: callResult.trim() || null,
        },
      });
      toast.success('Activity marked as completed.');
      onDone();
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to complete activity.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Complete activity"
      description={`Record the outcome of “${activity.title}”. It will be added to the related records' timelines.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="complete-activity-form" loading={saving} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
            Mark completed
          </Button>
        </>
      }
    >
      <form id="complete-activity-form" onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-3.5">
          <Field label="Outcome" htmlFor="complete-outcome" error={errors.outcome} hint="What was the result of this activity?">
            <Textarea id="complete-outcome" rows={3} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="e.g. Client is ready for a proposal; send pricing by Friday." />
          </Field>
          <FormGrid>
            <Field label="Duration (minutes)" htmlFor="complete-duration" error={errors.durationMinutes}>
              <Input id="complete-duration" type="number" min={0} max={1440} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
            </Field>
            <Field label="Call result" htmlFor="complete-callResult" error={errors.callResult}>
              <Input id="complete-callResult" value={callResult} onChange={(e) => setCallResult(e.target.value)} maxLength={80} placeholder="e.g. Connected" />
            </Field>
          </FormGrid>
        </div>
      </form>
    </Modal>
  );
}
