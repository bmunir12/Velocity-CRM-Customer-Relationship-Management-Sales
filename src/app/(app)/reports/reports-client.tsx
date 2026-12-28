'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  BarChart3,
  Bookmark,
  BookmarkPlus,
  Building2,
  CalendarRange,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  LineChart,
  Pencil,
  PhoneCall,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, SearchInput, Select, Skeleton } from '@/components/ui';
import { ErrorBlock, PageHeader, useDirectory } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, downloadFile, errorMessage, openFile } from '@/lib/client/api';
import { cn, formatCurrency, formatDateTime, formatNumber, formatPercent, relativeTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { REPORT_TYPES, type ReportType } from '@/lib/constants';

// ---------------------------------------------------------------------------
// Types (mirroring src/lib/reports.ts without importing the server-only module)
// ---------------------------------------------------------------------------

interface ReportColumn {
  key: string;
  label: string;
  align?: string;
  format?: string;
}

interface ReportSection {
  id: string;
  title: string;
  columns: ReportColumn[];
  rows: Array<Record<string, string | number | null>>;
  note?: string;
}

interface ReportSummaryItem {
  label: string;
  value: string;
  raw?: number;
  format?: string;
}

interface BuiltReport {
  type: ReportType;
  title: string;
  periodLabel: string;
  from: string;
  to: string;
  generatedAt: string;
  currency: string;
  summary: ReportSummaryItem[];
  sections: ReportSection[];
}

interface SavedReport {
  id: string;
  name: string;
  reportType: ReportType;
  filters: Record<string, string>;
  createdAt: string;
  updatedAt?: string;
}

interface Filters {
  from: string;
  to: string;
  userId: string;
  teamId: string;
  pipelineId: string;
}

interface PipelineLite {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

interface Preset {
  id: string;
  label: string;
  range: () => { from: string; to: string };
}

const PRESETS: Preset[] = [
  { id: 'this_month', label: 'This month', range: () => ({ from: ymd(startOfMonth(new Date())), to: ymd(new Date()) }) },
  {
    id: 'last_month',
    label: 'Last month',
    range: () => {
      const now = new Date();
      return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
    },
  },
  { id: 'last_30', label: 'Last 30 days', range: () => ({ from: ymd(new Date(Date.now() - 29 * 86_400_000)), to: ymd(new Date()) }) },
  { id: 'last_90', label: 'Last 90 days', range: () => ({ from: ymd(new Date(Date.now() - 89 * 86_400_000)), to: ymd(new Date()) }) },
  {
    id: 'this_quarter',
    label: 'This quarter',
    range: () => {
      const now = new Date();
      const q = Math.floor(now.getMonth() / 3);
      return { from: ymd(new Date(now.getFullYear(), q * 3, 1)), to: ymd(new Date()) };
    },
  },
  {
    id: 'last_quarter',
    label: 'Last quarter',
    range: () => {
      const now = new Date();
      const q = Math.floor(now.getMonth() / 3);
      return { from: ymd(new Date(now.getFullYear(), (q - 1) * 3, 1)), to: ymd(new Date(now.getFullYear(), q * 3, 0)) };
    },
  },
  { id: 'this_year', label: 'This year', range: () => ({ from: ymd(new Date(new Date().getFullYear(), 0, 1)), to: ymd(new Date()) }) },
  {
    id: 'last_12_months',
    label: 'Last 12 months',
    range: () => {
      const now = new Date();
      return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 11, 1)), to: ymd(new Date()) };
    },
  },
];

function defaultFilters(): Filters {
  const r = PRESETS.find((p) => p.id === 'last_12_months')!.range();
  return { from: r.from, to: r.to, userId: '', teamId: '', pipelineId: '' };
}

function presetIdFor(filters: Filters): string | null {
  if (filters.userId || filters.teamId || filters.pipelineId) return null;
  for (const p of PRESETS) {
    const r = p.range();
    if (r.from === filters.from && r.to === filters.to) return p.id;
  }
  return null;
}

