'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  GitBranch,
  History,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trash2,
  Workflow,
  XCircle,
  Zap,
} from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, DropdownMenu, EmptyState, Modal, SearchInput, Select, Skeleton, Switch } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import {
  AutomationFormModal,
  actionLabel,
  describeAction,
  describeRule,
  triggerEntity,
  triggerLabel,
  type AutomationMeta,
  type AutomationRecord,
} from '@/components/app/automation-builder';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi, useDebounced, useList } from '@/lib/client/hooks';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ExecutionRow {
  id: string;
  automationId: string;
  automation?: { id: string; name: string } | null;
  status: string;
  triggerType: string;
  triggerRecordType: string | null;
  triggerRecordId: string | null;
  payload?: Record<string, any> | null;
  log?: Array<{ action: string; status: string; detail: string }>;
  error: string | null;
  attempt: number;
  durationMs: number;
  createdAt: string;
}

interface ExecutionMeta {
  statusCounts?: Record<string, number>;
}

const EXEC_TONES: Record<string, 'success' | 'danger' | 'warning' | 'muted'> = {
  SUCCESS: 'success',
  FAILED: 'danger',
  PARTIAL: 'warning',
};

function ExecutionStatusBadge({ status }: { status: string }) {
  const tone = EXEC_TONES[status] ?? 'muted';
  return (
    <Badge tone={tone}>
      {status === 'SUCCESS' ? (
        <CheckCircle2 className="mr-1 h-3 w-3" />
      ) : status === 'FAILED' ? (
        <XCircle className="mr-1 h-3 w-3" />
      ) : status === 'PARTIAL' ? (
        <AlertTriangle className="mr-1 h-3 w-3" />
      ) : (
        <SkipForward className="mr-1 h-3 w-3" />
      )}
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </Badge>
  );
}

function ActionLogStatus({ status }: { status: string }) {
  const tone = status === 'success' ? 'text-success' : status === 'failed' ? 'text-danger' : 'text-muted';
  return (
    <span className={cn('inline-flex items-center gap-1 text-[12px] font-bold uppercase tracking-wide', tone)}>
      {status === 'success' ? <CheckCircle2 className="h-3.5 w-3.5" /> : status === 'failed' ? <XCircle className="h-3.5 w-3.5" /> : <SkipForward className="h-3.5 w-3.5" />}
      {status}
    </span>
  );
}

function recordLink(type: string | null, id: string | null): string | null {
  if (!type || !id) return null;
  if (type === 'lead') return `/leads/${id}`;
  if (type === 'deal') return `/deals/${id}`;
  if (type === 'contact') return `/contacts/${id}`;
  if (type === 'task') return `/tasks?task=${id}`;
  if (type === 'activity') return `/activities?activity=${id}`;
  return null;
}

