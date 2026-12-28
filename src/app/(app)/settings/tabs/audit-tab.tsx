'use client';

import * as React from 'react';
import {
  ArrowRight,
  Clock,
  Eye,
  FileClock,
  FilterX,
  History,
  RefreshCw,
  SearchX,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, Input, Modal, SearchInput, Select, Skeleton, type BadgeTone } from '@/components/ui';
import { ErrorBlock, ServerPagination, useDirectory } from '@/components/app/common';
import { useDebounced, useList } from '@/lib/client/hooks';
import { cn, formatDateTime, relativeTime } from '@/lib/client/format';
import type { SettingsTabProps } from '../settings-client';
import { CodeBlock, Panel, humanizeKey } from './shared';

interface AuditUser {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  avatarUrl: string | null;
}

interface AuditRow {
  id: string;
  userId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  module: string;
  recordId: string | null;
  recordLabel: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  user: AuditUser | null;
}

interface AuditMeta {
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  modules?: string[];
  actions?: string[];
  [key: string]: unknown;
}

const PAGE_SIZE = 25;

const ACTION_LABELS: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  login: 'Signed in',
  login_failed: 'Sign-in failed',
  logout: 'Signed out',
  invite: 'Invited',
  accept: 'Accepted invite',
  revoke: 'Revoked',
  convert: 'Converted',
  import: 'Imported',
  export: 'Exported',
  send: 'Sent',
  recompute: 'Recomputed',
  restore: 'Restored',
  move: 'Moved',
  assign: 'Assigned',
  retry: 'Retried',
  execute: 'Executed',
  enable: 'Enabled',
  disable: 'Disabled',
  password_change: 'Password changed',
  '2fa_enable': '2FA enabled',
  '2fa_disable': '2FA disabled',
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? humanizeKey(action);
}

function actionTone(action: string): BadgeTone {
  const a = action.toLowerCase();
  if (a.includes('delete') || a.includes('revoke') || a.includes('fail')) return 'danger';
  if (a.includes('create') || a.includes('accept') || a.includes('convert') || a.includes('enable')) return 'success';
  if (a.includes('update') || a.includes('move') || a.includes('assign') || a.includes('send')) return 'info';
  if (a.includes('login') || a.includes('logout')) return 'muted';
  return 'primary';
}

const MODULE_LABELS: Record<string, string> = {
  auth: 'Authentication',
  leads: 'Leads',
  contacts: 'Contacts',
  companies: 'Companies',
  deals: 'Deals',
  pipelines: 'Pipelines',
  activities: 'Activities',
  tasks: 'Tasks',
  calendar: 'Calendar',
  communications: 'Communications',
  products: 'Products',
  quotes: 'Quotes',
  automation: 'Automation',
  scoring: 'Lead scoring',
  users: 'Members',
  roles: 'Roles',
  invitations: 'Invitations',
  teams: 'Teams',
  targets: 'Targets',
  settings: 'Settings',
  organization: 'Organization',
  custom_fields: 'Custom fields',
  lookups: 'Picklists',
  tags: 'Tags',
  imports: 'Imports',
  data: 'Data',
  reports: 'Reports',
};

function moduleLabel(module: string): string {
  return MODULE_LABELS[module] ?? humanizeKey(module);
}

function actorName(row: AuditRow): string {
  if (row.user) {
    const n = `${row.user.firstName ?? ''} ${row.user.lastName ?? ''}`.trim();
    if (n) return n;
    return row.user.email;
  }
  return row.actorName || row.actorEmail || 'System';
}

function stringify(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function summarize(value: unknown): React.ReactNode {
  if (value === null || value === undefined) return <span className="text-muted">—</span>;
  if (typeof value !== 'object') return <span className="font-medium text-fg-2">{String(value)}</span>;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return <span className="text-muted">Empty</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {entries.slice(0, 6).map(([k, v]) => (
        <span key={k} className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[12px]">
          <span className="text-muted">{humanizeKey(k)}:</span>
          <span className="max-w-[160px] truncate font-semibold text-fg-2">
            {v === null || v === undefined ? '—' : typeof v === 'object' ? (Array.isArray(v) ? `[${v.length}]` : '{…}') : String(v)}
          </span>
        </span>
      ))}
      {entries.length > 6 ? <span className="self-center text-[12px] text-muted">+{entries.length - 6} more</span> : null}
    </div>
  );
}