const TYPE_META: Record<string, { icon: React.ReactNode; tone: 'primary' | 'info' | 'success' | 'accent' }> = {
  sales: { icon: <LineChart className="h-4 w-4" />, tone: 'primary' },
  leads: { icon: <Sparkles className="h-4 w-4" />, tone: 'info' },
  activities: { icon: <PhoneCall className="h-4 w-4" />, tone: 'success' },
  customers: { icon: <Building2 className="h-4 w-4" />, tone: 'accent' },
};

function formatCell(value: string | number | null | undefined, format: string | undefined, currency: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (format === 'currency') {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    return formatCurrency(n, currency, { decimals: Math.abs(n) >= 1000 ? 0 : 2 });
  }
  if (format === 'percent') {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    return formatPercent(n, 1);
  }
  if (typeof value === 'number') return formatNumber(value, Number.isInteger(value) ? 0 : 1);
  return String(value);
}

function filtersFromQuery(params: URLSearchParams): Filters {
  const hasAny = ['from', 'to', 'userId', 'teamId', 'pipelineId'].some((k) => params.get(k));
  if (!hasAny) return defaultFilters();
  return {
    from: params.get('from') || defaultFilters().from,
    to: params.get('to') || defaultFilters().to,
    userId: params.get('userId') || '',
    teamId: params.get('teamId') || '',
    pipelineId: params.get('pipelineId') || '',
  };
}

