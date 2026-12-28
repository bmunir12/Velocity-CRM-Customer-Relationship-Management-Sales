'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlarmClock,
  CalendarCheck2,
  CheckCircle2,
  FileText,
  Mail,
  MoreHorizontal,
  Pencil,
  PhoneCall,
  Plus,
  RotateCcw,
  StickyNote,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, ConfirmDialog, DropdownMenu, SearchInput, Select } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import { ActivityFormModal, CompleteActivityModal, type ActivityRecord } from '@/components/app/activity-forms';
import { PriorityBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDateTime } from '@/lib/client/format';
import { useDebounced, useList } from '@/lib/client/hooks';
import {
  ACTIVITY_STATUS_LABELS,
  ACTIVITY_TYPES,
  ACTIVITY_TYPE_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
} from '@/lib/constants';

interface ActivityRow extends ActivityRecord {
  createdAt: string;
  completedAt: string | null;
  assignedTo?: { id: string; firstName: string; lastName: string; email: string; avatarUrl: string | null } | null;
  lead?: { id: string; firstName: string; lastName: string; leadNumber: string } | null;
  contact?: { id: string; firstName: string; lastName: string } | null;
  company?: { id: string; name: string } | null;
  deal?: { id: string; name: string } | null;
}

const TYPE_ICONS: Record<string, React.ReactNode> = {
  CALL: <PhoneCall className="h-4 w-4" />,
  MEETING: <Users className="h-4 w-4" />,
  EMAIL: <Mail className="h-4 w-4" />,
  TASK: <CalendarCheck2 className="h-4 w-4" />,
  FOLLOW_UP: <AlarmClock className="h-4 w-4" />,
  NOTE: <StickyNote className="h-4 w-4" />,
  OTHER: <FileText className="h-4 w-4" />,
};

const TYPE_TONES: Record<string, string> = {
  CALL: 'bg-info-soft text-info',
  MEETING: 'bg-primary-soft text-primary',
  EMAIL: 'bg-accent-soft text-accent',
  TASK: 'bg-warning-soft text-warning',
  FOLLOW_UP: 'bg-success-soft text-success',
  NOTE: 'bg-surface-3 text-fg-2',
  OTHER: 'bg-surface-3 text-fg-2',
};

function activityStatusTone(status: string): 'success' | 'muted' | 'info' | 'warning' {
  if (status === 'COMPLETED') return 'success';
  if (status === 'CANCELLED') return 'muted';
  if (status === 'IN_PROGRESS') return 'info';
  return 'warning';
}

