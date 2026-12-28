'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  AlarmClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns3,
  GripVertical,
  LayoutList,
  ListChecks,
  MessageSquare,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, ConfirmDialog, DropdownMenu, SearchInput, Select, Skeleton, Tabs } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import { TaskDetailModal, TaskFormModal, isTaskOverdue, taskStatusTone, type TaskRecord } from '@/components/app/task-forms';
import { PriorityBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, dateInputValue, formatDate, relativeTime } from '@/lib/client/format';
import { useApi, useDebounced, useList } from '@/lib/client/hooks';
import { PRIORITIES, PRIORITY_LABELS, RECURRENCE_LABELS, TASK_STATUS_LABELS, TASK_STATUSES } from '@/lib/constants';

interface TaskRow extends TaskRecord {
  createdAt: string;
  completedAt: string | null;
  createdBy?: { id: string; firstName: string; lastName: string } | null;
  lead?: { id: string; firstName: string; lastName: string; leadNumber: string } | null;
  contact?: { id: string; firstName: string; lastName: string } | null;
  company?: { id: string; name: string } | null;
  deal?: { id: string; name: string } | null;
}

interface TaskMeta {
  page?: number;
  totalPages?: number;
  total?: number;
  pageSize?: number;
  summary?: { all: number; overdue: number; dueToday: number; completed: number };
}

const BOARD_COLUMNS: Array<{ status: string; dot: string; head: string }> = [
  { status: 'NOT_STARTED', dot: 'bg-slate-400', head: 'bg-surface-2/70' },
  { status: 'IN_PROGRESS', dot: 'bg-info', head: 'bg-info-soft/40' },
  { status: 'WAITING', dot: 'bg-warning', head: 'bg-warning-soft/40' },
  { status: 'COMPLETED', dot: 'bg-success', head: 'bg-success-soft/40' },
  { status: 'CANCELLED', dot: 'bg-muted', head: 'bg-surface-3/60' },
];

function relationChips(t: TaskRow): Array<{ href: string; label: string }> {
  const out: Array<{ href: string; label: string }> = [];
  if (t.lead) out.push({ href: `/leads/${t.lead.id}`, label: `${t.lead.firstName} ${t.lead.lastName}` });
  if (t.contact) out.push({ href: `/contacts/${t.contact.id}`, label: `${t.contact.firstName} ${t.contact.lastName}` });
  if (t.company) out.push({ href: `/companies/${t.company.id}`, label: t.company.name });
  if (t.deal) out.push({ href: `/deals/${t.deal.id}`, label: t.deal.name });
  return out;
}