function reportQuery(filters: Filters): Record<string, string | undefined> {
  return {
    from: filters.from || undefined,
    to: filters.to || undefined,
    userId: filters.userId || undefined,
    teamId: filters.teamId || undefined,
    pipelineId: filters.pipelineId || undefined,
  };
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ReportsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can, me } = useAuth();
  const { members, teams } = useDirectory();
  const pipelinesRes = useApi<PipelineLite[]>('/pipelines');

  const initialTypeParam = searchParams.get('type') as ReportType | null;
  const [type, setType] = React.useState<ReportType>(
    initialTypeParam && REPORT_TYPES.some((r) => r.id === initialTypeParam) ? initialTypeParam : 'sales',
  );
  const [filters, setFilters] = React.useState<Filters>(() => filtersFromQuery(searchParams));
  const [appliedFromSaved, setAppliedFromSaved] = React.useState<string | null>(null);
  const [customOpen, setCustomOpen] = React.useState(false);
  const [saveOpen, setSaveOpen] = React.useState(false);
  const [savedSearch, setSavedSearch] = React.useState('');
  const [savedBusy, setSavedBusy] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<SavedReport | null>(null);
  const [renaming, setRenaming] = React.useState<SavedReport | null>(null);
  const [renameValue, setRenameValue] = React.useState('');
  const [exporting, setExporting] = React.useState<string | null>(null);
  const didInit = React.useRef(false);

  const savedRes = useApi<SavedReport[]>('/saved-reports');
  const saved = React.useMemo(() => savedRes.data ?? [], [savedRes.data]);

  // Apply a saved report referenced from the URL (?saved=<id>) once the list is available.
  React.useEffect(() => {
    if (didInit.current || !savedRes.data) return;
    didInit.current = true;
    const id = searchParams.get('saved');
    if (!id) return;
    const found = savedRes.data.find((s) => s.id === id);
    if (found) applySaved(found, false);
  }, [savedRes.data, searchParams]);

  // Keep the URL in sync with the active report type.
  React.useEffect(() => {
    const params = new URLSearchParams();
    params.set('type', type);
    router.replace(`/reports?${params.toString()}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  const query = React.useMemo(() => reportQuery(filters), [filters]);
  const reportRes = useApi<BuiltReport>(`/reports/${type}`, query);
  const report = reportRes.data;

  const pipelines = React.useMemo(
    () => (pipelinesRes.data ?? []).map((p) => ({ value: p.id, label: p.name })),
    [pipelinesRes.data],
  );

  const activePreset = presetIdFor(filters);
  const isFiltered = Boolean(filters.userId || filters.teamId || filters.pipelineId || activePreset !== 'last_12_months');
  const activeFilterLabels: string[] = [];
  if (filters.userId) {
    const m = members.find((x) => x.id === filters.userId);
    activeFilterLabels.push(`Owner: ${m ? `${m.firstName} ${m.lastName}`.trim() : 'Selected member'}`);
  }
  if (filters.teamId) {
    const t = teams.find((x) => x.id === filters.teamId);
    activeFilterLabels.push(`Team: ${t ? t.name : 'Selected team'}`);
  }
  if (filters.pipelineId) {
    const p = pipelines.find((x) => x.value === filters.pipelineId);
    activeFilterLabels.push(`Pipeline: ${p ? p.label : 'Selected pipeline'}`);
  }
  if (type !== 'sales' && filters.pipelineId) {
    // Pipeline filter only applies to the sales report.
  }

  function applyPreset(id: string) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    const r = p.range();
    setAppliedFromSaved(null);
    setFilters((f) => ({ ...f, from: r.from, to: r.to }));
  }

  function applySaved(s: SavedReport, announce = true) {
    setType(s.reportType);
    setFilters({
      from: s.filters.from || defaultFilters().from,
      to: s.filters.to || defaultFilters().to,
      userId: s.filters.userId || '',
      teamId: s.filters.teamId || '',
      pipelineId: s.filters.pipelineId || '',
    });
    setAppliedFromSaved(s.id);
    if (announce) toast.success(`Loaded saved report “${s.name}”.`);
  }

  function resetAll() {
    setAppliedFromSaved(null);
    setFilters(defaultFilters());
  }

  const exportReport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setExporting(format);
    try {
      await downloadFile(`/reports/${type}/export`, { ...query, format }, `${type}-report.${format}`);
      toast.success(`Report exported as ${format.toUpperCase()}.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(null);
    }
  };

  const viewPdf = async () => {
    setExporting('view');
    try {
      await openFile(`/reports/${type}/export`, { ...query, format: 'pdf' });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(null);
    }
  };

  const deleteSaved = async () => {
    if (!confirmDelete) return;
    setSavedBusy(confirmDelete.id);
    try {
      await api(`/saved-reports/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Saved report deleted.');
      if (appliedFromSaved === confirmDelete.id) setAppliedFromSaved(null);
      setConfirmDelete(null);
      savedRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavedBusy(null);
    }
  };

  const renameSaved = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renaming) return;
    setSavedBusy(renaming.id);
    try {
      await api(`/saved-reports/${renaming.id}`, { method: 'PATCH', body: { name: renameValue } });
      toast.success('Saved report renamed.');
      setRenaming(null);
      savedRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavedBusy(null);
    }
  };

  const filteredSaved = React.useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    if (!q) return saved;
    return saved.filter((s) => s.name.toLowerCase().includes(q));
  }, [saved, savedSearch]);

  const activeMeta = TYPE_META[type];

  return (
    <div>
      <PageHeader
        icon={<BarChart3 className="h-5 w-5" />}
        title="Reports"
        description="Live, database-derived reports across sales, leads, activities and customers. Filter by period, owner, team or pipeline, export to CSV, Excel or PDF, and save the views you use most."
        actions={
          <>
            <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={reportRes.refresh} loading={reportRes.loading && Boolean(report)}>
              Refresh
            </Button>
            {can('reports.view') ? (
              <Button variant="secondary" leftIcon={<BookmarkPlus className="h-4 w-4" />} onClick={() => setSaveOpen(true)}>
                Save report
              </Button>
            ) : null}
            {can('reports.export') ? (
              <DropdownMenu
                align="right"
                trigger={
                  <Button leftIcon={<Download className="h-4 w-4" />} loading={exporting === 'csv' || exporting === 'xlsx' || exporting === 'pdf'}>
                    Export <ChevronDown className="h-4 w-4" />
                  </Button>
                }
                items={[
                  { label: 'Download CSV', icon: <FileText className="h-4 w-4" />, onClick: () => void exportReport('csv') },
                  { label: 'Download Excel (XLSX)', icon: <FileSpreadsheet className="h-4 w-4" />, onClick: () => void exportReport('xlsx') },
                  { label: 'Download PDF', icon: <Download className="h-4 w-4" />, onClick: () => void exportReport('pdf') },
                  { label: 'Open PDF in new tab', icon: <FileText className="h-4 w-4" />, separatorBefore: true, onClick: () => void viewPdf() },
                ]}
              />
            ) : null}
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_290px]">
        <div className="min-w-0">
          {/* Report type tabs */}
          <div className="vc-scroll mb-4 flex items-center gap-1.5 overflow-x-auto border-b border-border" role="tablist" aria-label="Report type">
            {REPORT_TYPES.map((r) => {
              const active = r.id === type;
              const meta = TYPE_META[r.id];
              return (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setType(r.id);
                    setAppliedFromSaved(null);
                  }}
                  className={cn(
                    'relative inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 text-sm font-semibold transition-colors',
                    active ? 'border-primary text-fg' : 'border-transparent text-muted hover:text-fg',
                  )}
                >
                  <span className={cn(active ? 'text-primary' : 'text-muted')}>{meta?.icon}</span>
                  {r.label}
                </button>
              );
            })}
          </div>

          {/* Filters */}
          <Card className="mb-4 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                <CalendarRange className="h-4 w-4" /> Period
              </div>
              <div className="vc-scroll flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
                {PRESETS.map((p) => {
                  const active = activePreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      aria-pressed={active}
                      className={cn(
                        'h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-semibold transition-colors',
                        active
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border bg-surface text-fg-2 hover:border-border-strong hover:text-fg',
                      )}
                    >
                      {p.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setCustomOpen(true)}
                  aria-pressed={!activePreset && !filters.userId && !filters.teamId && !filters.pipelineId}
                  className={cn(
                    'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-semibold transition-colors',
                    !activePreset
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border bg-surface text-fg-2 hover:border-border-strong hover:text-fg',
                  )}
                >
                  <CalendarRange className="h-3.5 w-3.5" />
                  {!activePreset ? `${filters.from} → ${filters.to}` : 'Custom range'}
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-border pt-3">
              <div className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                <Filter className="h-4 w-4" /> Filters
              </div>
              <Select
                aria-label="Filter by owner"
                value={filters.userId}
                onChange={(e) => {
                  setAppliedFromSaved(null);
                  setFilters((f) => ({ ...f, userId: e.target.value }));
                }}
                className="h-10 w-[170px] text-[13px]"
              >
                <option value="">All owners</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {`${m.firstName} ${m.lastName}`.trim() || m.email}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by team"
                value={filters.teamId}
                onChange={(e) => {
                  setAppliedFromSaved(null);
                  setFilters((f) => ({ ...f, teamId: e.target.value }));
                }}
                className="h-10 w-[160px] text-[13px]"
              >
                <option value="">All teams</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by pipeline"
                value={filters.pipelineId}
                onChange={(e) => {
                  setAppliedFromSaved(null);
                  setFilters((f) => ({ ...f, pipelineId: e.target.value }));
                }}
                className="h-10 w-[170px] text-[13px]"
              >
                <option value="">All pipelines</option>
                {pipelines.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
              {isFiltered ? (
                <Button variant="ghost" size="sm" leftIcon={<X className="h-4 w-4" />} onClick={resetAll}>
                  Reset all
                </Button>
              ) : null}
              {appliedFromSaved ? (
                <Badge tone="primary" className="ml-auto">
                  <Bookmark className="mr-1 h-3 w-3" /> Saved view: {saved.find((s) => s.id === appliedFromSaved)?.name ?? 'saved'}
                </Badge>
              ) : null}
            </div>
          </Card>

          {/* Report header + summary */}
          {reportRes.loading && !report ? (
            <div className="space-y-4">
              <Skeleton className="h-[88px] w-full rounded-[16px]" />
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-[86px] w-full rounded-[14px]" />
                ))}
              </div>
              <Skeleton className="h-[260px] w-full rounded-[16px]" />
            </div>
          ) : reportRes.error && !report ? (
            <Card>
              <ErrorBlock message={reportRes.error} onRetry={reportRes.refresh} />
            </Card>
          ) : report ? (
            <div className={cn('space-y-4', reportRes.loading && 'opacity-70 transition-opacity')}>
              {/* Title strip */}
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      'flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]',
                      activeMeta?.tone === 'info'
                        ? 'bg-info-soft text-info'
                        : activeMeta?.tone === 'success'
                          ? 'bg-success-soft text-success'
                          : activeMeta?.tone === 'accent'
                            ? 'bg-accent-soft text-accent'
                            : 'bg-primary-soft text-primary',
                    )}
                  >
                    {activeMeta?.icon ?? <BarChart3 className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-[16px] font-extrabold tracking-tight text-fg">{report.title}</h2>
                    <p className="mt-0.5 text-[12.5px] text-muted">
                      {report.periodLabel} · generated {formatDateTime(report.generatedAt)} · all values computed live from your workspace data
                    </p>
                  </div>
                </div>
                {activeFilterLabels.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {activeFilterLabels.map((l) => (
                      <span key={l} className="rounded-full border border-border bg-surface-2 px-2.5 py-1 text-[12px] font-semibold text-fg-2">
                        {l}
                      </span>
                    ))}
                  </div>
                ) : null}
              </Card>

              {/* Summary */}
              {report.summary.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {report.summary.map((s, i) => (
                    <div key={`${s.label}-${i}`} className="rounded-[14px] border border-border bg-surface p-3.5">
                      <p className="text-[12px] font-medium text-muted">{s.label}</p>
                      <p className="mt-1 truncate text-[21px] font-extrabold leading-tight tabular-nums text-fg" title={s.value}>
                        {s.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Sections */}
              {report.sections.length === 0 ? (
                <Card>
                  <div className="px-4 py-12 text-center">
                    <BarChart3 className="mx-auto h-8 w-8 text-muted" />
                    <p className="mt-3 text-sm font-semibold text-fg">No data in this period</p>
                    <p className="mt-1 text-[13px] text-muted">Try widening the date range or clearing the owner, team or pipeline filter.</p>
                    <Button className="mt-4" variant="secondary" size="sm" onClick={resetAll}>
                      Reset filters
                    </Button>
                  </div>
                </Card>
              ) : (
                report.sections.map((section, idx) => {
                  const totals = section.rows.reduce<Record<string, number>>((acc, row) => {
                    for (const c of section.columns) {
                      if (c.format === 'currency' || c.format === 'percent') {
                        const v = row[c.key];
                        if (typeof v === 'number') acc[c.key] = (acc[c.key] ?? 0) + v;
                      }
                    }
                    return acc;
                  }, {});
                  const summable = section.columns.some((c) => c.format === 'currency' && section.rows.length > 1);
                  return (
                    <Card key={section.id} className="overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                        <div>
                          <h3 className="text-[14px] font-bold text-fg">{section.title}</h3>
                          {section.note ? <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{section.note}</p> : null}
                        </div>
                        <span className="shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[12px] font-semibold text-muted">
                          {section.rows.length} row{section.rows.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      {section.rows.length === 0 ? (
                        <p className="px-4 py-8 text-center text-[13px] text-muted">No records in this section for the selected period and filters.</p>
                      ) : (
                        <div className="vc-scroll max-h-[460px] overflow-auto">
                          <table className="vc-table w-full">
                            <thead className="sticky top-0 z-[1]">
                              <tr>
                                {section.columns.map((c, ci) => (
                                  <th key={c.key} scope="col" className={cn(c.align === 'right' || c.format === 'currency' || c.format === 'percent' || ci > 0 ? '!text-right' : '')}>
                                    {c.label}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {section.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {section.columns.map((c, ci) => {
                                    const num = c.format === 'currency' || c.format === 'percent' || c.align === 'right';
                                    const text = formatCell(row[c.key], c.format, report.currency);
                                    const isNeg = typeof row[c.key] === 'number' && (row[c.key] as number) < 0;
                                    return (
                                      <td
                                        key={c.key}
                                        className={cn(
                                          num || ci > 0 ? 'whitespace-nowrap text-right tabular-nums' : 'max-w-[320px]',
                                          c.format === 'currency' ? 'font-semibold text-fg' : '',
                                          isNeg ? 'text-danger' : '',
                                        )}
                                      >
                                        {ci === 0 ? <span className="font-semibold text-fg">{text}</span> : text}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                            {summable && section.id !== 'deals_by_stage' ? (
                              <tfoot>
                                <tr>
                                  {section.columns.map((c) => {
                                    if (c.format === 'currency') {
                                      const total = totals[c.key] ?? 0;
                                      return (
                                        <td key={c.key} className="whitespace-nowrap border-t-2 border-border bg-surface-2/60 text-right font-extrabold tabular-nums text-fg">
                                          {formatCurrency(total, report.currency, { decimals: Math.abs(total) >= 1000 ? 0 : 2 })}
                                        </td>
                                      );
                                    }
                                    return (
                                      <td key={c.key} className="whitespace-nowrap border-t-2 border-border bg-surface-2/60 text-right text-[12px] font-semibold text-muted">
                                        {c.format === 'percent' || c.key === 'dealsWon' || c.key === 'dealsLost' || c.key === 'won' || c.key === 'lost' ? '' : ''}
                                      </td>
                                    );
                                  })}
                                </tr>
                              </tfoot>
                            ) : null}
                          </table>
                        </div>
                      )}
                      {idx === -1 ? null : null}
                    </Card>
                  );
                })
              )}

              <p className="px-1 text-[12px] text-muted">
                Generated {relativeTime(report.generatedAt)}. Exports include the summary, every section and all rows exactly as shown here.
              </p>
            </div>
          ) : null}
        </div>

        {/* Saved reports rail */}
        <aside className="min-w-0">
          <Card className="xl:sticky xl:top-[84px]">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 className="flex items-center gap-2 text-[13.5px] font-bold text-fg">
                <Bookmark className="h-4 w-4 text-primary" /> Saved reports
                <span className="rounded-full bg-surface-3 px-1.5 py-0.5 text-[12px] font-bold text-muted">{saved.length}</span>
              </h2>
              <Button variant="ghost" size="icon-sm" aria-label="Save current report" onClick={() => setSaveOpen(true)} title="Save current view">
                <BookmarkPlus className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-3">
              {saved.length > 2 ? (
                <SearchInput value={savedSearch} onChange={setSavedSearch} placeholder="Find a saved report…" className="mb-2.5 h-10 text-[13px]" />
              ) : null}
              {savedRes.loading && !savedRes.data ? (
                <div className="space-y-2">
                  <Skeleton className="h-[58px] w-full rounded-[12px]" />
                  <Skeleton className="h-[58px] w-full rounded-[12px]" />
                </div>
              ) : savedRes.error && !savedRes.data ? (
                <ErrorBlock message={savedRes.error} onRetry={savedRes.refresh} />
              ) : filteredSaved.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-border px-3 py-6 text-center">
                  <Bookmark className="mx-auto h-5 w-5 text-muted" />
                  <p className="mt-2 text-[13px] font-semibold text-fg">{saved.length === 0 ? 'No saved reports yet' : 'No matches'}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted">
                    {saved.length === 0 ? 'Set the filters you want, then choose “Save report” to reuse this view in one click.' : 'Try a different search.'}
                  </p>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {filteredSaved.map((s) => {
                    const active = appliedFromSaved === s.id;
                    const meta = TYPE_META[s.reportType];
                    return (
                      <li key={s.id}>
                        <div
                          className={cn(
                            'group rounded-[12px] border px-2.5 py-2 transition-colors',
                            active ? 'border-primary/40 bg-primary-soft/60' : 'border-border bg-surface hover:border-border-strong hover:bg-surface-2/60',
                          )}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <button type="button" onClick={() => applySaved(s)} className="min-w-0 flex-1 text-left">
                              <p className="truncate text-[13px] font-bold text-fg">{s.name}</p>
                              <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                                <span className="text-primary">{meta?.icon ? <span className="[&>svg]:h-3 [&>svg]:w-3">{meta.icon}</span> : null}</span>
                                <span className="truncate">
                                  {REPORT_TYPES.find((r) => r.id === s.reportType)?.label.replace(' Reports', '') ?? s.reportType}
                                  {s.filters.from && s.filters.to ? ` · ${s.filters.from} → ${s.filters.to}` : ''}
                                </span>
                              </p>
                            </button>
                            <div className="flex shrink-0 items-center">
                              <button
                                type="button"
                                aria-label={`Rename ${s.name}`}
                                title="Rename"
                                onClick={() => {
                                  setRenaming(s);
                                  setRenameValue(s.name);
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-[8px] text-muted hover:bg-surface-3 hover:text-fg"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${s.name}`}
                                title="Delete"
                                onClick={() => setConfirmDelete(s)}
                                className="flex h-7 w-7 items-center justify-center rounded-[8px] text-muted hover:bg-danger-soft hover:text-danger"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="mt-1 pl-0.5 text-[12px] text-muted">Saved {relativeTime(s.createdAt)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {saved.length > 0 ? (
                <p className="mt-3 text-[12px] leading-relaxed text-muted">
                  Saved reports are private to you. Click one to reload its report type, period and filters.
                </p>
              ) : null}
            </div>
          </Card>

          <Card className="mt-4 p-4">
            <h3 className="flex items-center gap-2 text-[13px] font-bold text-fg">
              <Users className="h-4 w-4 text-primary" /> About this report
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{REPORT_TYPES.find((r) => r.id === type)?.description}</p>
            {me?.organization ? (
              <p className="mt-2 text-[12px] text-muted">
                Workspace: <span className="font-semibold text-fg-2">{me.organization.name}</span> · reporting currency{' '}
                <span className="font-semibold text-fg-2">{me.organization.currency}</span>
              </p>
            ) : null}
          </Card>
        </aside>
      </div>

      <CustomRangeModal
        open={customOpen}
        onClose={() => setCustomOpen(false)}
        filters={filters}
        onApply={(from, to) => {
          setAppliedFromSaved(null);
          setFilters((f) => ({ ...f, from, to }));
          setCustomOpen(false);
        }}
      />

      <SaveReportModal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        type={type}
        filters={filters}
        onSaved={(s) => {
          savedRes.refresh();
          setAppliedFromSaved(s.id);
        }}
      />

      <Modal
        open={Boolean(renaming)}
        onClose={() => setRenaming(null)}
        size="sm"
        title="Rename saved report"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenaming(null)} disabled={savedBusy !== null}>
              Cancel
            </Button>
            <Button type="submit" form="rename-saved-report-form" loading={savedBusy !== null}>
              Save name
            </Button>
          </>
        }
      >
        <form id="rename-saved-report-form" onSubmit={renameSaved} className="space-y-3">
          <Field label="Report name" htmlFor="rename-saved-report" required>
            <Input id="rename-saved-report" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={100} autoFocus />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={deleteSaved}
        loading={Boolean(confirmDelete && savedBusy === confirmDelete.id)}
        title="Delete this saved report?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.name}</span> will be removed from your saved reports. The underlying data is not affected.
          </>
        }
        confirmLabel="Delete saved report"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Custom range modal
// ---------------------------------------------------------------------------

function CustomRangeModal({
  open,
  onClose,
  filters,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  filters: Filters;
  onApply: (from: string, to: string) => void;
}) {
  const [from, setFrom] = React.useState(filters.from);
  const [to, setTo] = React.useState(filters.to);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setFrom(filters.from);
      setTo(filters.to);
      setError(null);
    }
  }, [open, filters.from, filters.to]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!from || !to) {
      setError('Choose both a start and an end date.');
      return;
    }
    if (from > to) {
      setError('The start date must be on or before the end date.');
      return;
    }
    onApply(from, to);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Custom date range"
      description="Reports include records dated within the range, inclusive of both days."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="report-range-form">
            Apply range
          </Button>
        </>
      }
    >
      <form id="report-range-form" onSubmit={submit} noValidate className="space-y-3.5">
        <FormError message={error} />
        <FormGrid>
          <Field label="From" htmlFor="report-range-from" required>
            <Input id="report-range-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} max={to || undefined} />
          </Field>
          <Field label="To" htmlFor="report-range-to" required>
            <Input id="report-range-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} min={from || undefined} />
          </Field>
        </FormGrid>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Save report modal
