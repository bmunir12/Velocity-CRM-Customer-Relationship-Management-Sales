'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronUp, RefreshCw, X } from 'lucide-react';
import { Avatar, Button, Card, Checkbox, Pagination, Skeleton } from '@/components/ui';
import { api } from '@/lib/client/api';
import { cn, formatPercent } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

// ---------------------------------------------------------------------------
// Page header
// ---------------------------------------------------------------------------

export function PageHeader({
  title,
  description,
  actions,
  icon,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-5 flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon ? <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-primary-soft text-primary">{icon}</div> : null}
        <div className="min-w-0">
          <h1 className="text-[22px] font-extrabold leading-tight tracking-tight text-fg sm:text-2xl">{title}</h1>
          {description ? <p className="mt-1 max-w-2xl text-[13.5px] text-muted">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stat card
// ---------------------------------------------------------------------------

export function StatCard({
  label,
  value,
  change,
  hint,
  icon,
  invert,
  changeType = 'percent',
  loading,
  tone = 'primary',
}: {
  label: string;
  value: React.ReactNode;
  change?: number | null;
  hint?: string;
  icon?: React.ReactNode;
  invert?: boolean;
  changeType?: 'percent' | 'pp';
  loading?: boolean;
  tone?: 'primary' | 'accent' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const toneClass: Record<string, string> = {
    primary: 'bg-primary-soft text-primary',
    accent: 'bg-accent-soft text-accent',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    danger: 'bg-danger-soft text-danger',
    info: 'bg-info-soft text-info',
  };
  const up = typeof change === 'number' && change > 0;
  const down = typeof change === 'number' && change < 0;
  const good = invert ? down : up;
  const bad = invert ? up : down;
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12.5px] font-semibold text-muted">{label}</p>
        {icon ? <span className={cn('flex h-8 w-8 items-center justify-center rounded-[10px] [&>svg]:h-4 [&>svg]:w-4', toneClass[tone])}>{icon}</span> : null}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <p className="mt-1.5 font-display text-[24px] font-extrabold leading-tight tracking-tight text-fg">{value}</p>
      )}
      <div className="mt-1.5 flex min-h-[18px] flex-wrap items-center gap-2">
        {typeof change === 'number' && Number.isFinite(change) ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[12px] font-bold',
              good ? 'bg-success-soft text-success' : bad ? 'bg-danger-soft text-danger' : 'bg-surface-3 text-muted',
            )}
          >
            {up ? <ArrowUp className="h-3 w-3" /> : down ? <ArrowDown className="h-3 w-3" /> : null}
            {changeType === 'pp' ? `${Math.abs(change).toFixed(1)} pp` : formatPercent(Math.abs(change))}
          </span>
        ) : null}
        {hint ? <span className="truncate text-[12px] text-muted" title={hint}>{hint}</span> : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Loading / error states
// ---------------------------------------------------------------------------

export function LoadingBlock({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 py-16 text-muted', className)} role="status" aria-live="polite">
      <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-primary/25 border-t-primary" aria-hidden="true" />
      <span className="text-[13px]">{label}</span>
    </div>
  );
}

export function ErrorBlock({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 px-4 py-10 text-center', className)} role="alert">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-danger-soft text-danger">
        <AlertCircle className="h-5 w-5" />
      </div>
      <p className="max-w-md text-sm text-fg-2">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry} leftIcon={<RefreshCw className="h-4 w-4" />}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Data table
// ---------------------------------------------------------------------------

export interface DataTableProps<T> {
  columns: ColumnDef<T, any>[];
  data: T[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty?: React.ReactNode;
  onRowClick?: (row: T) => void;
  getRowId?: (row: T) => string;
  selectedIds?: Set<string>;
  onToggleRow?: (id: string, checked: boolean) => void;
  onToggleAll?: (checked: boolean) => void;
  initialSorting?: SortingState;
  pageSize?: number;
  className?: string;
  tableClassName?: string;
  skeletonRows?: number;
}

export function DataTable<T>({
  columns,
  data,
  loading,
  error,
  onRetry,
  empty,
  onRowClick,
  getRowId,
  selectedIds,
  onToggleRow,
  onToggleAll,
  initialSorting = [],
  pageSize = 10,
  className,
  tableClassName,
  skeletonRows = 6,
}: DataTableProps<T>) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const selectable = Boolean(selectedIds && onToggleRow);

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: getRowId ? (row) => getRowId(row) : undefined,
  });

  const rows = table.getRowModel().rows;
  const allSelected = selectable && data.length > 0 && data.every((r) => selectedIds!.has(getRowId ? getRowId(r) : (r as any).id));
  const someSelected = selectable && data.some((r) => selectedIds!.has(getRowId ? getRowId(r) : (r as any).id));

  if (error) {
    return (
      <Card className={className}>
        <ErrorBlock message={error} onRetry={onRetry} />
      </Card>
    );
  }

  return (
    <Card className={cn('overflow-hidden', className)}>
      <div className="vc-scroll overflow-x-auto">
        <table className={cn('vc-table w-full min-w-[640px] border-collapse', tableClassName)}>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {selectable ? (
                  <th className="w-10 pr-0">
                    <Checkbox
                      checked={allSelected}
                      onChange={(checked) => onToggleAll?.(checked)}
                      ariaLabel="Select all rows on this page"
                      className={someSelected && !allSelected ? 'opacity-80' : ''}
                    />
                  </th>
                ) : null}
                {hg.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  return (
                    <th key={header.id} scope="col" style={{ width: header.column.columnDef.size ? `${header.column.columnDef.size}px` : undefined }}>
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 text-inherit uppercase hover:text-fg"
                          aria-label={`Sort by ${typeof header.column.columnDef.header === 'string' ? header.column.columnDef.header : header.column.id}`}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? <ArrowUp className="h-3 w-3" /> : sorted === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUpDown className="h-3 w-3 opacity-40" />}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading && data.length === 0
              ? Array.from({ length: Math.min(skeletonRows, pageSize) }).map((_, r) => (
                  <tr key={`sk-${r}`}>
                    {selectable ? <td /> : null}
                    {columns.map((_, c) => (
                      <td key={c}>
                        <Skeleton className={c === 0 ? 'h-4 w-32' : 'h-4 w-20'} />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => {
                  const id = row.id;
                  const selected = selectable && selectedIds!.has(id);
                  return (
                    <tr
                      key={row.id}
                      onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                      className={cn(onRowClick && 'cursor-pointer', selected && 'bg-primary-soft/40')}
                      data-state={selected ? 'selected' : undefined}
                    >
                      {selectable ? (
                        <td className="pr-0" onClick={(e) => e.stopPropagation()}>
                          <Checkbox checked={selected} onChange={(checked) => onToggleRow!(id, checked)} ariaLabel="Select row" />
                        </td>
                      ) : null}
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                      ))}
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </div>
      {!loading && rows.length === 0 ? (empty ?? <div className="py-10 text-center text-sm text-muted">No records found.</div>) : null}
    </Card>
  );
}

export function ServerPagination({
  meta,
  onPage,
  className,
}: {
  meta: { page?: number; totalPages?: number; total?: number; pageSize?: number } | null | undefined;
  onPage: (page: number) => void;
  className?: string;
}) {
  const page = meta?.page ?? 1;
  const totalPages = meta?.totalPages ?? 1;
  const total = meta?.total;
  if (!meta || (totalPages <= 1 && (total ?? 0) <= (meta.pageSize ?? 20))) return null;
  return <Pagination className={className} page={page} totalPages={totalPages} total={total} pageSize={meta.pageSize} onPage={onPage} />;
}

// ---------------------------------------------------------------------------
// Tag input
// ---------------------------------------------------------------------------

export function TagInput({
  value,
  onChange,
  suggestions = [],
  placeholder = 'Add a tag and press Enter',
  id,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  placeholder?: string;
  id?: string;
}) {
  const [text, setText] = React.useState('');
  const listId = React.useId();
  const add = (raw: string) => {
    const parts = raw.split(',').map((t) => t.trim()).filter(Boolean);
    if (parts.length === 0) return;
    const next = Array.from(new Set([...value, ...parts])).slice(0, 20);
    onChange(next);
    setText('');
  };
  return (
    <div>
      <div className="vc-input flex min-h-[44px] flex-wrap items-center gap-1.5 !py-1.5 focus-within:border-primary focus-within:shadow-[0_0_0_3px_var(--primary-soft)]">
        {value.map((tag) => (
          <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 text-[12px] font-semibold text-primary">
            {tag}
            <button type="button" onClick={() => onChange(value.filter((t) => t !== tag))} className="rounded-full p-0.5 hover:bg-primary/20" aria-label={`Remove tag ${tag}`}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          list={listId}
          value={text}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(',')) add(v);
            else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && text === '' && value.length > 0) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (text.trim()) add(text);
          }}
          placeholder={value.length === 0 ? placeholder : ''}
          aria-label="Tags"
          className="h-7 min-w-[120px] flex-1 border-0 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
        />
        <datalist id={listId}>
          {suggestions.filter((s) => !value.includes(s)).map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      <p className="mt-1.5 text-[12px] text-muted">Press Enter or comma to add. Up to 20 tags.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Directory (members & teams)
// ---------------------------------------------------------------------------

export interface DirectoryMember {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
  roleId: string;
  roleName: string;
}

export interface DirectoryTeam {
  id: string;
  name: string;
  memberIds: string[];
}

export interface DirectoryData {
  members: DirectoryMember[];
  teams: DirectoryTeam[];
}

export function useDirectory() {
  const res = useApi<DirectoryData>('/directory');
  const data = res.data;
  const members = React.useMemo(() => data?.members ?? [], [data]);
  const teams = React.useMemo(() => data?.teams ?? [], [data]);
  const memberOptions = React.useMemo(
    () => members.map((m) => ({ value: m.id, label: `${m.firstName} ${m.lastName}`.trim() || m.email })),
    [members],
  );
  return { members, teams, memberOptions, loading: res.loading, refresh: res.refresh };
}

export function MemberName({ userId, members, fallback = 'Unassigned' }: { userId?: string | null; members: DirectoryMember[]; fallback?: string }) {
  if (!userId) return <span className="text-muted">{fallback}</span>;
  const m = members.find((x) => x.id === userId);
  if (!m) return <span className="text-muted">{fallback}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <Avatar name={`${m.firstName} ${m.lastName}`} src={m.avatarUrl} size="xs" />
      <span className="truncate">{`${m.firstName} ${m.lastName}`.trim()}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Section card with collapsible body (used on detail pages)
// ---------------------------------------------------------------------------

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  collapsible,
  defaultOpen = true,
  bodyClassName,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  bodyClassName?: string;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <Card className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold text-fg">{title}</h3>
          {description ? <p className="mt-0.5 text-[12.5px] text-muted">{description}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          {collapsible ? (
            <button type="button" onClick={() => setOpen((o) => !o)} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg" aria-expanded={open} aria-label={open ? 'Collapse section' : 'Expand section'}>
              {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          ) : null}
        </div>
      </div>
      {open ? <div className={cn('border-t border-border px-5 py-4', bodyClassName)}>{children}</div> : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function KeyValue({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-[12px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-fg">{children ?? <span className="text-muted">—</span>}</dd>
    </div>
  );
}

export function ExternalLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn('text-primary hover:underline', className)}>
      {children}
    </a>
  );
}

export function LinkButton({ href, children, variant = 'secondary', size = 'sm', className }: { href: string; children: React.ReactNode; variant?: 'primary' | 'secondary' | 'ghost' | 'outline'; size?: 'xs' | 'sm' | 'md'; className?: string }) {
  const base = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] font-semibold transition-all duration-150';
  const variants = {
    primary: 'bg-primary text-white hover:bg-primary-hover',
    secondary: 'bg-surface-3 text-fg border border-border hover:border-border-strong',
    ghost: 'text-fg-2 hover:bg-surface-3 hover:text-fg',
    outline: 'border border-border-strong text-fg hover:bg-surface-2',
  };
  const sizes = { xs: 'h-8 px-2.5 text-xs', sm: 'h-9 px-3 text-[13px]', md: 'h-[42px] px-4 text-sm' };
  return (
    <Link href={href} className={cn(base, variants[variant], sizes[size], className)}>
      {children}
    </Link>
  );
}

/** Tiny hook for running an async action with loading + error toast handling. */
export function useAction() {
  const [busy, setBusy] = React.useState<string | null>(null);
  const run = React.useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(key);
    try {
      return await fn();
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, run, isBusy: (key?: string) => (key ? busy === key : busy !== null) };
}

export type { ColumnDef };

export { api, useApi };
