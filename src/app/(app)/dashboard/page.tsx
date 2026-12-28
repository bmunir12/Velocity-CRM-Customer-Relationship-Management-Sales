'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarDays,
  CheckSquare,
  CircleDollarSign,
  Clock,
  Goal,
  LayoutDashboard,
  Mail,
  PhoneCall,
  RefreshCw,
  Settings2,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react';
import { ChartCard, type ChartData } from '@/components/app/charts';
import { ErrorBlock, PageHeader, StatCard } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { Badge, Button, Card, Checkbox, EmptyState, Field, Modal, Select, Skeleton, Tabs } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';
import { cn, dateInputValue, formatCurrency, formatDate, formatDateTime, formatNumber, relativeTime, titleCase } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { DASHBOARD_WIDGETS } from '@/lib/constants';

interface Kpi {
  id: string;
  label: string;
  value: number;
  format: 'currency' | 'number' | 'percent' | 'days' | string;
  change: number | null;
  hint?: string;
  invert?: boolean;
  changeType?: 'percent' | 'pp';
}

interface DashboardData {
  range: { from: string; to: string; preset: string; label: string };
  currency: string;
  kpis: Kpi[];
  charts: ChartData[];
  target: { period: string; mine: number | null; myAchieved: number; orgTarget: number | null; orgAchieved: number };
  widgets: { enabled: string[]; data: Record<string, any> };
  meta: Record<string, any>;
}

const PRESETS = [
  { value: 'last_12_months', label: 'Last 12 months' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'this_quarter', label: 'This quarter' },
  { value: 'this_year', label: 'This year' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'last_90_days', label: 'Last 90 days' },
  { value: 'custom', label: 'Custom range' },
];

const KPI_ICONS: Record<string, React.ReactNode> = {
  total_revenue: <CircleDollarSign />,
  new_leads: <UserPlus />,
  qualified_leads: <Target />,
  lead_conversion: <TrendingUp />,
  deals_won: <Trophy />,
  deals_lost: <AlertTriangle />,
  win_rate: <Goal />,
  open_deals: <Activity />,
  pipeline_value: <CircleDollarSign />,
  weighted_pipeline: <TrendingUp />,
  avg_deal_size: <CircleDollarSign />,
  sales_cycle: <Clock />,
  activities_completed: <CheckSquare />,
  customers: <Users />,
};

const KPI_TONES: Record<string, 'primary' | 'accent' | 'success' | 'warning' | 'danger' | 'info'> = {
  total_revenue: 'success',
  new_leads: 'primary',
  qualified_leads: 'accent',
  lead_conversion: 'info',
  deals_won: 'success',
  deals_lost: 'danger',
  win_rate: 'primary',
  open_deals: 'info',
  pipeline_value: 'primary',
  weighted_pipeline: 'accent',
  avg_deal_size: 'success',
  sales_cycle: 'warning',
  activities_completed: 'info',
  customers: 'accent',
};