export default function ActivitiesClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useAuth();
  const { members } = useDirectory();

  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [type, setType] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [assignedToId, setAssignedToId] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [overdue, setOverdue] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ActivityRecord | null>(null);
  const [formDefaults, setFormDefaults] = React.useState<Record<string, any> | undefined>(undefined);
  const [completing, setCompleting] = React.useState<ActivityRow | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<ActivityRow | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormDefaults({
        type: searchParams.get('type') || 'CALL',
        leadId: searchParams.get('leadId') || undefined,
        contactId: searchParams.get('contactId') || undefined,
        companyId: searchParams.get('companyId') || undefined,
        dealId: searchParams.get('dealId') || undefined,
      });
      setFormOpen(true);
      router.replace('/activities');
    }
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, type, status, assignedToId, priority, overdue]);

  const { rows, meta, loading, error, refresh } = useList<ActivityRow>('/activities', {
    q: q.trim() || undefined,
    type: type || undefined,
    status: status || undefined,
    assignedToId: assignedToId || undefined,
    priority: priority || undefined,
    overdue: overdue ? 'true' : undefined,
    page,
    pageSize: 20,
  });

  const typeCounts = (meta.typeCounts as Record<string, number> | undefined) ?? {};
  const activeFilterCount = [type, status, assignedToId, priority, overdue ? 'overdue' : ''].filter(Boolean).length;

  const clearFilters = () => {
    setType('');
    setStatus('');
    setAssignedToId('');
    setPriority('');
    setOverdue(false);
  };

  const openCreate = () => {
    setEditing(null);
    setFormDefaults(undefined);
    setFormOpen(true);
  };

  const openEdit = (row: ActivityRow) => {
    setEditing(row);
    setFormOpen(true);
  };

  const reopen = async (row: ActivityRow) => {
    setBusy(row.id);
    try {
      await api(`/activities/${row.id}/reopen`, { method: 'POST' });
      toast.success('Activity reopened.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(confirmDelete.id);
    try {
      await api(`/activities/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Activity deleted.');
      setConfirmDelete(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const columns = React.useMemo<ColumnDef<ActivityRow, any>[]>(
    () => [
      {
        id: 'type',
        header: 'Type',
        cell: ({ row }) => {
          const t = row.original.type;
          return (
            <span className="inline-flex items-center gap-2">
              <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]', TYPE_TONES[t] ?? 'bg-surface-3 text-fg-2')}>{TYPE_ICONS[t] ?? <FileText className="h-4 w-4" />}</span>
              <span className="whitespace-nowrap text-[13px] font-semibold text-fg-2">{ACTIVITY_TYPE_LABELS[t] ?? t}</span>
            </span>
          );
        },
      },
      {
        id: 'title',
        header: 'Activity',
        cell: ({ row }) => {
          const a = row.original;
          const rels: Array<{ href: string; label: string }> = [];
          if (a.lead) rels.push({ href: `/leads/${a.lead.id}`, label: `${a.lead.firstName} ${a.lead.lastName}` });
          if (a.contact) rels.push({ href: `/contacts/${a.contact.id}`, label: `${a.contact.firstName} ${a.contact.lastName}` });
          if (a.company) rels.push({ href: `/companies/${a.company.id}`, label: a.company.name });
          if (a.deal) rels.push({ href: `/deals/${a.deal.id}`, label: a.deal.name });
          return (
            <div className="min-w-0 max-w-[340px]">
              <p className="truncate font-semibold text-fg">{a.title}</p>
              {a.description ? <p className="truncate text-[12.5px] text-muted">{a.description}</p> : null}
              {rels.length > 0 ? (
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                  {rels.map((r) => (
                    <Link key={r.href} href={r.href} onClick={(e) => e.stopPropagation()} className="truncate font-medium text-primary hover:underline">
                      {r.label}
                    </Link>
                  ))}
                </p>
              ) : (
                <p className="mt-0.5 text-[12px] text-muted">No linked record</p>
              )}
            </div>
          );
        },
      },
      {
        id: 'assignedTo',
        header: 'Assigned to',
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
        id: 'due',
        header: 'Due',
        cell: ({ row }) => {
          const a = row.original;
          const when = a.dueAt || a.startAt;
          const isOverdue = Boolean(a.dueAt && new Date(a.dueAt).getTime() < Date.now() && ['PENDING', 'IN_PROGRESS'].includes(a.status));
          return (
            <div className="whitespace-nowrap">
              <p className={cn('text-[13px]', isOverdue ? 'font-semibold text-danger' : 'text-fg-2')}>{when ? formatDateTime(when) : '—'}</p>
              {isOverdue ? <p className="text-[12px] font-semibold text-danger">Overdue</p> : null}
            </div>
          );
        },
      },
      {
        id: 'priority',
        header: 'Priority',
        cell: ({ row }) => <PriorityBadge priority={row.original.priority} />,
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <Badge tone={activityStatusTone(row.original.status)}>{ACTIVITY_STATUS_LABELS[row.original.status] ?? row.original.status}</Badge>,
      },
      {
        id: 'actions',
        header: '',
        size: 52,
        cell: ({ row }) => {
          const a = row.original;
          return (
            <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${a.title}`}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={[
                  ...(can('activities.update') && ['PENDING', 'IN_PROGRESS'].includes(a.status)
                    ? [{ label: 'Complete activity…', icon: <CheckCircle2 className="h-4 w-4" />, onClick: () => setCompleting(a) }]
                    : []),
                  ...(can('activities.update') && a.status === 'COMPLETED'
                    ? [{ label: 'Reopen activity', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void reopen(a) }]
                    : []),
                  ...(can('activities.update') ? [{ label: 'Edit activity', icon: <Pencil className="h-4 w-4" />, onClick: () => openEdit(a) }] : []),
                  ...(can('activities.delete')
                    ? [{ label: 'Delete activity', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(a) }]
                    : []),
                ]}
              />
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can],
  );

  const openTypeEntries = Object.entries(typeCounts).filter(([, n]) => n > 0);

  return (
    <div>
      <PageHeader
        icon={<PhoneCall className="h-5 w-5" />}
        title="Activities"
        description="Every call, meeting, email and follow-up — logged against the leads, contacts, companies and deals they belong to."
        actions={
          can('activities.create') ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Log activity
            </Button>
          ) : null
        }
      />

      {openTypeEntries.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-surface px-3.5 py-2.5">
          <span className="text-[12px] font-bold uppercase tracking-wide text-muted">Open activities</span>
          {openTypeEntries.map(([t, n]) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setType(type === t ? '' : t);
                setStatus('open');
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-colors',
                type === t ? 'border-primary/40 bg-primary-soft text-primary' : 'border-border bg-surface-2 text-fg-2 hover:border-primary/40 hover:text-primary',
              )}
            >
              {ACTIVITY_TYPE_LABELS[t] ?? t}
              <span className="rounded-full bg-surface px-1.5 text-[12px] tabular-nums text-muted">{n}</span>
            </button>
          ))}
        </div>
      ) : null}

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search title, description, outcome or related record…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)} className="w-[140px]">
            <option value="">All types</option>
            {ACTIVITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACTIVITY_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-[150px]">
            <option value="">All statuses</option>
            <option value="open">Open (pending + in progress)</option>
            {Object.entries(ACTIVITY_STATUS_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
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
          <Select aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="w-[136px]">
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </Select>
          <Button variant={overdue ? 'subtle' : 'ghost'} size="sm" leftIcon={<AlarmClock className="h-4 w-4" />} onClick={() => setOverdue((o) => !o)} aria-pressed={overdue}>
            Overdue only
          </Button>
          {activeFilterCount > 0 ? (
            <Button variant="ghost" size="sm" leftIcon={<X className="h-4 w-4" />} onClick={clearFilters}>
              Clear filters ({activeFilterCount})
            </Button>
          ) : null}
        </div>
      </Card>

      {error && rows.length === 0 ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : (
        <>
          <DataTable<ActivityRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{activeFilterCount > 0 || search ? 'No activities match your filters' : 'No activities yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {activeFilterCount > 0 || search ? 'Try a different search or clear some filters.' : 'Log a call, meeting or email to start building your activity history.'}
                </p>
                {can('activities.create') && !search && activeFilterCount === 0 ? (
                  <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    Log activity
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <ActivityFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        activity={editing}
        defaults={formDefaults}
        onSaved={() => refresh()}
      />

      <CompleteActivityModal open={Boolean(completing)} onClose={() => setCompleting(null)} activity={completing} onDone={() => refresh()} />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={busy === confirmDelete?.id}
        title="Delete this activity?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.title}</span> will be permanently removed from the activity log and related timelines. This cannot be undone.
          </>
        }
        confirmLabel="Delete activity"
      />
    </div>
  );
}
