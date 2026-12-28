'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { CalendarDays, Clock, MapPin, Pencil, Repeat, Trash2, UserPlus, Users, Video } from 'lucide-react';
import { Avatar, Badge, Button, Checkbox, ConfirmDialog, Field, Input, Modal, Select, Skeleton, Textarea } from '@/components/ui';
import { ErrorBlock, useDirectory } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { FormError, FormGrid } from '@/components/app/form';
import { RelationFields, useCrmRelations } from '@/components/app/relation-fields';
import { applyApiError } from '@/components/app/crm-forms';
import { api, errorMessage } from '@/lib/client/api';
import { cn, dateInputValue, datetimeLocalValue, formatDate, formatDateTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { EVENT_TYPES, EVENT_TYPE_LABELS, RECURRENCES, RECURRENCE_LABELS } from '@/lib/constants';

export interface EventAttendee {
  id: string;
  userId: string | null;
  name: string | null;
  email: string | null;
  status: string;
  user?: { id: string; firstName: string; lastName: string; email?: string; avatarUrl?: string | null } | null;
}

export interface EventRecord {
  id: string;
  title: string;
  description: string | null;
  type: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  location: string | null;
  meetingUrl: string | null;
  recurrence: string;
  recurrenceUntil: string | null;
  notes: string | null;
  outcome: string | null;
  leadId: string | null;
  contactId: string | null;
  companyId: string | null;
  dealId: string | null;
  isRecurring?: boolean;
  owner?: { id: string; firstName: string; lastName: string; avatarUrl?: string | null } | null;
  attendees?: EventAttendee[];
  lead?: { id: string; firstName: string; lastName: string } | null;
  contact?: { id: string; firstName: string; lastName: string } | null;
  company?: { id: string; name: string } | null;
  deal?: { id: string; name: string } | null;
}

export const EVENT_TYPE_STYLES: Record<string, { chip: string; dot: string; bar: string }> = {
  MEETING: { chip: 'bg-primary-soft text-primary border-primary/20', dot: 'bg-primary', bar: 'bg-primary' },
  CALL: { chip: 'bg-info-soft text-info border-info/20', dot: 'bg-info', bar: 'bg-info' },
  FOLLOW_UP: { chip: 'bg-warning-soft text-warning border-warning/20', dot: 'bg-warning', bar: 'bg-warning' },
  TASK: { chip: 'bg-accent-soft text-accent border-accent/20', dot: 'bg-accent', bar: 'bg-accent' },
  OTHER: { chip: 'bg-surface-3 text-fg-2 border-border', dot: 'bg-muted', bar: 'bg-muted' },
};

export function eventTypeStyle(type: string) {
  return EVENT_TYPE_STYLES[type] ?? EVENT_TYPE_STYLES.OTHER;
}

function roundToNextHalfHour(base: Date, dateStr?: string | null, hour?: number | null, minute?: number | null): Date {
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date(base);
  if (Number.isNaN(d.getTime())) return roundToNextHalfHour(base);
  if (hour != null) {
    d.setHours(hour, minute ?? 0, 0, 0);
    return d;
  }
  if (dateStr) {
    d.setHours(9, 0, 0, 0);
    return d;
  }
  d.setMinutes(d.getMinutes() > 30 ? 60 : 30, 0, 0);
  return d;
}

function addMinutes(d: Date, mins: number) {
  return new Date(d.getTime() + mins * 60_000);
}

const EVENT_FORM_ID = 'event-form';

interface ExternalAttendee {
  name: string;
  email: string;
}

export function EventFormModal({
  open,
  onClose,
  event,
  defaults,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  event?: EventRecord | null;
  defaults?: { date?: string; hour?: number | null; minute?: number | null; startAt?: Date };
  onSaved: (saved: any) => void;
}) {
  const editing = Boolean(event?.id);
  const { members } = useDirectory();
  const relations = useCrmRelations(open);
  const [values, setValues] = React.useState<Record<string, any>>({});
  const [memberIds, setMemberIds] = React.useState<string[]>([]);
  const [externals, setExternals] = React.useState<ExternalAttendee[]>([]);
  const [extName, setExtName] = React.useState('');
  const [extEmail, setExtEmail] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setExtName('');
    setExtEmail('');
    if (event?.id) {
      setValues({
        title: event.title,
        type: event.type,
        description: event.description ?? '',
        startAt: datetimeLocalValue(event.startAt),
        endAt: datetimeLocalValue(event.endAt),
        allDay: Boolean(event.allDay),
        location: event.location ?? '',
        meetingUrl: event.meetingUrl ?? '',
        recurrence: event.recurrence ?? 'NONE',
        recurrenceUntil: dateInputValue(event.recurrenceUntil),
        notes: event.notes ?? '',
        outcome: event.outcome ?? '',
        leadId: event.leadId ?? '',
        contactId: event.contactId ?? '',
        companyId: event.companyId ?? '',
        dealId: event.dealId ?? '',
      });
      setMemberIds((event.attendees ?? []).map((a) => a.userId).filter((v): v is string => Boolean(v)));
      setExternals((event.attendees ?? []).filter((a) => !a.userId && (a.name || a.email)).map((a) => ({ name: a.name ?? '', email: a.email ?? '' })));
    } else {
      const start = defaults?.startAt ?? (defaults?.date ? roundToNextHalfHour(new Date(), defaults.date, defaults.hour ?? null, defaults.minute ?? null) : roundToNextHalfHour(new Date()));
      const end = defaults?.date && defaults?.hour == null && defaults?.startAt == null ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), 10, 0, 0) : addMinutes(start, 60);
      setValues({
        title: '',
        type: 'MEETING',
        description: '',
        startAt: datetimeLocalValue(start),
        endAt: datetimeLocalValue(end),
        allDay: false,
        location: '',
        meetingUrl: '',
        recurrence: 'NONE',
        recurrenceUntil: '',
        notes: '',
        outcome: '',
        leadId: '',
        contactId: '',
        companyId: '',
        dealId: '',
      });
      setMemberIds([]);
      setExternals([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const toggleMember = (id: string, checked: boolean) => setMemberIds((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));

  const addExternal = () => {
    const name = extName.trim();
    const email = extEmail.trim();
    if (!name && !email) return;
    setExternals((prev) => [...prev, { name, email }]);
    setExtName('');
    setExtEmail('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const attendees = [...memberIds.map((id) => ({ userId: id })), ...externals.filter((x) => x.name || x.email).map((x) => ({ name: x.name || null, email: x.email || null }))];
    const payload: Record<string, any> = {
      title: values.title,
      type: values.type || 'MEETING',
      description: values.description || null,
      startAt: values.startAt ? new Date(values.startAt).toISOString() : null,
      endAt: values.endAt ? new Date(values.endAt).toISOString() : null,
      allDay: Boolean(values.allDay),
      location: values.location || null,
      meetingUrl: values.meetingUrl || null,
      recurrence: values.recurrence || 'NONE',
      recurrenceUntil: values.recurrence && values.recurrence !== 'NONE' && values.recurrenceUntil ? new Date(`${values.recurrenceUntil}T23:59:59`).toISOString() : null,
      notes: values.notes || null,
      outcome: values.outcome || null,
      leadId: values.leadId || null,
      contactId: values.contactId || null,
      companyId: values.companyId || null,
      dealId: values.dealId || null,
      attendees,
    };
    try {
      const saved = editing ? await api(`/events/${event!.id}`, { method: 'PATCH', body: payload }) : await api('/events', { method: 'POST', body: payload });
      toast.success(editing ? 'Event updated.' : 'Event scheduled.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save event.');
    } finally {
      setSaving(false);
    }
  };

  const recurring = Boolean(values.recurrence && values.recurrence !== 'NONE');

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? 'Edit event' : 'Schedule event'}
      description="Meetings, calls and follow-ups appear on the calendar and on the related records' timelines. Invited teammates receive an in-app notification."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={EVENT_FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Schedule event'}
          </Button>
        </>
      }
    >
      <form id={EVENT_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-4">
          <FormGrid>
            <Field label="Title" htmlFor="event-title" required error={errors.title} className="sm:col-span-2">
              <Input id="event-title" value={values.title ?? ''} onChange={(e) => set('title', e.target.value)} required maxLength={150} placeholder="e.g. Discovery call with Acme Corp" />
            </Field>
            <Field label="Event type" htmlFor="event-type" error={errors.type}>
              <Select id="event-type" value={values.type ?? 'MEETING'} onChange={(e) => set('type', e.target.value)}>
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EVENT_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Repeats" htmlFor="event-recurrence" error={errors.recurrence}>
              <Select id="event-recurrence" value={values.recurrence ?? 'NONE'} onChange={(e) => set('recurrence', e.target.value)}>
                {RECURRENCES.map((r) => (
                  <option key={r} value={r}>
                    {RECURRENCE_LABELS[r]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Starts" htmlFor="event-start" required error={errors.startAt}>
              <Input id="event-start" type="datetime-local" value={values.startAt ?? ''} onChange={(e) => set('startAt', e.target.value)} />
            </Field>
            <Field label="Ends" htmlFor="event-end" required error={errors.endAt}>
              <Input id="event-end" type="datetime-local" value={values.endAt ?? ''} onChange={(e) => set('endAt', e.target.value)} />
            </Field>
            {recurring ? (
              <Field label="Repeat until" htmlFor="event-until" error={errors.recurrenceUntil} hint="Leave empty to repeat indefinitely.">
                <Input id="event-until" type="date" value={values.recurrenceUntil ?? ''} onChange={(e) => set('recurrenceUntil', e.target.value)} min={dateInputValue(values.startAt) || undefined} />
              </Field>
            ) : null}
            <div className="flex items-end pb-1.5">
              <Checkbox checked={Boolean(values.allDay)} onChange={(v) => set('allDay', v)} label="All-day event" />
            </div>
            <Field label="Location" htmlFor="event-location" error={errors.location}>
              <Input id="event-location" value={values.location ?? ''} onChange={(e) => set('location', e.target.value)} maxLength={200} placeholder="Office, address or room" />
            </Field>
            <Field label="Meeting link" htmlFor="event-url" error={errors.meetingUrl}>
              <Input id="event-url" type="url" value={values.meetingUrl ?? ''} onChange={(e) => set('meetingUrl', e.target.value)} maxLength={300} placeholder="https://…" />
            </Field>
            <Field label="Description" htmlFor="event-description" error={errors.description} className="sm:col-span-2">
              <Textarea id="event-description" rows={2} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="Agenda, context, prep notes…" />
            </Field>
            <Field label="Notes" htmlFor="event-notes" error={errors.notes} hint="Optional preparation or follow-up notes.">
              <Textarea id="event-notes" rows={2} value={values.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
            </Field>
            <Field label="Outcome" htmlFor="event-outcome" error={errors.outcome} hint="Fill in after the event has taken place.">
              <Textarea id="event-outcome" rows={2} value={values.outcome ?? ''} onChange={(e) => set('outcome', e.target.value)} placeholder="What happened? Next steps?" />
            </Field>
          </FormGrid>

          <div>
            <h3 className="mb-2.5 flex items-center gap-1.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">
              <Users className="h-3.5 w-3.5" /> Attendees
            </h3>
            <div className="rounded-[12px] border border-border bg-surface-2/50 p-3">
              {members.length === 0 ? (
                <p className="text-[12.5px] text-muted">No teammates available to invite.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {members.map((m) => (
                    <label key={m.id} className={cn('flex cursor-pointer items-center gap-2 rounded-[10px] border px-2.5 py-2 transition-colors', memberIds.includes(m.id) ? 'border-primary/40 bg-primary-soft' : 'border-border bg-surface hover:border-primary/30')}>
                      <input type="checkbox" checked={memberIds.includes(m.id)} onChange={(e) => toggleMember(m.id, e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
                      <Avatar name={`${m.firstName} ${m.lastName}`} src={(m as any).avatarUrl} size="xs" />
                      <span className="truncate text-[12.5px] font-medium text-fg">{`${m.firstName} ${m.lastName}`.trim() || m.email}</span>
                    </label>
                  ))}
                </div>
              )}

              {externals.length > 0 ? (
                <ul className="mt-3 space-y-1.5">
                  {externals.map((x, i) => (
                    <li key={`${x.email}-${i}`} className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-surface px-3 py-1.5 text-[12.5px]">
                      <span className="truncate font-medium text-fg">
                        {x.name || x.email} {x.name && x.email ? <span className="text-muted">· {x.email}</span> : null}
                      </span>
                      <button type="button" onClick={() => setExternals((prev) => prev.filter((_, idx) => idx !== i))} className="text-[12px] font-semibold text-danger hover:underline">
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
                <div className="min-w-[140px] flex-1">
                  <label htmlFor="event-ext-name" className="mb-1 block text-[12px] font-semibold text-fg-2">
                    External guest name
                  </label>
                  <Input id="event-ext-name" value={extName} onChange={(e) => setExtName(e.target.value)} placeholder="e.g. Jane Cooper" className="!h-10" />
                </div>
                <div className="min-w-[160px] flex-1">
                  <label htmlFor="event-ext-email" className="mb-1 block text-[12px] font-semibold text-fg-2">
                    Email
                  </label>
                  <Input id="event-ext-email" type="email" value={extEmail} onChange={(e) => setExtEmail(e.target.value)} placeholder="jane@company.com" className="!h-10" />
                </div>
                <Button type="button" variant="secondary" size="sm" leftIcon={<UserPlus className="h-4 w-4" />} onClick={addExternal} disabled={!extName.trim() && !extEmail.trim()}>
                  Add guest
                </Button>
              </div>
            </div>
          </div>

          <div>
            <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Related to</h3>
            <FormGrid>
              <RelationFields idPrefix="event" values={values} set={set} errors={errors} relations={relations} />
            </FormGrid>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export function EventDetailModal({
  eventId,
  occurrenceStart,
  onClose,
  onChanged,
  onEdit,
}: {
  eventId: string | null;
  occurrenceStart?: string | null;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (event: EventRecord) => void;
}) {
  const { can } = useAuth();
  const { data: event, loading, error, refresh } = useApi<EventRecord>(eventId ? `/events/${eventId}` : null, undefined, { enabled: Boolean(eventId) });
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    setConfirmDelete(false);
  }, [eventId]);

  const remove = async () => {
    if (!event) return;
    setDeleting(true);
    try {
      await api(`/events/${event.id}`, { method: 'DELETE' });
      toast.success('Event deleted.');
      setConfirmDelete(false);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const style = event ? eventTypeStyle(event.type) : EVENT_TYPE_STYLES.OTHER;
  const rels: Array<{ href: string; label: string; kind: string }> = [];
  if (event?.lead) rels.push({ href: `/leads/${event.lead.id}`, label: `${event.lead.firstName} ${event.lead.lastName}`, kind: 'Lead' });
  if (event?.contact) rels.push({ href: `/contacts/${event.contact.id}`, label: `${event.contact.firstName} ${event.contact.lastName}`, kind: 'Contact' });
  if (event?.company) rels.push({ href: `/companies/${event.company.id}`, label: event.company.name, kind: 'Company' });
  if (event?.deal) rels.push({ href: `/deals/${event.deal.id}`, label: event.deal.name, kind: 'Deal' });

  const start = occurrenceStart && event?.isRecurring ? occurrenceStart : event?.startAt;
  const attendeeList = event?.attendees ?? [];

  return (
    <>
      <Modal
        open={Boolean(eventId)}
        onClose={onClose}
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', style.dot)} aria-hidden="true" />
            <span className="truncate">{event?.title ?? 'Event'}</span>
          </span>
        }
        description={event ? `${EVENT_TYPE_LABELS[event.type] ?? event.type}${event.isRecurring ? ' · Recurring occurrence' : ''}` : undefined}
        footer={
          event ? (
            <>
              {can('calendar.delete') ? (
                <Button variant="ghost" className="mr-auto !text-danger hover:!bg-danger-soft" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)} disabled={deleting}>
                  Delete
                </Button>
              ) : null}
              {can('calendar.update') ? (
                <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(event)}>
                  Edit event
                </Button>
              ) : null}
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            </>
          ) : undefined
        }
      >
        {loading && !event ? (
          <div className="space-y-3">
            <Skeleton className="h-6 w-52" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : error && !event ? (
          <ErrorBlock message={error} onRetry={refresh} />
        ) : event ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary">{EVENT_TYPE_LABELS[event.type] ?? event.type}</Badge>
              {event.recurrence && event.recurrence !== 'NONE' ? (
                <Badge tone="info">
                  <Repeat className="mr-1 h-3 w-3" /> {RECURRENCE_LABELS[event.recurrence]}
                  {event.recurrenceUntil ? ` until ${formatDate(event.recurrenceUntil)}` : ''}
                </Badge>
              ) : null}
              {event.allDay ? <Badge tone="muted">All day</Badge> : null}
            </div>

            <div className="grid gap-3 rounded-[12px] border border-border bg-surface-2/60 p-3.5 sm:grid-cols-2">
              <div>
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">When</p>
                <p className="mt-1.5 flex items-start gap-1.5 text-[13px] font-medium text-fg">
                  <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    {event.allDay ? formatDate(start) : formatDateTime(start)}
                    {!event.allDay && event.endAt ? (
                      <>
                        <br />
                        <span className="inline-flex items-center gap-1 text-fg-2">
                          <Clock className="h-3.5 w-3.5" /> to {formatDateTime(occurrenceStart && event.isRecurring ? new Date(new Date(occurrenceStart).getTime() + (new Date(event.endAt).getTime() - new Date(event.startAt).getTime())).toISOString() : event.endAt)}
                        </span>
                      </>
                    ) : null}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Organiser</p>
                <div className="mt-1.5 flex items-center gap-2">
                  {event.owner ? (
                    <>
                      <Avatar name={`${event.owner.firstName} ${event.owner.lastName}`} src={event.owner.avatarUrl} size="xs" />
                      <span className="text-[13px] font-medium text-fg">{`${event.owner.firstName} ${event.owner.lastName}`.trim()}</span>
                    </>
                  ) : (
                    <span className="text-[13px] text-muted">—</span>
                  )}
                </div>
              </div>
              {event.location ? (
                <div>
                  <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Location</p>
                  <p className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-fg">
                    <MapPin className="h-4 w-4 shrink-0 text-muted" /> {event.location}
                  </p>
                </div>
              ) : null}
              {event.meetingUrl ? (
                <div>
                  <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Meeting link</p>
                  <a href={event.meetingUrl} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">
                    <Video className="h-4 w-4 shrink-0" /> Join meeting
                  </a>
                </div>
              ) : null}
            </div>

            {event.description ? (
              <div>
                <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Description</h3>
                <p className="whitespace-pre-wrap rounded-[12px] border border-border bg-surface p-3.5 text-[13.5px] leading-relaxed text-fg-2">{event.description}</p>
              </div>
            ) : null}

            {event.notes || event.outcome ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {event.notes ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Notes</h3>
                    <p className="whitespace-pre-wrap rounded-[12px] border border-border bg-surface p-3 text-[13px] leading-relaxed text-fg-2">{event.notes}</p>
                  </div>
                ) : null}
                {event.outcome ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Outcome</h3>
                    <p className="whitespace-pre-wrap rounded-[12px] border border-success/30 bg-success-soft/50 p-3 text-[13px] leading-relaxed text-fg-2">{event.outcome}</p>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div>
              <h3 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                <Users className="h-3.5 w-3.5" /> Attendees ({attendeeList.length})
              </h3>
              {attendeeList.length === 0 ? (
                <p className="text-[12.5px] text-muted">No attendees invited.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {attendeeList.map((a) => (
                    <li key={a.id} className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-2.5 py-1.5 text-[12.5px]">
                      <Avatar name={a.user ? `${a.user.firstName} ${a.user.lastName}` : a.name || a.email || 'Guest'} src={a.user?.avatarUrl} size="xs" />
                      <span className="font-semibold text-fg">{a.user ? `${a.user.firstName} ${a.user.lastName}`.trim() : a.name || a.email}</span>
                      {a.name && a.email ? <span className="text-muted">· {a.email}</span> : null}
                      {a.userId ? <span className="text-[12px] text-muted">· {a.status === 'ACCEPTED' ? 'Invited' : a.status}</span> : <span className="text-[12px] text-muted">· Guest</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {rels.length > 0 ? (
              <div>
                <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Related to</h3>
                <div className="flex flex-wrap gap-2">
                  {rels.map((r) => (
                    <Link key={r.href} href={r.href} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-fg-2 hover:border-primary/40 hover:text-primary">
                      <span className="text-muted">{r.kind}:</span> {r.label}
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this event?"
        message={
          <>
            <span className="font-semibold text-fg">{event?.title}</span>
            {event?.recurrence && event.recurrence !== 'NONE' ? ' and all of its recurring occurrences' : ''} will be permanently removed from the calendar. This cannot be undone.
          </>
        }
        confirmLabel="Delete event"
      />
    </>
  );
}