export default function AuditTab({ onNavigate }: SettingsTabProps) {
  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [moduleFilter, setModuleFilter] = React.useState('all');
  const [actionFilter, setActionFilter] = React.useState('all');
  const [userFilter, setUserFilter] = React.useState('all');
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState<AuditRow | null>(null);

  const { members } = useDirectory();

  const query = React.useMemo(
    () => ({
      q: q.trim() || undefined,
      module: moduleFilter !== 'all' ? moduleFilter : undefined,
      action: actionFilter !== 'all' ? actionFilter : undefined,
      userId: userFilter !== 'all' ? userFilter : undefined,
      from: from || undefined,
      to: to || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [q, moduleFilter, actionFilter, userFilter, from, to, page],
  );

  const res = useList<AuditRow>('/audit-logs', query);
  const meta = res.meta as AuditMeta;
  const modules = meta.modules ?? [];
  const actions = meta.actions ?? [];
  const total = meta.total ?? 0;

  // Jump back to the first page whenever the search text or any filter changes.
  const filterKey = `${q}|${moduleFilter}|${actionFilter}|${userFilter}|${from}|${to}`;
  const firstKey = React.useRef(filterKey);
  React.useEffect(() => {
    if (firstKey.current !== filterKey) {
      firstKey.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  // Keep the selected module/action visible even if the option list is still loading.
  const filterCount = [moduleFilter !== 'all', actionFilter !== 'all', userFilter !== 'all', Boolean(from), Boolean(to)].filter(Boolean).length;
  const hasFilters = Boolean(search.trim()) || filterCount > 0;

  const clearFilters = () => {
    setSearch('');
    setModuleFilter('all');
    setActionFilter('all');
    setUserFilter('all');
    setFrom('');
    setTo('');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5 rounded-[12px] border border-border bg-surface-2/50 px-3.5 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
          <ShieldCheck className="h-4 w-4" />
        </span>
        <p className="min-w-0 flex-1 basis-[260px] text-[12.5px] leading-relaxed text-fg-2">
          Every important change in this workspace is recorded here with who made it and when. Audit entries are immutable and can be filtered by person, module, action and date range.
        </p>
        <Button variant="ghost" size="sm" leftIcon={<History className="h-3.5 w-3.5" />} onClick={() => onNavigate('security')}>
          Security policies
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-3.5">
        <div className="grid gap-2.5 lg:grid-cols-[minmax(200px,1.4fr)_repeat(3,minmax(140px,1fr))]">
          <div>
            <label htmlFor="audit-search" className="mb-1.5 block text-[12px] font-semibold text-fg-2">
              Search
            </label>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Record, person, action…"
              ariaLabel="Search audit log"
              className="min-w-0"
            />
          </div>
          <div>
            <label htmlFor="audit-module" className="mb-1.5 block text-[12px] font-semibold text-fg-2">
              Module
            </label>
            <Select id="audit-module" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
              <option value="all">All modules</option>
              {moduleFilter !== 'all' && !modules.includes(moduleFilter) ? <option value={moduleFilter}>{moduleLabel(moduleFilter)}</option> : null}
              {modules.map((m) => (
                <option key={m} value={m}>
                  {moduleLabel(m)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="audit-action" className="mb-1.5 block text-[12px] font-semibold text-fg-2">
              Action
            </label>
            <Select id="audit-action" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
              <option value="all">All actions</option>
              {actionFilter !== 'all' && !actions.includes(actionFilter) ? <option value={actionFilter}>{actionLabel(actionFilter)}</option> : null}
              {actions.map((a) => (
                <option key={a} value={a}>
                  {actionLabel(a)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="audit-user" className="mb-1.5 block text-[12px] font-semibold text-fg-2">
              Performed by
            </label>
            <Select id="audit-user" value={userFilter} onChange={(e) => setUserFilter(e.target.value)}>
              <option value="all">Anyone</option>
              {userFilter !== 'all' && !members.some((m) => m.id === userFilter) ? <option value={userFilter}>Selected member</option> : null}
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {`${m.firstName ?? ''} ${m.lastName ?? ''}`.trim() || m.email}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-end gap-2.5">
          <div className="w-[170px]">
            <label htmlFor="audit-from" className="mb-1.5 block text-[12px] font-semibold text-fg-2">
              From date
            </label>
            <Input id="audit-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} max={to || undefined} />
          </div>
          <div className="w-[170px]">
            <label htmlFor="audit-to" className="mb-1.5 block text-[12px] font-semibold text-fg-2">
              To date
            </label>
            <Input id="audit-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} min={from || undefined} />
          </div>
          {hasFilters ? (
            <Button variant="secondary" size="sm" leftIcon={<FilterX className="h-3.5 w-3.5" />} onClick={clearFilters}>
              Clear filters{filterCount > 0 ? ` (${filterCount})` : ''}
            </Button>
          ) : null}
          <span className="ml-auto flex items-center gap-2 text-[12px] text-muted">
            {res.loading ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Loading…
              </>
            ) : (
              <>
                <FileClock className="h-3.5 w-3.5" />
                {total} event{total === 1 ? '' : 's'}
                {hasFilters ? ' match your filters' : ' recorded'}
              </>
            )}
          </span>
        </div>
      </Card>

      {/* Table */}
      <Panel
        icon={<History className="h-4 w-4" />}
        title="Activity trail"
        description="Newest events first. Select an event to see exactly what changed."
        actions={
          <Button variant="ghost" size="icon-sm" aria-label="Refresh audit log" title="Refresh" onClick={res.refresh} disabled={res.loading}>
            <RefreshCw className={cn('h-4 w-4', res.loading && 'animate-spin')} />
          </Button>
        }
      >
        {res.loading && res.rows.length === 0 ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[54px] w-full rounded-[10px]" />
            ))}
          </div>
        ) : res.error && res.rows.length === 0 ? (
          <ErrorBlock message={res.error} onRetry={res.refresh} />
        ) : res.rows.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-border px-4 py-9 text-center">
            {hasFilters ? (
              <>
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-[13px] bg-surface-3 text-muted">
                  <SearchX className="h-5 w-5" />
                </span>
                <h4 className="mt-3 text-[14px] font-bold text-fg">No events match these filters</h4>
                <p className="mx-auto mt-1 max-w-sm text-[12.5px] text-muted">Try a broader date range, another module, or clear the search text.</p>
                <Button className="mt-4" size="sm" variant="secondary" leftIcon={<FilterX className="h-3.5 w-3.5" />} onClick={clearFilters}>
                  Clear filters
                </Button>
              </>
            ) : (
              <>
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-[13px] bg-primary-soft text-primary">
                  <FileClock className="h-5 w-5" />
                </span>
                <h4 className="mt-3 text-[14px] font-bold text-fg">No audit events yet</h4>
                <p className="mx-auto mt-1 max-w-sm text-[12.5px] text-muted">As soon as people create, edit or delete records and settings, their activity will appear here.</p>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="vc-scroll -mx-1 overflow-x-auto px-1">
              <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left">
                <thead>
                  <tr>
                    {['When', 'Who', 'Module', 'Action', 'Record', ''].map((h, i) => (
                      <th
                        key={h || i}
                        scope="col"
                        className="border-b border-border px-2.5 pb-2 text-[12px] font-bold uppercase tracking-wider text-muted first:pl-1 last:text-right"
                      >
                        {h || <span className="sr-only">Details</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {res.rows.map((row) => {
                    const name = actorName(row);
                    const whoEmail = row.user?.email ?? row.actorEmail;
                    return (
                      <tr
                        key={row.id}
                        className="group cursor-pointer border-b border-border transition-colors last:border-0 hover:bg-surface-2/60"
                        onClick={() => setSelected(row)}
                      >
                        <td className="px-2.5 py-3 pl-1 align-middle">
                          <p className="whitespace-nowrap text-[12.5px] font-semibold text-fg">{formatDateTime(row.createdAt)}</p>
                          <p className="whitespace-nowrap text-[12px] text-muted">{relativeTime(row.createdAt)}</p>
                        </td>
                        <td className="px-2.5 py-3 align-middle">
                          <div className="flex items-center gap-2">
                            <Avatar name={name} src={row.user?.avatarUrl ?? undefined} size="sm" />
                            <div className="min-w-0">
                              <p className="max-w-[170px] truncate text-[12.5px] font-semibold text-fg">{name}</p>
                              {whoEmail && whoEmail !== name ? <p className="max-w-[170px] truncate text-[12px] text-muted">{whoEmail}</p> : null}
                            </div>
                          </div>
                        </td>
                        <td className="px-2.5 py-3 align-middle">
                          <span className="inline-flex items-center rounded-[7px] border border-border bg-surface-2 px-2 py-0.5 text-[12px] font-semibold text-fg-2">{moduleLabel(row.module)}</span>
                        </td>
                        <td className="px-2.5 py-3 align-middle">
                          <Badge tone={actionTone(row.action)}>{actionLabel(row.action)}</Badge>
                        </td>
                        <td className="max-w-[240px] px-2.5 py-3 align-middle">
                          <p className="truncate text-[12.5px] font-medium text-fg-2" title={row.recordLabel ?? undefined}>
                            {row.recordLabel || '—'}
                          </p>
                          {row.recordId ? <p className="truncate font-mono text-[12px] text-muted">{row.recordId}</p> : null}
                        </td>
                        <td className="px-2.5 py-3 pr-1 text-right align-middle">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`View details for ${actionLabel(row.action).toLowerCase()} ${row.recordLabel ?? moduleLabel(row.module)}`}
                            title="View details"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelected(row);
                            }}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ServerPagination meta={res.meta} onPage={setPage} className="mt-4" />
          </>
        )}
      </Panel>

      {/* Detail modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        size="lg"
        title={
          selected ? (
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone={actionTone(selected.action)}>{actionLabel(selected.action)}</Badge>
              <span>{selected.recordLabel || moduleLabel(selected.module)}</span>
            </span>
          ) : (
            'Audit event'
          )
        }
        description={selected ? `${moduleLabel(selected.module)} · ${formatDateTime(selected.createdAt)} (${relativeTime(selected.createdAt)})` : undefined}
        footer={<Button onClick={() => setSelected(null)}>Close</Button>}
      >
        {selected ? (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-[12px] border border-border bg-surface-2/50 px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                  <UserRound className="h-3.5 w-3.5" /> Performed by
                </p>
                <p className="mt-1 text-[13px] font-bold text-fg">{actorName(selected)}</p>
                {selected.actorEmail || selected.user?.email ? (
                  <p className="truncate text-[12px] text-muted">{selected.user?.email ?? selected.actorEmail}</p>
                ) : null}
              </div>
              <div className="rounded-[12px] border border-border bg-surface-2/50 px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                  <Clock className="h-3.5 w-3.5" /> When
                </p>
                <p className="mt-1 text-[13px] font-bold text-fg">{formatDateTime(selected.createdAt)}</p>
                <p className="text-[12px] text-muted">Event ID <span className="font-mono">{selected.id}</span></p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-surface px-3 py-2.5 text-[12px]">
              <span className="font-semibold text-fg">{moduleLabel(selected.module)}</span>
              <ArrowRight className="h-3.5 w-3.5 text-muted" />
              <Badge tone={actionTone(selected.action)}>{actionLabel(selected.action)}</Badge>
              {selected.recordLabel ? (
                <>
                  <span className="text-muted">on</span>
                  <span className="font-semibold text-fg-2">{selected.recordLabel}</span>
                </>
              ) : null}
              {selected.recordId ? <code className="ml-auto rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-muted">{selected.recordId}</code> : null}
            </div>

            {selected.before === null && selected.after === null ? (
              <p className="rounded-[12px] border border-dashed border-border px-3.5 py-6 text-center text-[13px] text-muted">
                No field changes were recorded for this event. It marks an action — such as a sign-in, export or recompute — rather than an edit to a record.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                <div className="min-w-0">
                  <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Before</p>
                  {selected.before === null ? (
                    <p className="rounded-[12px] border border-dashed border-border px-3 py-5 text-center text-[12.5px] text-muted">New record — nothing existed before.</p>
                  ) : (
                    <>
                      <div className="mb-2">{summarize(selected.before)}</div>
                      <CodeBlock label="Before values" className="max-h-[260px] overflow-y-auto text-[12px]">
                        {stringify(selected.before) ?? '—'}
                      </CodeBlock>
                    </>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">After</p>
                  {selected.after === null ? (
                    <p className="rounded-[12px] border border-dashed border-border px-3 py-5 text-center text-[12.5px] text-muted">Record was deleted — no new values.</p>
                  ) : (
                    <>
                      <div className="mb-2">{summarize(selected.after)}</div>
                      <CodeBlock label="After values" className="max-h-[260px] overflow-y-auto text-[12px]">
                        {stringify(selected.after) ?? '—'}
                      </CodeBlock>
                    </>
                  )}
                </div>
              </div>
            )}

            {selected.ipAddress || selected.userAgent ? (
              <div className="rounded-[12px] border border-border bg-surface-2/50 px-3 py-2.5 text-[12px] text-muted">
                {selected.ipAddress ? (
                  <p>
                    IP address: <span className="font-mono font-semibold text-fg-2">{selected.ipAddress}</span>
                  </p>
                ) : null}
                {selected.userAgent ? (
                  <p className="mt-0.5 break-all">
                    Client: <span className="text-fg-2">{selected.userAgent}</span>
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