function formatKpi(kpi: Kpi, currency: string): string {
  switch (kpi.format) {
    case 'currency':
      return formatCurrency(kpi.value, currency, { compact: Math.abs(kpi.value) >= 1_000_000, decimals: 0 });
    case 'percent':
      return `${kpi.value.toFixed(1)}%`;
    case 'days':
      return `${kpi.value.toFixed(1)}d`;
    default:
      return formatNumber(kpi.value);
  }
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardPage() {
  const { me, can } = useAuth();
  const [preset, setPreset] = React.useState('last_12_months');
  const [customFrom, setCustomFrom] = React.useState(() => dateInputValue(new Date(new Date().getFullYear(), new Date().getMonth() - 2, 1)));
  const [customTo, setCustomTo] = React.useState(() => dateInputValue(new Date()));
  const [customizeOpen, setCustomizeOpen] = React.useState(false);
  const [savingWidgets, setSavingWidgets] = React.useState(false);
  const [widgetSel, setWidgetSel] = React.useState<string[]>([]);
  const [chartTab, setChartTab] = React.useState<'all' | 'performance' | 'pipeline' | 'forecast'>('all');

  const query = React.useMemo(() => {
    if (preset === 'custom') return { preset, from: customFrom, to: customTo };
    return { preset };
  }, [preset, customFrom, customTo]);

  const { data, loading, error, refresh } = useApi<DashboardData>('/dashboard', query);
  const currency = data?.currency || me?.organization?.currency || 'USD';

  React.useEffect(() => {
    if (data?.widgets?.enabled) setWidgetSel(data.widgets.enabled);
  }, [data?.widgets?.enabled]);

  const saveWidgets = async () => {
    setSavingWidgets(true);
    try {
      await api('/preferences', { method: 'PATCH', body: { dashboardWidgets: widgetSel } });
      toast.success('Dashboard layout updated.');
      setCustomizeOpen(false);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingWidgets(false);
    }
  };

  const kpis = data?.kpis ?? [];
  const charts = React.useMemo(() => data?.charts ?? [], [data]);
  const widgetData = data?.widgets?.data ?? {};
  const enabledWidgets = data?.widgets?.enabled ?? [];
  const target = data?.target;

  const targetPct = (achieved: number, goal: number | null) => (goal && goal > 0 ? Math.min(100, (achieved / goal) * 100) : 0);

  const visibleCharts = React.useMemo(() => {
    if (chartTab === 'all') return charts;
    const sets: Record<string, string[]> = {
      performance: ['revenue_overview', 'sales_performance', 'rep_performance', 'won_vs_lost'],
      pipeline: ['lead_conversion_funnel', 'deals_by_stage', 'pipeline_distribution', 'lead_source_performance'],
      forecast: ['revenue_forecast', 'recent_activities'],
    };
    return charts.filter((c) => sets[chartTab]?.includes(c.id));
  }, [charts, chartTab]);

  return (
    <div>
      <PageHeader
        icon={<LayoutDashboard className="h-5 w-5" />}
        title={`${greeting()}, ${me?.user.firstName || 'there'} 👋`}
        description={
          data ? (
            <>
              Here&apos;s how <strong className="font-semibold text-fg-2">{me?.organization?.name}</strong> is performing · {data.range.label}
            </>
          ) : (
            'Loading your revenue snapshot…'
          )
        }
        actions={
          <>
            <Button variant="secondary" onClick={refresh} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button variant="secondary" onClick={() => setCustomizeOpen(true)} leftIcon={<Settings2 className="h-4 w-4" />}>
              Customize
            </Button>
          </>
        }
      />

      {/* Range filter bar */}
      <Card className="mb-5 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[180px] flex-1 sm:max-w-[220px]">
          <Field label="Date range" htmlFor="dash-preset">
            <Select id="dash-preset" value={preset} onChange={(e) => setPreset(e.target.value)} options={PRESETS} />
          </Field>
        </div>
        {preset === 'custom' ? (
          <>
            <div className="w-full sm:w-[170px]">
              <Field label="From" htmlFor="dash-from">
                <input id="dash-from" type="date" className="vc-input" value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} />
              </Field>
            </div>
            <div className="w-full sm:w-[170px]">
              <Field label="To" htmlFor="dash-to">
                <input id="dash-to" type="date" className="vc-input" value={customTo} min={customFrom} onChange={(e) => setCustomTo(e.target.value)} />
              </Field>
            </div>
          </>
        ) : null}
        <div className="ml-auto hidden flex-wrap items-center gap-x-4 gap-y-1 pb-2 text-[12.5px] text-muted md:flex">
          {data ? (
            <>
              <span className="inline-flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" /> {formatNumber(data.meta?.emailsSent ?? 0)} emails sent</span>
              <span className="inline-flex items-center gap-1.5"><CheckSquare className="h-3.5 w-3.5" /> {formatNumber(data.meta?.tasksOpen ?? 0)} open tasks</span>
              <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" /> {formatNumber(data.meta?.upcomingEventsCount ?? 0)} upcoming events</span>
            </>
          ) : null}
        </div>
      </Card>

      {error ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : (
        <>
          {/* KPI grid */}
          <section aria-label="Key performance indicators" className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {loading && !data
              ? Array.from({ length: 10 }).map((_, i) => (
                  <Card key={i} className="p-4">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="mt-3 h-7 w-28" />
                    <Skeleton className="mt-2 h-3 w-20" />
                  </Card>
                ))
              : kpis.map((kpi) => (
                  <StatCard
                    key={kpi.id}
                    label={kpi.label}
                    value={formatKpi(kpi, currency)}
                    change={kpi.change}
                    changeType={kpi.changeType === 'pp' ? 'pp' : 'percent'}
                    hint={kpi.hint}
                    invert={kpi.invert}
                    icon={KPI_ICONS[kpi.id] ?? <Activity />}
                    tone={KPI_TONES[kpi.id] ?? 'primary'}
                  />
                ))}
          </section>

          {/* Target progress + highlights */}
          <section className="mt-5 grid gap-5 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 text-[15px] font-bold text-fg"><Target className="h-4 w-4 text-primary" /> Monthly target progress</h3>
                  <p className="mt-0.5 text-[12.5px] text-muted">Closed-won revenue for {target?.period || 'the current month'}</p>
                </div>
                {can('team.view') ? (
                  <Link href="/team" className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline">
                    Team leaderboard <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                ) : null}
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] font-semibold text-fg-2">My target</span>
                    <span className="text-[13px] font-bold text-fg">
                      {formatCurrency(target?.myAchieved ?? 0, currency, { decimals: 0 })}
                      {target?.mine ? <span className="font-medium text-muted"> / {formatCurrency(target.mine, currency, { decimals: 0 })}</span> : null}
                    </span>
                  </div>
                  {target?.mine ? (
                    <>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full bg-gradient-to-r from-[#7657F6] to-[#22D3EE]" style={{ width: `${targetPct(target.myAchieved, target.mine)}%` }} />
                      </div>
                      <p className="mt-1.5 text-[12px] text-muted">{targetPct(target.myAchieved, target.mine).toFixed(0)}% of goal achieved</p>
                    </>
                  ) : (
                    <p className="mt-2 text-[12.5px] text-muted">No personal target has been set for this month yet. An administrator can assign one under Settings → Targets.</p>
                  )}
                </div>
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] font-semibold text-fg-2">Organization</span>
                    <span className="text-[13px] font-bold text-fg">
                      {formatCurrency(target?.orgAchieved ?? 0, currency, { decimals: 0 })}
                      {target?.orgTarget ? <span className="font-medium text-muted"> / {formatCurrency(target.orgTarget, currency, { decimals: 0 })}</span> : null}
                    </span>
                  </div>
                  {target?.orgTarget ? (
                    <>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full bg-gradient-to-r from-[#16A36A] to-[#A7F3D0]" style={{ width: `${targetPct(target.orgAchieved, target.orgTarget)}%` }} />
                      </div>
                      <p className="mt-1.5 text-[12px] text-muted">{targetPct(target.orgAchieved, target.orgTarget).toFixed(0)}% of combined team target achieved</p>
                    </>
                  ) : (
                    <p className="mt-2 text-[12.5px] text-muted">No team targets have been set for this period yet.</p>
                  )}
                </div>
              </div>
            </Card>

            <Card className="relative overflow-hidden p-5">
              <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-primary/20 blur-2xl" aria-hidden="true" />
              <h3 className="flex items-center gap-2 text-[15px] font-bold text-fg"><Sparkles className="h-4 w-4 text-accent" /> All-time highlights</h3>
              <dl className="mt-4 grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-[12px] font-semibold text-muted">Deals won</dt>
                  <dd className="mt-0.5 font-display text-2xl font-extrabold text-fg">{formatNumber(data?.meta?.wonAllTime ?? 0)}</dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold text-muted">Deals lost</dt>
                  <dd className="mt-0.5 font-display text-2xl font-extrabold text-fg">{formatNumber(data?.meta?.lostAllTime ?? 0)}</dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold text-muted">Total leads</dt>
                  <dd className="mt-0.5 font-display text-2xl font-extrabold text-fg">{formatNumber(data?.meta?.leadsAllTime ?? 0)}</dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold text-muted">Companies</dt>
                  <dd className="mt-0.5 font-display text-2xl font-extrabold text-fg">{formatNumber(data?.meta?.companyCount ?? 0)}</dd>
                </div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                {can('deals.create') ? (
                  <Link href="/deals?new=1" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-hover">
                    <Target className="h-3.5 w-3.5" /> New deal
                  </Link>
                ) : null}
                {can('leads.create') ? (
                  <Link href="/leads?new=1" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border-strong px-3 text-[13px] font-semibold text-fg hover:bg-surface-2">
                    <UserPlus className="h-3.5 w-3.5" /> New lead
                  </Link>
                ) : null}
                {can('reports.view') ? (
                  <Link href="/reports" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border-strong px-3 text-[13px] font-semibold text-fg hover:bg-surface-2">
                    <TrendingUp className="h-3.5 w-3.5" /> Reports
                  </Link>
                ) : null}
              </div>
            </Card>
          </section>

          {/* Charts */}
          <section className="mt-6" aria-label="Analytics charts">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-fg">Performance analytics</h2>
              <Tabs
                ariaLabel="Chart groups"
                value={chartTab}
                onChange={(v) => setChartTab(v as typeof chartTab)}
                items={[
                  { value: 'all', label: 'All charts', count: charts.length },
                  { value: 'performance', label: 'Performance' },
                  { value: 'pipeline', label: 'Pipeline' },
                  { value: 'forecast', label: 'Forecast & activity' },
                ]}
                className="border-b-0"
                size="sm"
              />
            </div>
            {loading && !data ? (
              <div className="grid gap-5 lg:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Card key={i} className="p-5">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="mt-4 h-[260px] w-full" />
                  </Card>
                ))}
              </div>
            ) : (
              <div className="grid gap-5 lg:grid-cols-2">
                {visibleCharts.map((chart) => (
                  <ChartCard
                    key={chart.id}
                    chart={chart}
                    currency={currency}
                    height={chart.kind === 'list' ? 240 : 270}
                    className={cn((chart.id === 'revenue_overview' || chart.id === 'rep_performance') && chartTab === 'all' && 'lg:col-span-2', 'vc-animate-in')}
                  />
                ))}
                {visibleCharts.length === 0 ? (
                  <Card className="p-6 lg:col-span-2">
                    <EmptyState icon={<TrendingUp className="h-6 w-6" />} title="No charts in this group" description="Switch to another group to see more analytics." />
                  </Card>
                ) : null}
              </div>
            )}
          </section>

          {/* Widgets */}
          <section className="mt-6" aria-label="Workspace widgets">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-fg">Your workspace</h2>
              <button type="button" onClick={() => setCustomizeOpen(true)} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">
                <Settings2 className="h-3.5 w-3.5" /> Choose widgets
              </button>
            </div>
            {enabledWidgets.length === 0 ? (
              <Card className="p-6">
                <EmptyState
                  icon={<LayoutDashboard className="h-6 w-6" />}
                  title="All widgets are hidden"
                  description="Pick the widgets you want to see on your dashboard."
                  action={<Button onClick={() => setCustomizeOpen(true)} leftIcon={<Settings2 className="h-4 w-4" />}>Choose widgets</Button>}
                />
              </Card>
            ) : (
              <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
                {enabledWidgets.map((id) => (
                  <WidgetCard key={id} id={id} data={widgetData[id]} currency={currency} />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Customize widgets modal */}
      <Modal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title="Customize dashboard widgets"
        description="Choose which widgets appear in your workspace section. Charts and KPIs are always shown."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCustomizeOpen(false)} disabled={savingWidgets}>
              Cancel
            </Button>
            <Button onClick={() => void saveWidgets()} loading={savingWidgets}>
              Save layout
            </Button>
          </>
        }
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {DASHBOARD_WIDGETS.map((w) => {
            const checked = widgetSel.includes(w.id);
            return (
              <label
                key={w.id}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-[12px] border px-3.5 py-3 transition-colors',
                  checked ? 'border-primary bg-primary-soft' : 'border-border hover:bg-surface-2',
                )}
              >
                <Checkbox
                  checked={checked}
                  onChange={(c) => setWidgetSel((prev) => (c ? Array.from(new Set([...prev, w.id])) : prev.filter((x) => x !== w.id)))}
                  ariaLabel={w.label}
                />
                <span className="text-[13.5px] font-semibold text-fg">{w.label}</span>
              </label>
            );
          })}
        </div>
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setWidgetSel(DASHBOARD_WIDGETS.map((w) => w.id))}>Select all</Button>
          <Button size="sm" variant="ghost" onClick={() => setWidgetSel([])}>Clear all</Button>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

