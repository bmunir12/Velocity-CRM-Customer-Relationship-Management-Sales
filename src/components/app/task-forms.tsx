'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  CalendarClock,
  CheckCircle2,
  CornerDownRight,
  MessageSquare,
  Pencil,
  Repeat,
  RotateCcw,
  Send,
  Trash2,
  UserRound,
} from 'lucide-react';
import { Avatar, Badge, Button, ConfirmDialog, Field, Input, Modal, Select, Skeleton, Textarea } from '@/components/ui';
import { ErrorBlock, useDirectory } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { FormError, FormGrid, OwnerSelect } from '@/components/app/form';
import { RelationFields, useCrmRelations } from '@/components/app/relation-fields';
import { applyApiError } from '@/components/app/crm-forms';
import { PriorityBadge } from '@/components/app/crm-bits';
import { api, errorMessage } from '@/lib/client/api';
import { cn, dateInputValue, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { PRIORITIES, PRIORITY_LABELS, RECURRENCES, RECURRENCE_LABELS, TASK_STATUS_LABELS, TASK_STATUSES } from '@/lib/constants';

export interface TaskRecord {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
  reminderAt: string | null;
  assignedToId: string | null;
  leadId: string | null;
  contactId: string | null;
  companyId: string | null;
  dealId: string | null;
  recurrence: string;
  recurrenceUntil: string | null;
  completedAt?: string | null;
  createdAt?: string;
  comments?: TaskComment[];
  _count?: { comments: number };
  assignedTo?: { id: string; firstName: string; lastName: string; email: string; avatarUrl?: string | null } | null;
  lead?: { id: string; firstName: string; lastName: string; leadNumber?: string } | null;
  contact?: { id: string; firstName: string; lastName: string } | null;
  company?: { id: string; name: string } | null;
  deal?: { id: string; name: string } | null;
}

export interface TaskComment {
  id: string;
  taskId: string;
  userId: string;
  body: string;
  createdAt: string;
  user?: { id: string; firstName: string; lastName: string; email?: string; avatarUrl?: string | null } | null;
}

function toIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function endOfDayIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 17, 0, 0) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function taskStatusTone(status: string): 'muted' | 'info' | 'warning' | 'success' | 'danger' {
  if (status === 'COMPLETED') return 'success';
  if (status === 'IN_PROGRESS') return 'info';
  if (status === 'WAITING') return 'warning';
  if (status === 'CANCELLED') return 'muted';
  return 'muted';
}

export function isTaskOverdue(t: { dueDate: string | null; status: string }): boolean {
  return Boolean(t.dueDate && !['COMPLETED', 'CANCELLED'].includes(t.status) && new Date(t.dueDate).getTime() < Date.now());
}

const TASK_FORM_ID = 'task-form';