// ---------------------------------------------------------------------------

function SaveReportModal({
  open,
  onClose,
  type,
  filters,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  type: ReportType;
  filters: Filters;
  onSaved: (report: SavedReport) => void;
}) {
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [fieldError, setFieldError] = React.useState<string | undefined>(undefined);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setName('');
    setError(null);
    setFieldError(undefined);
  }, [open]);

  const typeLabel = REPORT_TYPES.find((r) => r.id === type)?.label.replace(' Reports', '') ?? type;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFieldError(undefined);
    const clean: Record<string, string> = { from: filters.from, to: filters.to };
    if (filters.userId) clean.userId = filters.userId;
    if (filters.teamId) clean.teamId = filters.teamId;
    if (filters.pipelineId) clean.pipelineId = filters.pipelineId;
    try {
      const saved = await api<SavedReport>('/saved-reports', { method: 'POST', body: { name, reportType: type, filters: clean } });
      toast.success(`Saved “${saved.name}” to your saved reports.`);
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(
        err,
        (errs) => setFieldError(errs.name ?? errs.filters ?? errs.reportType),
        setError,
        'Unable to save report.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Save this report view"
      description="Saved reports remember the report type, period and filters so you can reopen them in one click."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="save-report-form" loading={saving} leftIcon={<Save className="h-4 w-4" />}>
            Save report
          </Button>
        </>
      }
    >
      <form id="save-report-form" onSubmit={submit} noValidate className="space-y-3.5">
        <FormError message={error} />
        <Field label="Report name" htmlFor="save-report-name" required error={fieldError} hint="For example: “Q3 enterprise pipeline review”.">
          <Input
            id="save-report-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            placeholder={`${typeLabel} · ${filters.from} → ${filters.to}`}
            autoFocus
          />
        </Field>
        <div className="rounded-[12px] border border-border bg-surface-2/60 px-3 py-2.5 text-[12.5px] text-fg-2">
          <p>
            <span className="font-semibold text-fg">{typeLabel} report</span> · {filters.from} → {filters.to}
          </p>
          <p className="mt-1 flex flex-wrap gap-1.5">
            {filters.userId ? <Badge tone="muted">Owner filter</Badge> : null}
            {filters.teamId ? <Badge tone="muted">Team filter</Badge> : null}
            {filters.pipelineId ? <Badge tone="muted">Pipeline filter</Badge> : null}
            {!filters.userId && !filters.teamId && !filters.pipelineId ? <span className="text-muted">No owner, team or pipeline filters</span> : null}
          </p>
        </div>
      </form>
    </Modal>
  );
}