function WidgetShell({
  title,
  icon,
  href,
  linkLabel = 'View all',
  children,
  count,
}: {
  title: string;
  icon: React.ReactNode;
  href?: string;
  linkLabel?: string;
  children: React.ReactNode;
  count?: number;
}) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <h3 className="flex items-center gap-2 text-[14.5px] font-bold text-fg">
          <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-primary-soft text-primary [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>
          {title}
          {typeof count === 'number' && count > 0 ? <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[12px] font-bold text-muted">{count}</span> : null}
        </h3>
        {href ? (
          <Link href={href} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
            {linkLabel} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>
      <div className="flex-1 px-5 py-3">{children}</div>
    </Card>
  );
}

function WidgetEmpty({ label }: { label: string }) {
  return <p className="py-6 text-center text-[13px] text-muted">{label}</p>;
}

function personName(p?: { firstName?: string | null; lastName?: string | null } | null): string {
  if (!p) return 'Unassigned';
  return `${p.firstName || ''} ${p.lastName || ''}`.trim() || 'Unassigned';
}

function WidgetCard({ id, data, currency }: { id: string; data: any; currency: string }) {
  if (id === 'recent_leads') {
    const rows: any[] = Array.isArray(data) ? data : [];
    return (
      <WidgetShell title="Recent Leads" icon={<UserRound />} href="/leads" count={rows.length}>
        {rows.length === 0 ? (
          <WidgetEmpty label="No leads yet." />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-bold text-primary">
                  {`${(l.firstName || '?')[0]}${(l.lastName || '')[0] || ''}`.toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={`/leads/${l.id}`} className="block truncate text-[13.5px] font-semibold text-fg hover:text-primary">
                    {l.firstName} {l.lastName}
                  </Link>
                  <p className="truncate text-[12px] text-muted">{l.companyName || l.email || 'No company'}</p>
                </div>
                <div className="shrink-0 text-right">
                  <Badge tone={l.status === 'Qualified' || l.status === 'Converted' ? 'success' : l.status === 'Lost' || l.status === 'Unqualified' ? 'danger' : 'primary'}>{l.status}</Badge>
                  <p className="mt-1 text-[12px] text-muted">{relativeTime(l.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </WidgetShell>
    );
  }

  if (id === 'recent_deals') {
    const rows: any[] = Array.isArray(data) ? data : [];
    return (
      <WidgetShell title="Recent Deals" icon={<Target />} href="/deals" count={rows.length}>
        {rows.length === 0 ? (
          <WidgetEmpty label="No deals yet." />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((d) => (
              <li key={d.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: d.stage?.color || 'var(--primary)' }} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <Link href={`/deals/${d.id}`} className="block truncate text-[13.5px] font-semibold text-fg hover:text-primary">
                    {d.name}
                  </Link>
                  <p className="truncate text-[12px] text-muted">
                    {d.owner ? personName(d.owner) : 'Unassigned'} · {d.stage?.name || 'No stage'}
                  </p>
                </div>
                <span className="shrink-0 text-[13px] font-bold tabular-nums text-fg">{formatCurrency(d.value, d.currency || currency, { compact: true })}</span>
              </li>
            ))}
          </ul>
        )}
      </WidgetShell>
    );
  }

  if (id === 'upcoming_activities') {
    const rows: any[] = Array.isArray(data) ? data : [];
    return (
      <WidgetShell title="Upcoming Activities" icon={<PhoneCall />} href="/activities" count={rows.length}>
        {rows.length === 0 ? (
          <WidgetEmpty label="Nothing scheduled. You're all clear." />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((a) => (
              <li key={a.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-accent-soft text-accent">
                  <PhoneCall className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-fg">{a.title}</p>
                  <p className="truncate text-[12px] text-muted">
                    {titleCase(a.type)} · {a.dueAt ? formatDateTime(a.dueAt) : 'No due date'}
                    {a.lead ? ` · ${a.lead.firstName} ${a.lead.lastName}` : a.deal ? ` · ${a.deal.name}` : ''}
                  </p>
                </div>
                <Badge tone={a.status === 'IN_PROGRESS' ? 'warning' : 'primary'}>{titleCase(a.status)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </WidgetShell>
    );
  }

  if (id === 'overdue_tasks') {
    const rows: any[] = Array.isArray(data) ? data : [];
    return (
      <WidgetShell title="Overdue Tasks" icon={<AlertTriangle />} href="/tasks" count={rows.length}>
        {rows.length === 0 ? (
          <WidgetEmpty label="No overdue tasks — great work!" />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-danger-soft text-danger">
                  <CheckSquare className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <Link href="/tasks" className="block truncate text-[13.5px] font-semibold text-fg hover:text-primary">
                    {t.title}
                  </Link>
                  <p className="truncate text-[12px] text-danger">
                    Due {t.dueDate ? formatDate(t.dueDate, { time: false }) : '—'} · {t.assignedTo ? personName(t.assignedTo) : 'Unassigned'}
                  </p>
                </div>
                <Badge tone={t.priority === 'URGENT' || t.priority === 'HIGH' ? 'danger' : 'muted'}>{titleCase(t.priority)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </WidgetShell>
    );
  }

  if (id === 'upcoming_meetings') {
    const rows: any[] = Array.isArray(data) ? data : [];
    return (
      <WidgetShell title="Upcoming Meetings" icon={<CalendarDays />} href="/calendar" count={rows.length}>
        {rows.length === 0 ? (
          <WidgetEmpty label="No upcoming meetings on the calendar." />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((e) => (
              <li key={e.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-[10px] bg-primary-soft leading-none text-primary">
                  <span className="text-[12px] font-bold uppercase">{formatDate(e.startAt, { short: true, year: false }).split(' ')[0]}</span>
                  <span className="text-[14px] font-extrabold">{new Date(e.startAt).getDate()}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-fg">{e.title}</p>
                  <p className="truncate text-[12px] text-muted">
                    {formatDateTime(e.startAt)}
                    {e.location ? ` · ${e.location}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </WidgetShell>
    );
  }

  if (id === 'notifications') {
    const rows: any[] = Array.isArray(data) ? data : [];
    return (
      <WidgetShell title="Notifications" icon={<Bell />} href="/notifications" count={rows.filter((n) => !n.readAt).length}>
        {rows.length === 0 ? (
          <WidgetEmpty label="You're all caught up." />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((n) => (
              <li key={n.id} className={cn('flex items-start gap-3 py-2.5 first:pt-0 last:pb-0', !n.readAt && '')}>
                <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-border-strong' : 'bg-primary')} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  {n.link ? (
                    <Link href={n.link} className="block truncate text-[13.5px] font-semibold text-fg hover:text-primary">{n.title}</Link>
                  ) : (
                    <p className="truncate text-[13.5px] font-semibold text-fg">{n.title}</p>
                  )}
                  {n.body ? <p className="line-clamp-2 text-[12px] text-muted">{n.body}</p> : null}
                  <p className="mt-0.5 text-[12px] text-muted">{relativeTime(n.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </WidgetShell>
    );
  }

  if (id === 'top_reps') {
    const rows: any[] = Array.isArray(data) ? data : [];
    return (
      <WidgetShell title="Top Sales Representatives" icon={<Trophy />} href="/team" linkLabel="Leaderboard" count={rows.length}>
        {rows.length === 0 ? (
          <WidgetEmpty label="No sales activity in this period yet." />
        ) : (
          <ol className="space-y-3">
            {rows.map((r, i) => (
              <li key={r.name} className="flex items-center gap-3">
                <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold', i === 0 ? 'bg-warning-soft text-warning' : i === 1 ? 'bg-surface-3 text-fg-2' : i === 2 ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-muted')}>
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-fg">{r.name}</p>
                  <p className="text-[12px] text-muted">{r.won} won · {Number(r.winRate || 0).toFixed(0)}% win rate · {formatCurrency(r.pipeline || 0, currency, { compact: true })} pipeline</p>
                </div>
                <span className="shrink-0 text-[13px] font-bold tabular-nums text-success">{formatCurrency(r.revenue || 0, currency, { compact: true })}</span>
              </li>
            ))}
          </ol>
        )}
      </WidgetShell>
    );
  }

  // recent_interactions
  const rows: any[] = Array.isArray(data) ? data : [];
  return (
    <WidgetShell title="Recent Customer Interactions" icon={<Activity />} href="/activities" count={rows.length}>
      {rows.length === 0 ? (
        <WidgetEmpty label="No interactions logged yet." />
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((a) => (
            <li key={a.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-surface-3 text-fg-2">
                <Activity className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-fg">{a.title}</p>
                <p className="truncate text-[12px] text-muted">
                  {titleCase(a.type)}
                  {a.assignedTo ? ` · ${personName(a.assignedTo)}` : ''}
                  {a.createdAt ? ` · ${relativeTime(a.createdAt)}` : ''}
                </p>
              </div>
              <Badge tone={a.status === 'COMPLETED' ? 'success' : a.status === 'CANCELLED' ? 'muted' : 'primary'}>{titleCase(a.status)}</Badge>
            </li>
          ))}
        </ul>
      )}
    </WidgetShell>
  );
}