function shortId(id: string | null | undefined): string {
  if (!id) return '';
  return id.length > 10 ? `${id.slice(0, 6)}…${id.slice(-3)}` : id;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AutomationClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useAuth();
  const { members } = useDirectory();
  const metaRes = useApi<AutomationMeta>('/automations/meta');
  const meta = metaRes.data;

  const [tab, setTab] = React.useState<'rules' | 'executions'>('rules');
  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<AutomationRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<AutomationRecord | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [execPage, setExecPage] = React.useState(1);
  const [execStatus, setExecStatus] = React.useState('');
  const [execAutomation, setExecAutomation] = React.useState('');
  const [detailExecId, setDetailExecId] = React.useState<string | null>(null);
  const [retrying, setRetrying] = React.useState(false);

  const listQuery = React.useMemo(() => ({ q: q.trim() || undefined, status: statusFilter || undefined }), [q, statusFilter]);
  const listRes = useApi<AutomationRecord[]>('/automations', listQuery);
  const automations = React.useMemo(() => listRes.data ?? [], [listRes.data]);

  const execList = useList<ExecutionRow>('/automations/executions', {
    page: tab === 'executions' ? execPage : 1,
    pageSize: 15,
    status: tab === 'executions' ? execStatus || undefined : undefined,
    automationId: tab === 'executions' ? execAutomation || undefined : undefined,
  });
  const execMeta = execList.meta as ExecutionMeta | null;
  const statusCounts = execMeta?.statusCounts ?? {};
  const totalExecutions = Object.values(statusCounts).reduce((a, b) => a + b, 0);

  // All-time summary from the unfiltered executions endpoint (first page gives counts + totals).
  const statsRes = useList<ExecutionRow>('/automations/executions', { page: 1, pageSize: 1 });
  const statsMeta = statsRes.meta as ExecutionMeta | null;
  const allCounts = statsMeta?.statusCounts ?? {};
  const allTotal = statsRes.meta?.total ?? 0;
  const failedCount = allCounts.FAILED ?? 0;
  const partialCount = allCounts.PARTIAL ?? 0;

  // Open a specific execution from notification links: /automation?execution=<id>
  const handledExecParam = React.useRef(false);
  React.useEffect(() => {
    if (handledExecParam.current) return;
    const id = searchParams.get('execution');
    if (!id) return;
    handledExecParam.current = true;
    setTab('executions');
    setDetailExecId(id);
    router.replace('/automation');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  React.useEffect(() => {
    setExecPage(1);
  }, [execStatus, execAutomation, tab]);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (a: AutomationRecord) => {
    setEditing(a);
    setFormOpen(true);
  };

  const refreshAll = () => {
    listRes.refresh();
    statsRes.refresh();
    execList.refresh();
  };

  const toggleActive = async (a: AutomationRecord, next: boolean) => {
    setBusy(`toggle-${a.id}`);
    try {
      await api(`/automations/${a.id}`, { method: 'PATCH', body: { isActive: next } });
      toast.success(next ? `“${a.name}” is now active.` : `“${a.name}” paused.`);
      listRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(`delete-${confirmDelete.id}`);
    try {
      await api(`/automations/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Automation deleted.');
      setConfirmDelete(null);
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const retryExecution = async (id: string) => {
    setRetrying(true);
    try {
      const res = await api<{ id: string; status: string }>(`/automations/executions/${id}/retry`, { method: 'POST' });
      if (res.status === 'SUCCESS') toast.success('Retry succeeded — every action completed.');
      else if (res.status === 'PARTIAL') toast.warning('Retry finished with some actions still failing.');
      else toast.error('Retry failed again. Review the action log for details.');
      statsRes.refresh();
      execList.refresh();
      listRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRetrying(false);
    }
  };

  // ---------------- Automations list cards ----------------

  const statusChips: Array<{ value: string; label: string }> = [
    { value: '', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'inactive', label: 'Paused' },
  ];

  const activeCount = automations.filter((a) => a.isActive).length;

  // ---------------- Execution columns ----------------

  const execColumns = React.useMemo<ColumnDef<ExecutionRow, any>[]>(
    () => [
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <ExecutionStatusBadge status={row.original.status} />,
      },
      {
        id: 'automation',
        header: 'Automation',
        cell: ({ row }) => {
          const e = row.original;
          return (
            <div className="min-w-0 max-w-[260px]">
              <p className="truncate font-semibold text-fg">{e.automation?.name ?? 'Deleted automation'}</p>
              <p className="truncate text-[12px] text-muted">
                {triggerLabel(meta, e.triggerType)} · total {e.durationMs} ms
              </p>
            </div>
          );
        },
      },
      {
        id: 'record',
        header: 'Trigger record',
        cell: ({ row }) => {
          const e = row.original;
          const label = e.payload?.label ? String(e.payload.label) : e.triggerRecordId ? shortId(e.triggerRecordId) : '—';
          const href = recordLink(e.triggerRecordType, e.triggerRecordId);
          return (
            <div className="min-w-0 max-w-[200px]">
              {href ? (
                <Link href={href} className="block truncate font-semibold text-primary hover:underline">
                  {label}
                </Link>
              ) : (
                <p className="truncate font-semibold text-fg-2">{label}</p>
              )}
              <p className="text-[12px] capitalize text-muted">{e.triggerRecordType ?? 'record'}</p>
            </div>
          );
        },
      },
      {
        id: 'attempt',
        header: 'Attempt',
        cell: ({ row }) => <span className="tabular-nums text-fg-2">#{row.original.attempt}</span>,
      },
      {
        id: 'error',
        header: 'Error',
        cell: ({ row }) => {
          const e = row.original;
          if (!e.error) return <span className="text-muted">—</span>;
          return (
            <p className="max-w-[220px] truncate text-[12.5px] font-medium text-danger" title={e.error}>
              {e.error}
            </p>
          );
        },
      },
      {
        id: 'createdAt',
        header: 'When',
        cell: ({ row }) => {
          const e = row.original;
          return (
            <div className="whitespace-nowrap">
              <p className="text-[13px] text-fg-2">{formatDateTime(e.createdAt)}</p>
              <p className="text-[12px] text-muted">{relativeTime(e.createdAt)}</p>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '',
        size: 52,
        cell: ({ row }) => {
          const e = row.original;
          const items = [
            { label: 'View execution', icon: <History className="h-4 w-4" />, onClick: () => setDetailExecId(e.id) },
            ...(can('automation.update') && e.status !== 'SUCCESS'
              ? [{ label: 'Retry actions', icon: <RotateCcw className="h-4 w-4" />, separatorBefore: true, onClick: () => void retryExecution(e.id) }]
              : []),
          ];
          return (
            <div onClick={(ev) => ev.stopPropagation()} className="flex justify-end">
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for execution ${e.id}`}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={items}
              />
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meta, can],
  );

  return (
    <div>
      <PageHeader
        icon={<Workflow className="h-5 w-5" />}
        title="Automation"
        description="Build rule-based automations that react to CRM events — assign records, create tasks and follow-ups, move deals, tag, notify and send email. Every run is logged with a full action trail."
        actions={
          <>
            <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={refreshAll} loading={listRes.loading && Boolean(listRes.data)}>
              Refresh
            </Button>
            {can('automation.create') ? (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New automation
              </Button>
            ) : null}
          </>
        }
      />

      {/* Summary strip */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
            <Workflow className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Automations</p>
            {listRes.loading && !listRes.data ? (
              <Skeleton className="mt-1 h-5 w-12" />
            ) : (
              <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">
                {automations.length}
                <span className="ml-1.5 text-[12px] font-semibold text-muted">{activeCount} active</span>
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-info-soft text-info">
            <Activity className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Total runs</p>
            {statsRes.loading && !statsRes.meta ? <Skeleton className="mt-1 h-5 w-12" /> : <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">{allTotal}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-success-soft text-success">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Successful runs</p>
            {statsRes.loading && !statsRes.meta ? (
              <Skeleton className="mt-1 h-5 w-12" />
            ) : (
              <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">
                {allCounts.SUCCESS ?? 0}
                <span className="ml-1.5 text-[12px] font-semibold text-muted">
                  {allCounts.PARTIAL ? `${allCounts.PARTIAL} partial` : allTotal ? `${Math.round(((allCounts.SUCCESS ?? 0) / allTotal) * 100)}%` : ''}
                </span>
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('executions');
            setExecStatus(failedCount + partialCount > 0 ? 'FAILED' : '');
            if (failedCount === 0 && partialCount > 0) setExecStatus('PARTIAL');
          }}
          className={cn(
            'flex items-center gap-3 rounded-[14px] border bg-surface px-4 py-3 text-left transition-colors',
            failedCount + partialCount > 0 ? 'border-danger/30 hover:border-danger/60' : 'border-border hover:border-border-strong',
          )}
        >
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]', failedCount + partialCount > 0 ? 'bg-danger-soft text-danger' : 'bg-surface-3 text-muted')}>
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Needs attention</p>
            {statsRes.loading && !statsRes.meta ? (
              <Skeleton className="mt-1 h-5 w-12" />
            ) : (
              <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">
                {failedCount + partialCount}
                <span className="ml-1.5 text-[12px] font-semibold text-muted">{failedCount + partialCount > 0 ? 'failed / partial' : 'all clear'}</span>
              </p>
            )}
          </div>
        </button>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-1.5 border-b border-border" role="tablist" aria-label="Automation sections">
        {[
          { value: 'rules', label: 'Automations', icon: <Zap className="h-4 w-4" />, count: automations.length },
          { value: 'executions', label: 'Execution log', icon: <History className="h-4 w-4" />, count: allTotal },
        ].map((t) => {
          const active = tab === t.value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.value as 'rules' | 'executions')}
              className={cn(
                'relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 text-sm font-semibold transition-colors',
                active ? 'border-primary text-fg' : 'border-transparent text-muted hover:text-fg',
              )}
            >
              {t.icon}
              {t.label}
              <span className={cn('rounded-full px-1.5 py-0.5 text-[12px] font-bold leading-none', active ? 'bg-primary-soft text-primary' : 'bg-surface-3 text-muted')}>{t.count}</span>
            </button>
          );
        })}
      </div>

      {tab === 'rules' ? (
        <>
          <Card className="mb-4 p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchInput value={search} onChange={setSearch} placeholder="Search automations by name or description…" className="min-w-[220px] flex-1" />
              <div className="inline-flex rounded-[10px] border border-border bg-surface-2 p-0.5" role="group" aria-label="Filter automations by status">
                {statusChips.map((c) => (
                  <button
                    key={c.value || 'all'}
                    type="button"
                    onClick={() => setStatusFilter(c.value)}
                    aria-pressed={statusFilter === c.value}
                    className={cn(
                      'h-8 rounded-[8px] px-3 text-[12.5px] font-semibold transition-colors',
                      statusFilter === c.value ? 'bg-primary text-white shadow-sm' : 'text-muted hover:text-fg',
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              {(q || statusFilter) ? (
                <span className="text-[12px] text-muted">
                  {automations.length} result{automations.length === 1 ? '' : 's'}
                </span>
              ) : null}
            </div>
          </Card>

          {listRes.loading && !listRes.data ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-[150px] w-full rounded-[16px]" />
              ))}
            </div>
          ) : listRes.error && !listRes.data ? (
            <Card>
              <ErrorBlock message={listRes.error} onRetry={listRes.refresh} />
            </Card>
          ) : automations.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Workflow className="h-6 w-6" />}
                title={q || statusFilter ? 'No automations match your filters' : 'No automations yet'}
                description={
                  q || statusFilter
                    ? 'Try a different search term or switch the status filter.'
                    : 'Automate repetitive work: route new leads, create follow-up tasks after calls, notify managers when a big deal moves stage, or send a welcome email to new contacts.'
                }
                action={
                  q || statusFilter ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSearch('');
                        setStatusFilter('');
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : can('automation.create') ? (
                    <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                      New automation
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <div className="space-y-3.5">
              {automations.map((a) => {
                const entity = triggerEntity(meta, a.triggerType);
                const rules = a.conditions?.rules ?? [];
                const actions = a.actions ?? [];
                const runner = members;
                return (
                  <Card key={a.id} className={cn('overflow-hidden transition-colors', a.isActive ? '' : 'opacity-80')}>
                    <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className={cn(
                            'flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]',
                            a.isActive ? 'bg-primary-soft text-primary' : 'bg-surface-3 text-muted',
                          )}
                        >
                          <Zap className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[15px] font-bold text-fg">{a.name}</h3>
                            <Badge tone={a.isActive ? 'success' : 'muted'}>{a.isActive ? 'Active' : 'Paused'}</Badge>
                          </div>
                          {a.description ? <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{a.description}</p> : null}
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                            <span className="inline-flex items-center gap-1.5">
                              <Play className="h-3.5 w-3.5 text-primary" />
                              {a.runCount} run{a.runCount === 1 ? '' : 's'}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5" />
                              {a.lastRunAt ? `Last ran ${relativeTime(a.lastRunAt)}` : 'Never run'}
                            </span>
                            {a.createdBy ? (
                              <span>
                                Created by {a.createdBy.firstName} {a.createdBy.lastName}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[12px] font-semibold text-muted" id={`auto-switch-${a.id}`}>
                            {a.isActive ? 'Active' : 'Paused'}
                          </span>
                          <Switch
                            checked={a.isActive}
                            onChange={(next) => void toggleActive(a, next)}
                            disabled={!can('automation.update') || busy === `toggle-${a.id}`}
                            ariaLabel={`${a.isActive ? 'Pause' : 'Activate'} automation ${a.name}`}
                          />
                        </div>
                        <DropdownMenu
                          align="right"
                          trigger={
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for automation ${a.name}`}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          }
                          items={[
                            ...(can('automation.update') ? [{ label: 'Edit automation', icon: <Pencil className="h-4 w-4" />, onClick: () => openEdit(a) }] : []),
                            {
                              label: 'View execution log',
                              icon: <History className="h-4 w-4" />,
                              onClick: () => {
                                setExecAutomation(a.id);
                                setExecStatus('');
                                setExecPage(1);
                                setTab('executions');
                              },
                            },
                            ...(can('automation.delete')
                              ? [{ label: 'Delete automation', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(a) }]
                              : []),
                          ]}
                        />
                      </div>
                    </div>

                    {/* Flow visual */}
                    <div className="mt-3 grid gap-0 border-t border-border bg-surface-2/40 lg:grid-cols-[minmax(0,0.9fr)_auto_minmax(0,1.25fr)]">
                      <div className="border-b border-border px-4 py-3 lg:border-b-0 lg:border-r">
                        <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">When</p>
                        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-[12.5px] font-bold text-primary">
                          <Play className="h-3.5 w-3.5" /> {triggerLabel(meta, a.triggerType)}
                        </p>
                        {rules.length > 0 ? (
                          <div className="mt-2 space-y-1">
                            {rules.map((r, i) => (
                              <p key={i} className="flex items-start gap-1.5 text-[12px] leading-snug text-fg-2">
                                <GitBranch className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
                                <span>
                                  {i > 0 ? <span className="mr-1 rounded bg-surface-3 px-1 text-[12px] font-bold uppercase text-muted">{a.conditions.logic}</span> : null}
                                  {describeRule(meta, entity, r)}
                                </span>
                              </p>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-2 text-[12px] text-muted">No conditions — runs on every match.</p>
                        )}
                      </div>
                      <div className="hidden items-center justify-center px-2 lg:flex">
                        <ArrowRight className="h-4 w-4 text-muted" />
                      </div>
                      <div className="px-4 py-3">
                        <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Then ({actions.length} action{actions.length === 1 ? '' : 's'})</p>
                        <ol className="space-y-1.5">
                          {actions.map((act, i) => (
                            <li key={i} className="flex items-start gap-2 text-[12.5px] leading-snug text-fg-2">
                              <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-surface-3 text-[12px] font-extrabold text-fg-2">{i + 1}</span>
                              <span>
                                <span className="font-bold text-fg">{actionLabel(meta, act.type)}</span>
                                <span className="text-muted"> — {describeAction(meta, act, runner)}</span>
                              </span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <Card className="mb-4 p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-[10px] border border-border bg-surface-2 p-0.5" role="group" aria-label="Filter executions by status">
                {[
                  { value: '', label: 'All', count: totalExecutions },
                  { value: 'SUCCESS', label: 'Success', count: statusCounts.SUCCESS ?? 0 },
                  { value: 'FAILED', label: 'Failed', count: statusCounts.FAILED ?? 0 },
                  { value: 'PARTIAL', label: 'Partial', count: statusCounts.PARTIAL ?? 0 },
                ].map((c) => (
                  <button
                    key={c.value || 'all'}
                    type="button"
                    onClick={() => setExecStatus(c.value)}
                    aria-pressed={execStatus === c.value}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-[12.5px] font-semibold transition-colors',
                      execStatus === c.value ? 'bg-primary text-white shadow-sm' : 'text-muted hover:text-fg',
                    )}
                  >
                    {c.label}
                    <span className={cn('rounded-full px-1 text-[12px] font-bold leading-4', execStatus === c.value ? 'bg-white/20 text-white' : 'bg-surface-3 text-muted')}>{c.count}</span>
                  </button>
                ))}
              </div>
              <Select
                aria-label="Filter executions by automation"
                value={execAutomation}
                onChange={(e) => setExecAutomation(e.target.value)}
                className="h-10 w-[220px] text-[13px]"
              >
                <option value="">All automations</option>
                {automations.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
              {(execStatus || execAutomation) ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setExecStatus('');
                    setExecAutomation('');
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>
          </Card>

          {execList.error && execList.rows.length === 0 ? (
            <Card>
              <ErrorBlock message={execList.error} onRetry={execList.refresh} />
            </Card>
          ) : (
            <>
              <DataTable<ExecutionRow>
                columns={execColumns}
                data={execList.rows}
                loading={execList.loading}
                getRowId={(r) => r.id}
                onRowClick={(r) => setDetailExecId(r.id)}
                empty={
                  <div className="py-10 text-center">
                    <History className="mx-auto h-7 w-7 text-muted" />
                    <p className="mt-2 text-sm font-semibold text-fg">{execStatus || execAutomation ? 'No executions match your filters' : 'No automation has run yet'}</p>
                    <p className="mt-1 text-[13px] text-muted">
                      {execStatus || execAutomation
                        ? 'Try a different status or automation.'
                        : 'When an active automation is triggered by a CRM event, every run and its action results are recorded here.'}
                    </p>
                  </div>
                }
              />
              <ServerPagination meta={execList.meta} onPage={setExecPage} className="mt-4" />
            </>
          )}
        </>
      )}

      <AutomationFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        automation={editing}
        meta={meta}
        onSaved={(saved) => {
          if (!meta && metaRes.data === null) metaRes.refresh();
          refreshAll();
          if (saved?.id && !editing) {
            // nothing else — the card appears at the top of the list
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={Boolean(confirmDelete && busy === `delete-${confirmDelete.id}`)}
        title="Delete this automation?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.name}</span> and its execution history will be permanently removed. Future matching events will no longer trigger it.
          </>
        }
        confirmLabel="Delete automation"
      />

      <ExecutionDetailModal
        executionId={detailExecId}
        onClose={() => setDetailExecId(null)}
        meta={meta}
        canRetry={can('automation.update')}
        retrying={retrying}
        onRetry={(id) => void retryExecution(id)}
        refreshKey={execList.rows}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Execution detail modal (loads its own data so it stays fresh after retries)
// ---------------------------------------------------------------------------

function ExecutionDetailModal({
  executionId,
  onClose,
  meta,
  canRetry,
  retrying,
  onRetry,
  refreshKey,
}: {
  executionId: string | null;
  onClose: () => void;
  meta: AutomationMeta | null;
  canRetry: boolean;
  retrying: boolean;
  onRetry: (id: string) => void;
  refreshKey: unknown;
}) {
  const { data: execution, loading, error, refresh } = useApi<ExecutionRow>(executionId ? `/automations/executions/${executionId}` : null, undefined, {
    enabled: Boolean(executionId),
  });

  // Re-fetch when the list is refreshed (e.g. after a retry completes).
  const prevKey = React.useRef(refreshKey);
  const prevId = React.useRef(executionId);
  React.useEffect(() => {
    if (prevKey.current !== refreshKey && executionId) {
      if (prevId.current === executionId) refresh();
    }
    prevKey.current = refreshKey;
    prevId.current = executionId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, executionId]);

  const payload = execution?.payload ?? null;
  const log = execution?.log ?? [];
  const label = payload?.label ? String(payload.label) : execution?.triggerRecordId ? shortId(execution.triggerRecordId) : null;
  const href = execution ? recordLink(execution.triggerRecordType, execution.triggerRecordId) : null;

  return (
    <Modal
      open={Boolean(executionId)}
      onClose={onClose}
      size="xl"
      title={
        execution ? (
          <span className="flex flex-wrap items-center gap-2">
            <span>Execution</span>
            <ExecutionStatusBadge status={execution.status} />
            <span className="truncate text-[13px] font-semibold text-muted">{execution.automation?.name ?? ''}</span>
          </span>
        ) : (
          'Execution'
        )
      }
      description={execution ? `${triggerLabel(meta, execution.triggerType)} · attempt #${execution.attempt} · ${execution.durationMs} ms · ${formatDateTime(execution.createdAt)}` : undefined}
      footer={
        execution ? (
          <>
            {canRetry && execution.status !== 'SUCCESS' ? (
              <Button
                className="mr-auto"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                loading={retrying}
                onClick={() => onRetry(execution.id)}
              >
                Retry actions
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {loading && !execution ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full rounded-[12px]" />
          <Skeleton className="h-[180px] w-full rounded-[12px]" />
        </div>
      ) : error && !execution ? (
        <ErrorBlock message={error} onRetry={refresh} />
      ) : execution ? (
        <div className="space-y-4">
          {execution.error ? (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-danger/30 bg-danger-soft px-3.5 py-3 text-[13px] text-danger">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">One or more actions failed</p>
                <p className="mt-1 break-words leading-relaxed">{execution.error}</p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-success/30 bg-success-soft/60 px-3.5 py-2.5 text-[12.5px] text-fg-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                <span className="font-bold text-fg">Every action completed successfully.</span> This execution will not run again for the same event.
              </span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-[12px] border border-border bg-surface-2/60 p-3.5">
              <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Automation</p>
              <p className="mt-1 text-[13px] font-bold text-fg">{execution.automation?.name ?? 'Deleted automation'}</p>
              <p className="mt-0.5 text-[12px] text-muted">Trigger: {triggerLabel(meta, execution.triggerType)}</p>
            </div>
            <div className="rounded-[12px] border border-border bg-surface-2/60 p-3.5">
              <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Trigger record</p>
              {href && label ? (
                <Link href={href} className="mt-1 block truncate text-[13px] font-bold text-primary hover:underline">
                  {label}
                </Link>
              ) : (
                <p className="mt-1 truncate text-[13px] font-bold text-fg">{label ?? 'Not linked to a record'}</p>
              )}
              <p className="mt-0.5 text-[12px] capitalize text-muted">{execution.triggerRecordType ?? 'record'}</p>
            </div>
            <div className="rounded-[12px] border border-border bg-surface-2/60 p-3.5">
              <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Timing</p>
              <p className="mt-1 text-[13px] font-bold text-fg">{execution.durationMs} ms</p>
              <p className="mt-0.5 text-[12px] text-muted">Attempt #{execution.attempt} · {relativeTime(execution.createdAt)}</p>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Action log</h3>
            {log.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-border px-3 py-5 text-center text-[13px] text-muted">This execution did not record any actions.</p>
            ) : (
              <ol className="space-y-2">
                {log.map((entry, i) => (
                  <li key={i} className="flex items-start gap-3 rounded-[12px] border border-border bg-surface p-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[12px] font-extrabold text-fg-2">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[13px] font-bold text-fg">{actionLabel(meta, entry.action)}</p>
                        <ActionLogStatus status={entry.status} />
                      </div>
                      <p className="mt-1 break-words text-[12.5px] leading-relaxed text-fg-2">{entry.detail || '—'}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {payload ? (
            <details className="rounded-[12px] border border-border bg-surface-2/50">
              <summary className="cursor-pointer select-none px-3.5 py-2.5 text-[12.5px] font-bold text-fg-2 hover:text-fg">
                Trigger payload &amp; event data
              </summary>
              <pre className="vc-scroll max-h-[220px] overflow-auto whitespace-pre-wrap break-words border-t border-border px-3.5 py-3 font-mono text-[12px] leading-relaxed text-muted">
                {JSON.stringify(payload, null, 2)}
              </pre>
            </details>
          ) : null}

          <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-muted">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Retrying re-runs every action of this automation against the trigger record and records the result on this same execution.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