export function TaskFormModal({
  open,
  onClose,
  task,
  defaults,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  task?: TaskRecord | null;
  defaults?: Partial<Record<string, any>>;
  onSaved: (saved: any) => void;
}) {
  const editing = Boolean(task?.id);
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
    if (task?.id) {
      setValues({
        title: task.title,
        description: task.description ?? '',
        status: task.status ?? 'NOT_STARTED',
        priority: task.priority ?? 'MEDIUM',
        dueDate: dateInputValue(task.dueDate),
        reminderAt: task.reminderAt ? dateInputValue(task.reminderAt) : '',
        assignedToId: task.assignedToId ?? '',
        leadId: task.leadId ?? '',
        contactId: task.contactId ?? '',
        companyId: task.companyId ?? '',
        dealId: task.dealId ?? '',
        recurrence: task.recurrence ?? 'NONE',
        recurrenceUntil: dateInputValue(task.recurrenceUntil),
      });
    } else {
      setValues({
        title: defaults?.title || '',
        description: '',
        status: 'NOT_STARTED',
        priority: defaults?.priority || 'MEDIUM',
        dueDate: defaults?.dueDate || dateInputValue(new Date()),
        reminderAt: '',
        assignedToId: defaults?.assignedToId ?? me?.user?.id ?? '',
        leadId: defaults?.leadId || '',
        contactId: defaults?.contactId || '',
        companyId: defaults?.companyId || '',
        dealId: defaults?.dealId || '',
        recurrence: defaults?.recurrence || 'NONE',
        recurrenceUntil: '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task]);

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
      title: values.title,
      description: values.description || null,
      status: values.status || 'NOT_STARTED',
      priority: values.priority || 'MEDIUM',
      dueDate: endOfDayIso(values.dueDate || null),
      reminderAt: toIso(values.reminderAt || null),
      assignedToId: values.assignedToId || null,
      leadId: values.leadId || null,
      contactId: values.contactId || null,
      companyId: values.companyId || null,
      dealId: values.dealId || null,
      recurrence: values.recurrence || 'NONE',
      recurrenceUntil: values.recurrence && values.recurrence !== 'NONE' ? endOfDayIso(values.recurrenceUntil || null) : null,
    };
    try {
      const saved = editing ? await api(`/tasks/${task!.id}`, { method: 'PATCH', body: payload }) : await api('/tasks', { method: 'POST', body: payload });
      toast.success(editing ? 'Task updated.' : 'Task created.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save task.');
    } finally {
      setSaving(false);
    }
  };

  const repeating = Boolean(values.recurrence && values.recurrence !== 'NONE');

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Edit task' : 'New task'}
      description="Tasks appear on the list, board and calendar, can be linked to CRM records, and can repeat automatically when completed."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={TASK_FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Create task'}
          </Button>
        </>
      }
    >
      <form id={TASK_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-4">
          <FormGrid>
            <Field label="Title" htmlFor="task-title" required error={errors.title} className="sm:col-span-2">
              <Input id="task-title" value={values.title ?? ''} onChange={(e) => set('title', e.target.value)} required maxLength={150} placeholder="e.g. Send revised proposal" />
            </Field>
            <Field label="Status" htmlFor="task-status" error={errors.status}>
              <Select id="task-status" value={values.status ?? 'NOT_STARTED'} onChange={(e) => set('status', e.target.value)}>
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {TASK_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Priority" htmlFor="task-priority" error={errors.priority}>
              <Select id="task-priority" value={values.priority ?? 'MEDIUM'} onChange={(e) => set('priority', e.target.value)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Assigned to" htmlFor="task-assignee" error={errors.assignedToId}>
              <OwnerSelect id="task-assignee" value={values.assignedToId} onChange={(v) => set('assignedToId', v ?? '')} members={members} placeholder="Unassigned" />
            </Field>
            <Field label="Due date" htmlFor="task-due" error={errors.dueDate}>
              <Input id="task-due" type="date" value={values.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value)} />
            </Field>
            <Field label="Reminder" htmlFor="task-reminder" error={errors.reminderAt} hint="In-app reminder time (optional).">
              <Input id="task-reminder" type="date" value={values.reminderAt ?? ''} onChange={(e) => set('reminderAt', e.target.value)} />
            </Field>
            <Field label="Repeats" htmlFor="task-recurrence" error={errors.recurrence} hint={repeating ? 'The next occurrence is created automatically when this one is completed.' : undefined}>
              <Select id="task-recurrence" value={values.recurrence ?? 'NONE'} onChange={(e) => set('recurrence', e.target.value)}>
                {RECURRENCES.map((r) => (
                  <option key={r} value={r}>
                    {RECURRENCE_LABELS[r]}
                  </option>
                ))}
              </Select>
            </Field>
            {repeating ? (
              <Field label="Repeat until" htmlFor="task-recurrence-until" error={errors.recurrenceUntil} hint="Leave empty to repeat indefinitely.">
                <Input id="task-recurrence-until" type="date" value={values.recurrenceUntil ?? ''} onChange={(e) => set('recurrenceUntil', e.target.value)} min={values.dueDate || undefined} />
              </Field>
            ) : null}
            <Field label="Description" htmlFor="task-description" error={errors.description} className="sm:col-span-2">
              <Textarea id="task-description" rows={3} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="Details, checklist, context…" />
            </Field>
          </FormGrid>

          <div>
            <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Related to</h3>
            <FormGrid>
              <RelationFields idPrefix="task" values={values} set={set} errors={errors} relations={relations} />
            </FormGrid>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** Full task detail: description, relations, comments, complete/reopen/edit/delete. */
export function TaskDetailModal({
  taskId,
  onClose,
  onChanged,
  onEdit,
}: {
  taskId: string | null;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (task: TaskRecord) => void;
}) {
  const { can, me } = useAuth();
  const { data: task, loading, error, refresh, setData } = useApi<TaskRecord>(taskId ? `/tasks/${taskId}` : null, undefined, { enabled: Boolean(taskId) });
  const [comment, setComment] = React.useState('');
  const [posting, setPosting] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deletingComment, setDeletingComment] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (taskId) {
      setComment('');
      setConfirmDelete(false);
    }
  }, [taskId]);

  const toggleComplete = async () => {
    if (!task) return;
    setBusy(true);
    try {
      if (task.status === 'COMPLETED') {
        await api(`/tasks/${task.id}/reopen`, { method: 'POST' });
        toast.success('Task reopened.');
      } else {
        const res = await api<{ nextTaskId?: string | null }>(`/tasks/${task.id}/complete`, { method: 'POST', body: {} });
        toast.success(res?.nextTaskId ? 'Task completed. The next occurrence was scheduled.' : 'Task completed.');
      }
      refresh();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const postComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !comment.trim()) return;
    setPosting(true);
    try {
      const created = await api<TaskComment>(`/tasks/${task.id}/comments`, { method: 'POST', body: { body: comment.trim() } });
      setData((prev) => (prev ? { ...prev, comments: [...(prev.comments ?? []), created] } : prev));
      setComment('');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPosting(false);
    }
  };

  const removeComment = async (commentId: string) => {
    if (!task) return;
    setDeletingComment(commentId);
    try {
      await api(`/tasks/${task.id}/comments/${commentId}`, { method: 'DELETE' });
      setData((prev) => (prev ? { ...prev, comments: (prev.comments ?? []).filter((c) => c.id !== commentId) } : prev));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeletingComment(null);
    }
  };

  const removeTask = async () => {
    if (!task) return;
    setBusy(true);
    try {
      await api(`/tasks/${task.id}`, { method: 'DELETE' });
      toast.success('Task deleted. You can restore it from the Deleted view.');
      setConfirmDelete(false);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const rels: Array<{ href: string; label: string; kind: string }> = [];
  if (task?.lead) rels.push({ href: `/leads/${task.lead.id}`, label: `${task.lead.firstName} ${task.lead.lastName}`, kind: 'Lead' });
  if (task?.contact) rels.push({ href: `/contacts/${task.contact.id}`, label: `${task.contact.firstName} ${task.contact.lastName}`, kind: 'Contact' });
  if (task?.company) rels.push({ href: `/companies/${task.company.id}`, label: task.company.name, kind: 'Company' });
  if (task?.deal) rels.push({ href: `/deals/${task.deal.id}`, label: task.deal.name, kind: 'Deal' });

  const overdue = task ? isTaskOverdue(task) : false;
  const completed = task?.status === 'COMPLETED';

  return (
    <>
      <Modal
        open={Boolean(taskId)}
        onClose={onClose}
        size="lg"
        title={task?.title || 'Task'}
        description={
          task
            ? `Created ${task.createdAt ? relativeTime(task.createdAt) : 'recently'}${task.recurrence && task.recurrence !== 'NONE' ? ` · Repeats ${RECURRENCE_LABELS[task.recurrence]?.toLowerCase()}` : ''}`
            : undefined
        }
        footer={
          task ? (
            <>
              {can('tasks.delete') ? (
                <Button variant="ghost" className="mr-auto !text-danger hover:!bg-danger-soft" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)} disabled={busy}>
                  Delete
                </Button>
              ) : null}
              {can('tasks.update') ? (
                <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(task)} disabled={busy}>
                  Edit task
                </Button>
              ) : null}
              {can('tasks.update') ? (
                <Button
                  onClick={toggleComplete}
                  loading={busy}
                  variant={completed ? 'secondary' : 'primary'}
                  leftIcon={completed ? <RotateCcw className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                >
                  {completed ? 'Reopen task' : 'Mark complete'}
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      >
        {loading && !task ? (
          <div className="space-y-3">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : error && !task ? (
          <ErrorBlock message={error} onRetry={refresh} />
        ) : task ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status] ?? task.status}</Badge>
              <PriorityBadge priority={task.priority} />
              {task.recurrence && task.recurrence !== 'NONE' ? (
                <Badge tone="primary">
                  <Repeat className="mr-1 h-3 w-3" /> {RECURRENCE_LABELS[task.recurrence]}
                  {task.recurrenceUntil ? ` until ${dateInputValue(task.recurrenceUntil)}` : ''}
                </Badge>
              ) : null}
              {overdue ? <Badge tone="danger">Overdue</Badge> : null}
            </div>

            <div className="grid gap-3 rounded-[12px] border border-border bg-surface-2/60 p-3.5 sm:grid-cols-3">
              <div>
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Assignee</p>
                <div className="mt-1.5 flex items-center gap-2">
                  {task.assignedTo ? (
                    <>
                      <Avatar name={`${task.assignedTo.firstName} ${task.assignedTo.lastName}`} src={task.assignedTo.avatarUrl} size="xs" />
                      <span className="truncate text-[13px] font-medium text-fg">{`${task.assignedTo.firstName} ${task.assignedTo.lastName}`.trim()}</span>
                    </>
                  ) : (
                    <>
                      <UserRound className="h-4 w-4 text-muted" />
                      <span className="text-[13px] text-muted">Unassigned</span>
                    </>
                  )}
                </div>
              </div>
              <div>
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Due date</p>
                <p className={cn('mt-1.5 flex items-center gap-1.5 text-[13px] font-medium', overdue ? 'text-danger' : 'text-fg')}>
                  <CalendarClock className="h-4 w-4 shrink-0" />
                  {task.dueDate ? formatDateTime(task.dueDate) : 'No due date'}
                </p>
              </div>
              <div>
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Completed</p>
                <p className="mt-1.5 text-[13px] font-medium text-fg">{task.completedAt ? formatDateTime(task.completedAt) : '—'}</p>
              </div>
            </div>

            {task.description ? (
              <div>
                <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Description</h3>
                <p className="whitespace-pre-wrap rounded-[12px] border border-border bg-surface p-3.5 text-[13.5px] leading-relaxed text-fg-2">{task.description}</p>
              </div>
            ) : null}

            {rels.length > 0 ? (
              <div>
                <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Related to</h3>
                <div className="flex flex-wrap gap-2">
                  {rels.map((r) => (
                    <Link key={r.href} href={r.href} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-fg-2 transition-colors hover:border-primary/40 hover:text-primary">
                      <span className="text-muted">{r.kind}:</span> {r.label}
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Comments */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                <MessageSquare className="h-3.5 w-3.5" /> Comments ({(task.comments ?? []).length})
              </h3>
              <div className="space-y-2.5">
                {(task.comments ?? []).length === 0 ? <p className="rounded-[12px] border border-dashed border-border-strong px-3.5 py-4 text-center text-[12.5px] text-muted">No comments yet. Add context or @mention a teammate below.</p> : null}
                {(task.comments ?? []).map((c) => (
                  <div key={c.id} className="flex items-start gap-2.5 rounded-[12px] border border-border bg-surface p-3">
                    <Avatar name={c.user ? `${c.user.firstName} ${c.user.lastName}` : 'User'} src={c.user?.avatarUrl} size="xs" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[12.5px] font-bold text-fg">{c.user ? `${c.user.firstName} ${c.user.lastName}`.trim() : 'User'}</span>
                        <span className="text-[12px] text-muted" title={formatDateTime(c.createdAt)}>
                          {relativeTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-fg-2">{c.body}</p>
                    </div>
                    {can('tasks.update') && c.userId === me?.user?.id ? (
                      <Button variant="ghost" size="icon-sm" aria-label="Delete comment" onClick={() => void removeComment(c.id)} loading={deletingComment === c.id} className="hover:!bg-danger-soft hover:!text-danger">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>

              {can('tasks.update') ? (
                <form onSubmit={postComment} className="mt-3 flex items-end gap-2">
                  <div className="flex-1">
                    <label htmlFor="task-comment-input" className="sr-only">
                      Add a comment
                    </label>
                    <Textarea id="task-comment-input" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment… use @name to mention a teammate" maxLength={2000} />
                  </div>
                  <Button type="submit" loading={posting} disabled={!comment.trim()} leftIcon={<Send className="h-4 w-4" />}>
                    Post
                  </Button>
                </form>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={removeTask}
        loading={busy}
        title="Delete this task?"
        message={
          <>
            <span className="font-semibold text-fg">{task?.title}</span> will be moved to the deleted list. You can restore it later from the Deleted view.
          </>
        }
        confirmLabel="Delete task"
      />
    </>
  );
}

export function relationIcon() {
  return <CornerDownRight className="h-3.5 w-3.5" />;
}