function TaskCardBody({ task, overlay }: { task: TaskRow; overlay?: boolean }) {
  const overdue = isTaskOverdue(task);
  const rels = relationChips(task);
  return (
    <div className={cn('rounded-[12px] border border-border bg-surface p-3 shadow-[0_1px_2px_rgba(16,23,42,0.06)]', overlay ? 'rotate-1 border-primary/50 shadow-xl' : 'hover:border-primary/40')}>
      <div className="flex items-start gap-2">
        {task.status === 'COMPLETED' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />}
        <p className={cn('min-w-0 flex-1 text-[13px] font-bold leading-snug', task.status === 'COMPLETED' ? 'text-muted line-through' : 'text-fg')}>{task.title}</p>
      </div>
      {task.description ? <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-muted">{task.description}</p> : null}
      {rels.length > 0 ? (
        <p className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[12px]">
          {rels.map((r) => (
            <Link key={r.href} href={r.href} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} className="truncate font-semibold text-primary hover:underline">
              {r.label}
            </Link>
          ))}
        </p>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
        <span className={cn('inline-flex items-center gap-1 text-[12px] font-medium', overdue ? 'text-danger' : 'text-muted')}>
          <AlarmClock className="h-3 w-3" aria-hidden="true" />
          {task.dueDate ? formatDate(task.dueDate) : 'No due date'}
        </span>
        <span className="flex items-center gap-1.5">
          {task.recurrence && task.recurrence !== 'NONE' ? <Repeat className="h-3 w-3 text-primary" aria-label={`Repeats ${RECURRENCE_LABELS[task.recurrence]}`} /> : null}
          {(task._count?.comments ?? 0) > 0 ? (
            <span className="inline-flex items-center gap-0.5 text-[12px] text-muted">
              <MessageSquare className="h-3 w-3" /> {task._count?.comments}
            </span>
          ) : null}
          <PriorityBadge priority={task.priority} />
          {task.assignedTo ? (
            <span title={`${task.assignedTo.firstName} ${task.assignedTo.lastName}`}>
              <Avatar name={`${task.assignedTo.firstName} ${task.assignedTo.lastName}`} src={task.assignedTo.avatarUrl} size="xs" />
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function DraggableTask({ task, canDrag, onOpen }: { task: TaskRow; canDrag: boolean; onOpen: (t: TaskRow) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id, disabled: !canDrag, data: { task } });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      {...listeners}
      {...attributes}
      onClick={() => onOpen(task)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isDragging) onOpen(task);
      }}
      className={cn('touch-none rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-primary', canDrag ? (isDragging ? 'cursor-grabbing opacity-40' : 'cursor-grab') : 'cursor-pointer', isDragging && 'opacity-40')}
    >
      <TaskCardBody task={task} />
    </div>
  );
}

function BoardColumn({
  status,
  tasks,
  currency: _currency,
  canDrag,
  dragging,
  canCreate,
  onAdd,
  onOpen,
}: {
  status: string;
  tasks: TaskRow[];
  currency: string;
  canDrag: boolean;
  dragging: boolean;
  canCreate: boolean;
  onAdd: (status: string) => void;
  onOpen: (t: TaskRow) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const col = BOARD_COLUMNS.find((c) => c.status === status)!;
  const overdue = tasks.filter(isTaskOverdue).length;
  return (
    <section ref={setNodeRef} aria-label={`${TASK_STATUS_LABELS[status]} — ${tasks.length} tasks`} className={cn('flex w-[290px] shrink-0 flex-col overflow-hidden rounded-[16px] border bg-surface-2/40', isOver && dragging ? 'border-primary bg-primary-soft/40' : 'border-border')}>
      <div className={cn('flex shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 py-3', col.head)}>
        <h3 className="flex items-center gap-2 text-[13px] font-bold text-fg">
          <span className={cn('h-2.5 w-2.5 rounded-full', col.dot)} aria-hidden="true" />
          {TASK_STATUS_LABELS[status]}
        </h3>
        <span className="flex items-center gap-1.5">
          {overdue > 0 && status !== 'COMPLETED' && status !== 'CANCELLED' ? <Badge tone="danger">{overdue} overdue</Badge> : null}
          <span className="rounded-full bg-surface px-2 py-0.5 text-[12px] font-bold tabular-nums text-fg-2">{tasks.length}</span>
        </span>
      </div>
      <div className="vc-scroll flex max-h-[calc(100vh-330px)] min-h-[140px] flex-1 flex-col gap-2.5 overflow-y-auto p-2.5">
        {tasks.length === 0 ? (
          <div className={cn('flex flex-1 items-center justify-center rounded-[12px] border border-dashed px-3 py-8 text-center text-[12.5px]', isOver && dragging ? 'border-primary text-primary' : 'border-border-strong text-muted')}>
            {isOver && dragging ? `Drop to mark ${TASK_STATUS_LABELS[status]}` : 'No tasks here'}
          </div>
        ) : (
          tasks.map((t) => <DraggableTask key={t.id} task={t} canDrag={canDrag} onOpen={onOpen} />)
        )}
      </div>
      {canCreate ? (
        <div className="shrink-0 border-t border-border bg-surface/60 p-2">
          <button type="button" onClick={() => onAdd(status)} className="flex h-9 w-full items-center justify-center gap-1.5 rounded-[9px] text-[12.5px] font-semibold text-muted transition-colors hover:bg-primary-soft hover:text-primary">
            <Plus className="h-3.5 w-3.5" /> Add task
          </button>
        </div>
      ) : null}
    </section>
  );
}

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function TasksCalendarView({ tasks, loading, month, onMonth, onOpen, canCreate, onAdd }: { tasks: TaskRow[]; loading: boolean; month: Date; onMonth: (d: Date) => void; onOpen: (t: TaskRow) => void; canCreate: boolean; onAdd: (date: Date) => void }) {
  const first = startOfMonth(month);
  const gridStart = new Date(first);
  gridStart.setDate(1 - first.getDay());
  const days: Date[] = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    return d;
  });
  const todayKey = dateInputValue(new Date());
  const monthKey = `${first.getFullYear()}-${first.getMonth()}`;

  const byDay = React.useMemo(() => {
    const map = new Map<string, TaskRow[]>();
    for (const t of tasks) {
      if (!t.dueDate) continue;
      const key = dateInputValue(t.dueDate);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    }
    return map;
  }, [tasks]);

  const undated = tasks.filter((t) => !t.dueDate);

  const label = first.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="icon-sm" aria-label="Previous month" onClick={() => onMonth(new Date(first.getFullYear(), first.getMonth() - 1, 1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <h3 className="min-w-[150px] text-center text-[15px] font-bold text-fg">{label}</h3>
          <Button variant="secondary" size="icon-sm" aria-label="Next month" onClick={() => onMonth(new Date(first.getFullYear(), first.getMonth() + 1, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onMonth(new Date())}>
            Today
          </Button>
        </div>
        <p className="text-[12px] text-muted">Tasks placed by due date. Click a task to open it, or use + on a day to add one.</p>
      </div>

      {loading ? (
        <Skeleton className="h-[560px] w-full rounded-[16px]" />
      ) : (
        <Card className="overflow-hidden">
          <div className="grid grid-cols-7 border-b border-border bg-surface-2/60">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="px-2 py-2 text-center text-[12px] font-bold uppercase tracking-wide text-muted">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const key = dateInputValue(d);
              const inMonth = `${d.getFullYear()}-${d.getMonth()}` === monthKey;
              const isToday = key === todayKey;
              const list = byDay.get(key) ?? [];
              return (
                <div key={key} className={cn('group relative min-h-[104px] border-b border-r border-border p-1.5 sm:min-h-[118px]', !inMonth && 'bg-surface-2/50')}>
                  <div className="mb-1 flex items-center justify-between">
                    <span
                      className={cn(
                        'flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-bold tabular-nums',
                        isToday ? 'bg-primary text-white' : inMonth ? 'text-fg' : 'text-muted',
                      )}
                    >
                      {d.getDate()}
                    </span>
                    {canCreate ? (
                      <button
                        type="button"
                        onClick={() => onAdd(d)}
                        aria-label={`Add task due ${formatDate(d)}`}
                        className="flex h-5 w-5 items-center justify-center rounded-md text-muted opacity-0 transition-opacity hover:bg-primary-soft hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    {list.slice(0, 3).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onOpen(t)}
                        className={cn(
                          'block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[12px] font-semibold transition-colors',
                          t.status === 'COMPLETED'
                            ? 'bg-success-soft text-success line-through'
                            : isTaskOverdue(t)
                              ? 'bg-danger-soft text-danger hover:bg-danger/20'
                              : 'bg-primary-soft text-primary hover:bg-primary/20',
                        )}
                        title={t.title}
                      >
                        {t.title}
                      </button>
                    ))}
                    {list.length > 3 ? <p className="px-1.5 text-[12px] font-semibold text-muted">+{list.length - 3} more</p> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {undated.length > 0 ? (
        <Card className="mt-4 p-4">
          <h3 className="mb-2 text-[13px] font-bold text-fg">Tasks without a due date ({undated.length})</h3>
          <div className="flex flex-wrap gap-2">
            {undated.map((t) => (
              <button key={t.id} type="button" onClick={() => onOpen(t)} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-[12.5px] font-semibold text-fg-2 hover:border-primary/40 hover:text-primary">
                <Circle className="h-3 w-3 text-muted" /> {t.title}
              </button>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

export default function TasksClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can, me } = useAuth();
  const { members } = useDirectory();

  const [view, setView] = React.useState(searchParams.get('view') === 'board' ? 'board' : searchParams.get('view') === 'calendar' ? 'calendar' : 'list');
  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [status, setStatus] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [assignedToId, setAssignedToId] = React.useState('');
  const [due, setDue] = React.useState('');
  const [deletedView, setDeletedView] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const linkFilters = React.useMemo(
    () => ({
      leadId: searchParams.get('leadId') || undefined,
      contactId: searchParams.get('contactId') || undefined,
      companyId: searchParams.get('companyId') || undefined,
      dealId: searchParams.get('dealId') || undefined,
    }),
    [searchParams],
  );
  const linkFilterEntries = Object.entries(linkFilters).filter(([, v]) => Boolean(v)) as Array<[string, string]>;

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<TaskRecord | null>(null);
  const [formDefaults, setFormDefaults] = React.useState<Partial<Record<string, any>> | undefined>(undefined);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<TaskRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [month, setMonth] = React.useState(() => startOfMonth(new Date()));

  // Quick-create / deep-link handling
  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormDefaults({
        leadId: searchParams.get('leadId') || undefined,
        contactId: searchParams.get('contactId') || undefined,
        companyId: searchParams.get('companyId') || undefined,
        dealId: searchParams.get('dealId') || undefined,
        priority: searchParams.get('priority') || undefined,
        dueDate: searchParams.get('dueDate') || undefined,
      });
      setFormOpen(true);
      router.replace('/tasks');
    } else if (searchParams.get('task')) {
      setDetailId(searchParams.get('task'));
      router.replace('/tasks');
    }
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, status, priority, assignedToId, due, deletedView, linkFilters]);

  React.useEffect(() => {
    setSelected(new Set());
  }, [q, status, priority, assignedToId, due, deletedView, linkFilters, page]);

  const query = React.useMemo(
    () => ({
      q: q.trim() || undefined,
      status: status || undefined,
      priority: priority || undefined,
      assignedToId: assignedToId || undefined,
      due: due === 'today' ? 'today' : undefined,
      overdue: due === '__overdue' ? 'true' : undefined,
      deleted: deletedView ? 'only' : undefined,
      ...linkFilters,
    }),
    [q, status, priority, assignedToId, due, deletedView, linkFilters],
  );

  const listRes = useList<TaskRow>('/tasks', { ...query, page, pageSize: 20 });
  const allRes = useApi<TaskRow[]>('/tasks', { ...query, pageSize: 100, sortBy: 'dueDate', sortDir: 'asc' }, { enabled: view !== 'list' });
  const summary = (listRes.meta as TaskMeta | null)?.summary;

  const refreshAll = () => {
    listRes.refresh();
    allRes.refresh();
  };

  const clearFilters = () => {
    setStatus('');
    setPriority('');
    setAssignedToId('');
    setDue('');
  };
  const activeFilterCount = [status, priority, assignedToId, due].filter(Boolean).length;

  const clearLinkFilters = () => {
    const params = new URLSearchParams(searchParams.toString());
    ['leadId', 'contactId', 'companyId', 'dealId'].forEach((k) => params.delete(k));
    const next = params.toString();
    router.replace(next ? `/tasks?${next}` : '/tasks');
  };

  const openCreate = (overrides?: Partial<Record<string, any>>) => {
    setEditing(null);
    setFormDefaults({ ...linkFilters, ...(overrides ?? {}) });
    setFormOpen(true);
  };

  const openEdit = (t: TaskRow | TaskRecord) => {
    setEditing(t);
    setFormOpen(true);
  };

  const openDetail = (t: TaskRow) => setDetailId(t.id);

  const quickComplete = async (t: TaskRow) => {
    try {
      if (t.status === 'COMPLETED') {
        await api(`/tasks/${t.id}/reopen`, { method: 'POST' });
        toast.success('Task reopened.');
      } else {
        const res = await api<{ nextTaskId?: string | null }>(`/tasks/${t.id}/complete`, { method: 'POST', body: {} });
        toast.success(res?.nextTaskId ? 'Task completed. The next occurrence was scheduled.' : 'Task completed.');
      }
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const removeTask = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api(`/tasks/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Task deleted. You can restore it from the Deleted view.');
      setConfirmDelete(null);
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const bulk = async (payload: { action: 'complete' | 'delete' | 'restore' | 'assign'; ownerId?: string | null }) => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await api<{ affected: number; skipped: number }>('/tasks/bulk', { method: 'POST', body: { ids, ...payload } });
      toast.success(`${res.affected} task${res.affected === 1 ? '' : 's'} updated${res.skipped ? ` · ${res.skipped} skipped` : ''}.`);
      setSelected(new Set());
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  // ---- Board drag/drop ----
  const [activeTask, setActiveTask] = React.useState<TaskRow | null>(null);
  const boardTasks = React.useMemo(() => allRes.data ?? [], [allRes.data]);
  const [localStatuses, setLocalStatuses] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    setLocalStatuses({});
  }, [allRes.data]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const onDragStart = (e: DragStartEvent) => {
    const t = (e.active.data.current as { task?: TaskRow } | undefined)?.task ?? null;
    setActiveTask(t);
  };

  const columns = React.useMemo<ColumnDef<TaskRow, any>[]>(
    () => [
      {
        id: 'done',
        header: '',
        size: 44,
        cell: ({ row }) => {
          const t = row.original;
          const done = t.status === 'COMPLETED';
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (can('tasks.update')) void quickComplete(t);
              }}
              disabled={!can('tasks.update')}
              aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
              aria-pressed={done}
              className={cn(
                'flex h-7 w-7 items-center justify-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default',
                done ? 'border-success bg-success text-white' : 'border-border-strong text-transparent hover:border-success hover:text-success',
              )}
            >
              <CheckCircle2 className="h-4 w-4" />
            </button>
          );
        },
      },
      {
        id: 'title',
        header: 'Task',
        cell: ({ row }) => {
          const t = row.original;
          const rels = relationChips(t);
          return (
            <div className="min-w-0 max-w-[380px]">
              <p className={cn('truncate font-semibold', t.status === 'COMPLETED' ? 'text-muted line-through' : 'text-fg')}>{t.title}</p>
              {t.description ? <p className="truncate text-[12.5px] text-muted">{t.description}</p> : null}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                {rels.map((r) => (
                  <Link key={r.href} href={r.href} onClick={(e) => e.stopPropagation()} className="truncate font-medium text-primary hover:underline">
                    {r.label}
                  </Link>
                ))}
                {t.recurrence && t.recurrence !== 'NONE' ? (
                  <span className="inline-flex items-center gap-1 text-muted">
                    <Repeat className="h-3 w-3" /> {RECURRENCE_LABELS[t.recurrence]}
                  </span>
                ) : null}
                {(t._count?.comments ?? 0) > 0 ? (
                  <span className="inline-flex items-center gap-1 text-muted">
                    <MessageSquare className="h-3 w-3" /> {t._count?.comments}
                  </span>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        id: 'assignedTo',
        header: 'Assignee',
        cell: ({ row }) => {
          const u = row.original.assignedTo;
          if (!u) return <span className="text-muted">Unassigned</span>;
          return (
            <span className="inline-flex items-center gap-2">
              <Avatar name={`${u.firstName} ${u.lastName}`} src={u.avatarUrl} size="xs" />
              <span className="truncate text-[13px]">{`${u.firstName} ${u.lastName}`.trim()}</span>
            </span>
          );
        },
      },
      {
        id: 'dueDate',
        header: 'Due',
        cell: ({ row }) => {
          const t = row.original;
          const overdue = isTaskOverdue(t);
          return (
            <div className="whitespace-nowrap">
              <p className={cn('text-[13px]', overdue ? 'font-semibold text-danger' : 'text-fg-2')}>{t.dueDate ? formatDate(t.dueDate) : '—'}</p>
              {overdue ? <p className="text-[12px] font-semibold text-danger">Overdue</p> : t.dueDate && !['COMPLETED', 'CANCELLED'].includes(t.status) ? <p className="text-[12px] text-muted">{relativeTime(t.dueDate)}</p> : null}
            </div>
          );
        },
      },
      { id: 'priority', header: 'Priority', cell: ({ row }) => <PriorityBadge priority={row.original.priority} /> },
      { id: 'status', header: 'Status', cell: ({ row }) => <Badge tone={taskStatusTone(row.original.status)}>{TASK_STATUS_LABELS[row.original.status] ?? row.original.status}</Badge> },
      {
        id: 'actions',
        header: '',
        size: 52,
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${t.title}`}>
                    <GripVertical className="h-4 w-4 rotate-90" />
                  </Button>
                }
                items={
                  deletedView
                    ? [
                        { label: 'Restore task', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void bulkOne(t.id, 'restore') },
                      ]
                    : [
                        ...(can('tasks.update') ? [{ label: t.status === 'COMPLETED' ? 'Reopen task' : 'Mark complete', icon: t.status === 'COMPLETED' ? <RotateCcw className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />, onClick: () => void quickComplete(t) }] : []),
                        ...(can('tasks.update') ? [{ label: 'Edit task', icon: <GripVertical className="h-4 w-4 rotate-90" />, onClick: () => openEdit(t) }] : []),
                        ...(can('tasks.delete') ? [{ label: 'Delete task', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(t) }] : []),
                      ]
                }
              />
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can, deletedView],
  );

  const bulkOne = async (id: string, action: 'restore' | 'delete') => {
    try {
      if (action === 'restore') await api(`/tasks/${id}/restore`, { method: 'POST' });
      else await api(`/tasks/${id}`, { method: 'DELETE' });
      toast.success(action === 'restore' ? 'Task restored.' : 'Task deleted.');
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const selectedIds = selected;
  const toggleRow = (id: string, checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleAll = (checked: boolean) => setSelected(checked ? new Set(listRes.rows.map((r) => r.id)) : new Set());

  const boardData = React.useMemo(() => {
    const map = new Map<string, TaskRow[]>();
    for (const s of TASK_STATUSES) map.set(s, []);
    for (const t of boardTasks) {
      const st = localStatuses[t.id] ?? t.status;
      if (!map.has(st)) map.set(st, []);
      map.get(st)!.push(t);
    }
    return map;
  }, [boardTasks, localStatuses]);

  const canCreate = can('tasks.create');

  return (
    <div>
      <PageHeader
        icon={<ListChecks className="h-5 w-5" />}
        title="Tasks"
        description="Plan and track follow-ups across your pipeline. Switch between list, board and calendar views, link tasks to records, and let recurring tasks renew themselves when completed."
        actions={
          canCreate ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => openCreate()}>
              New task
            </Button>
          ) : null
        }
      />

      {/* Summary strip */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'All tasks', value: summary?.all, tone: 'bg-primary-soft text-primary', icon: <LayoutList className="h-4 w-4" /> },
          { label: 'Due today', value: summary?.dueToday, tone: 'bg-info-soft text-info', icon: <CalendarDays className="h-4 w-4" /> },
          { label: 'Overdue', value: summary?.overdue, tone: 'bg-danger-soft text-danger', icon: <AlarmClock className="h-4 w-4" /> },
          { label: 'Completed', value: summary?.completed, tone: 'bg-success-soft text-success', icon: <CheckCircle2 className="h-4 w-4" /> },
        ].map((s) => (
          <div key={s.label} className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
            <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]', s.tone)}>{s.icon}</span>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-muted">{s.label}</p>
              {listRes.loading && !summary ? <Skeleton className="mt-1 h-5 w-12" /> : <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">{s.value ?? 0}</p>}
            </div>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          ariaLabel="Task views"
          value={view}
          onChange={(v) => {
            setView(v);
            const params = new URLSearchParams(searchParams.toString());
            if (v === 'list') params.delete('view');
            else params.set('view', v);
            const next = params.toString();
            router.replace(next ? `/tasks?${next}` : '/tasks', { scroll: false });
          }}
          items={[
            { value: 'list', label: 'List', icon: <LayoutList className="h-4 w-4" /> },
            { value: 'board', label: 'Board', icon: <Columns3 className="h-4 w-4" /> },
            { value: 'calendar', label: 'Calendar', icon: <CalendarDays className="h-4 w-4" /> },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          {!deletedView ? (
            <Button
              variant={assignedToId === 'me' ? 'subtle' : 'ghost'}
              size="sm"
              leftIcon={<UserRound className="h-4 w-4" />}
              onClick={() => setAssignedToId((v) => (v === 'me' ? '' : 'me'))}
              aria-pressed={assignedToId === 'me'}
            >
              My tasks
            </Button>
          ) : null}
          <Button variant={deletedView ? 'subtle' : 'ghost'} size="sm" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setDeletedView((d) => !d)} aria-pressed={deletedView}>
            {deletedView ? 'Deleted tasks' : 'Deleted'}
          </Button>
          {me?.user ? null : null}
        </div>
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search tasks by title or description…" className="min-w-[200px] flex-1" />
          <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-[150px]">
            <option value="">All statuses</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TASK_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="w-[132px]">
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by assignee" value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)} className="w-[160px]">
            <option value="">All assignees</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by due date" value={due} onChange={(e) => setDue(e.target.value)} className="w-[132px]">
            <option value="">Any due date</option>
            <option value="today">Due today</option>
          </Select>
          <Button variant={due === '__overdue' ? 'subtle' : 'ghost'} size="sm" leftIcon={<AlarmClock className="h-4 w-4" />} onClick={() => setDue((d) => (d === '__overdue' ? '' : '__overdue'))} aria-pressed={due === '__overdue'}>
            Overdue
          </Button>
          {activeFilterCount > 0 ? (
            <Button variant="ghost" size="sm" leftIcon={<X className="h-4 w-4" />} onClick={clearFilters}>
              Clear ({activeFilterCount})
            </Button>
          ) : null}
        </div>
        {linkFilterEntries.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border pt-2.5 text-[12.5px]">
            <span className="font-semibold text-muted">Filtered to a related record:</span>
            <Link href="/tasks" onClick={(e) => { e.preventDefault(); clearLinkFilters(); }} className="font-semibold text-primary hover:underline">
              Show all tasks
            </Link>
          </div>
        ) : null}
      </Card>

      {/* Build the effective query: overdue toggle maps to the API's overdue=true, due=today maps to due=today */}
      {view === 'list' ? (
        <>
          {selected.size > 0 ? (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-[12px] border border-primary/30 bg-primary-soft/60 px-3.5 py-2.5">
              <span className="text-[13px] font-bold text-primary">{selected.size} selected</span>
              {!deletedView && can('tasks.update') ? (
                <>
                  <Button size="sm" variant="secondary" leftIcon={<CheckCircle2 className="h-4 w-4" />} loading={bulkBusy} onClick={() => void bulk({ action: 'complete' })}>
                    Mark complete
                  </Button>
                  <Select
                    aria-label="Assign selected tasks to"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) void bulk({ action: 'assign', ownerId: e.target.value === 'unassigned' ? null : e.target.value });
                    }}
                    className="h-9 w-[170px] text-[12.5px]"
                    disabled={bulkBusy}
                  >
                    <option value="">Assign to…</option>
                    <option value="unassigned">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {`${m.firstName} ${m.lastName}`.trim() || m.email}
                      </option>
                    ))}
                  </Select>
                </>
              ) : null}
              {deletedView ? (
                <Button size="sm" variant="secondary" leftIcon={<RotateCcw className="h-4 w-4" />} loading={bulkBusy} onClick={() => void bulk({ action: 'restore' })}>
                  Restore
                </Button>
              ) : can('tasks.delete') ? (
                <Button size="sm" variant="secondary" className="!text-danger hover:!bg-danger-soft" leftIcon={<Trash2 className="h-4 w-4" />} loading={bulkBusy} onClick={() => void bulk({ action: 'delete' })}>
                  Delete
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Clear selection
              </Button>
            </div>
          ) : null}

          <DataTable<TaskRow>
            columns={columns}
            data={listRes.rows}
            loading={listRes.loading}
            error={listRes.error && listRes.rows.length === 0 ? listRes.error : null}
            onRetry={listRes.refresh}
            getRowId={(r) => r.id}
            onRowClick={(r) => setDetailId(r.id)}
            selectedIds={selectedIds}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{deletedView ? 'No deleted tasks' : activeFilterCount > 0 || search || linkFilterEntries.length > 0 ? 'No tasks match your filters' : 'No tasks yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {deletedView ? 'Deleted tasks will appear here and can be restored.' : activeFilterCount > 0 || search || linkFilterEntries.length > 0 ? 'Try a different search or clear some filters.' : 'Create your first task to start tracking follow-ups.'}
                </p>
                {canCreate && !deletedView && activeFilterCount === 0 && !search && linkFilterEntries.length === 0 ? (
                  <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={() => openCreate()}>
                    New task
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={listRes.meta} onPage={setPage} className="mt-4" />
        </>
      ) : view === 'board' ? (
        allRes.error && boardTasks.length === 0 ? (
          <Card>
            <ErrorBlock message={allRes.error} onRetry={allRes.refresh} />
          </Card>
        ) : allRes.loading && boardTasks.length === 0 ? (
          <div className="flex gap-3.5 overflow-hidden">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[420px] w-[290px] shrink-0 rounded-[16px]" />
            ))}
          </div>
        ) : (
          <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={handleDrop} onDragCancel={() => setActiveTask(null)}>
            <div className="vc-scroll flex items-start gap-3.5 overflow-x-auto pb-3">
              {BOARD_COLUMNS.map((c) => (
                <BoardColumn
                  key={c.status}
                  status={c.status}
                  tasks={boardData.get(c.status) ?? []}
                  currency=""
                  canDrag={can('tasks.update')}
                  dragging={Boolean(activeTask)}
                  canCreate={canCreate}
                  onAdd={(st) => openCreate({ status: st, dueDate: dateInputValue(new Date()) })}
                  onOpen={openDetail}
                />
              ))}
            </div>
            <DragOverlay dropAnimation={null}>{activeTask ? <div className="w-[290px]"><TaskCardBody task={activeTask} overlay /></div> : null}</DragOverlay>
          </DndContext>
        )
      ) : (
        <TasksCalendarView
          tasks={boardTasks}
          loading={allRes.loading}
          month={month}
          onMonth={setMonth}
          onOpen={openDetail}
          canCreate={canCreate}
          onAdd={(d) => openCreate({ dueDate: dateInputValue(d) })}
        />
      )}

      {/* Modals */}
      <TaskFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        task={editing}
        defaults={formDefaults}
        onSaved={(saved) => {
          refreshAll();
          if (saved?.id) setDetailId(null);
        }}
      />

      <TaskDetailModal
        taskId={detailId}
        onClose={() => setDetailId(null)}
        onChanged={refreshAll}
        onEdit={(t) => {
          setDetailId(null);
          openEdit(t);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeTask}
        loading={deleting}
        title="Delete this task?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.title}</span> will be moved to the deleted list. You can restore it later from the Deleted view.
          </>
        }
        confirmLabel="Delete task"
      />
    </div>
  );

  function handleDrop(e: DragEndEvent) {
    setActiveTask(null);
    const t = (e.active.data.current as { task?: TaskRow } | undefined)?.task;
    const target = e.over?.id ? String(e.over.id) : null;
    if (!t || !target || target === t.status) return;
    if (!can('tasks.update')) return;
    setLocalStatuses((prev) => ({ ...prev, [t.id]: target }));
    void (async () => {
      try {
        await api(`/tasks/${t.id}`, { method: 'PATCH', body: { status: target, ...(target === 'COMPLETED' ? {} : { completedAt: null }) } });
        toast.success(`“${t.title}” moved to ${TASK_STATUS_LABELS[target]}.`);
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        refreshAll();
      }
    })();
  }
}
