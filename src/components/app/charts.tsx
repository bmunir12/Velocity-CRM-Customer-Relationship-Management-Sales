'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, Minus, PhoneCall, Users, CalendarClock, Mail, StickyNote, CheckSquare, Activity } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui';
import { cn, formatCurrency, formatDateTime, formatNumber, titleCase } from '@/lib/client/format';

export interface ChartSeries {
  key: string;
  label: string;
}

export interface ChartData {
  id: string;
  title: string;
  kind: 'area' | 'bar' | 'donut' | 'funnel' | 'list';
  data: Array<Record<string, any>>;
  series?: ChartSeries[];
  note?: string;
}

const SERIES_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
const FALLBACK_COLORS = ['#7657F6', '#22D3EE', '#16A36A', '#F59E0B', '#EC4899', '#8B5CF6', '#0EA5E9', '#EF4444', '#A78BFA', '#14B8A6'];

function compactNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  return String(Math.round(value * 100) / 100);
}

function isCurrencyKey(key: string, series: ChartSeries[] | undefined, sample: unknown): boolean {
  if (sample && typeof sample === 'number' && !Number.isInteger(sample)) return true;
  const label = series?.find((s) => s.key === key)?.label.toLowerCase() || '';
  return /revenue|value|pipeline|forecast|gross|amount/.test(key.toLowerCase()) || /revenue|value|pipeline|forecast|gross|amount/.test(label);
}

function ChartTooltip({
  active,
  payload,
  label,
  currency,
  series,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; payload?: Record<string, any>; dataKey?: string | number; color?: string }>;
  label?: string | number;
  currency: string;
  series?: ChartSeries[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="vc-panel min-w-[160px] px-3 py-2.5 text-[12.5px] shadow-lg" style={{ borderRadius: 12 }}>
      {label !== undefined ? <p className="mb-1.5 font-bold text-fg">{label}</p> : null}
      <div className="space-y-1">
        {payload.map((p, i) => {
          const key = String(p.dataKey ?? '');
          const name = series?.find((s) => s.key === key)?.label || p.name || key;
          const num = typeof p.value === 'number' ? p.value : Number(p.value);
          const currencyValue = isCurrencyKey(key, series, p.value);
          return (
            <div key={i} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted">
                <span className="h-2 w-2 rounded-full" style={{ background: p.color || SERIES_COLORS[i % SERIES_COLORS.length] }} aria-hidden="true" />
                {name}
              </span>
              <span className="font-semibold tabular-nums text-fg">
                {Number.isFinite(num) ? (currencyValue ? formatCurrency(num, currency, { compact: Math.abs(num) >= 10_000 }) : formatNumber(num)) : String(p.value)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChartLegend({ series }: { series: ChartSeries[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {series.map((s, i) => (
        <span key={s.key} className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} aria-hidden="true" />
          {s.label}
        </span>
      ))}
    </div>
  );
}

const ACTIVITY_ICONS: Record<string, React.ReactNode> = {
  CALL: <PhoneCall className="h-3.5 w-3.5" />,
  MEETING: <Users className="h-3.5 w-3.5" />,
  EMAIL: <Mail className="h-3.5 w-3.5" />,
  TASK: <CheckSquare className="h-3.5 w-3.5" />,
  FOLLOW_UP: <CalendarClock className="h-3.5 w-3.5" />,
  NOTE: <StickyNote className="h-3.5 w-3.5" />,
};

export function ChartRenderer({ chart, currency = 'USD', height = 260 }: { chart: ChartData; currency?: string; height?: number }) {
  const data = chart.data || [];

  if (!data || data.length === 0) {
    return (
      <div style={{ height }} className="flex items-center justify-center">
        <EmptyState icon={<Activity className="h-6 w-6" />} title="No data for this period" description="Try a wider date range or add new records to see this chart come to life." className="!py-4" />
      </div>
    );
  }

  if (chart.kind === 'area' || chart.kind === 'bar') {
    const series = chart.series && chart.series.length > 0 ? chart.series : [{ key: 'value', label: 'Value' }];
    const hasRowColor = chart.kind === 'bar' && series.length === 1 && data.some((d) => typeof d.color === 'string' || typeof d.fill === 'string');
    const currencyAxis = series.some((s) => isCurrencyKey(s.key, series, data.find((d) => typeof d[s.key] === 'number')?.[s.key]));
    return (
      <div>
        <div style={{ width: '100%', height }}>
          <ResponsiveContainer width="100%" height="100%">
            {chart.kind === 'area' ? (
              <AreaChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <defs>
                  {series.map((s, i) => (
                    <linearGradient key={s.key} id={`grad-${chart.id}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={SERIES_COLORS[i % SERIES_COLORS.length]} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={SERIES_COLORS[i % SERIES_COLORS.length]} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
                <YAxis tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} axisLine={false} tickLine={false} tickFormatter={(v) => (currencyAxis ? `${compactNumber(Number(v))}` : compactNumber(Number(v)))} width={52} />
                <Tooltip content={<ChartTooltip currency={currency} series={series} />} cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }} />
                {series.map((s, i) => (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                    strokeWidth={2.2}
                    fill={`url(#grad-${chart.id}-${s.key})`}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                ))}
              </AreaChart>
            ) : (
              <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} axisLine={false} tickLine={false} interval={0} angle={data.length > 7 ? -25 : 0} textAnchor={data.length > 7 ? 'end' : 'middle'} height={data.length > 7 ? 54 : 30} tickFormatter={(v) => (String(v).length > 18 ? `${String(v).slice(0, 17)}…` : String(v))} />
                <YAxis tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} axisLine={false} tickLine={false} tickFormatter={(v) => compactNumber(Number(v))} width={48} allowDecimals={false} />
                <Tooltip content={<ChartTooltip currency={currency} series={series} />} cursor={{ fill: 'var(--surface-3)', opacity: 0.5 }} />
                {series.map((s, i) => (
                  <Bar key={s.key} dataKey={s.key} name={s.label} radius={[5, 5, 0, 0]} maxBarSize={44} fill={SERIES_COLORS[i % SERIES_COLORS.length]} isAnimationActive={false}>
                    {hasRowColor
                      ? data.map((d, idx) => <Cell key={idx} fill={typeof d.color === 'string' ? d.color : typeof d.fill === 'string' ? d.fill : FALLBACK_COLORS[idx % FALLBACK_COLORS.length]} />)
                      : null}
                  </Bar>
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
        {series.length > 1 && !hasRowColor ? (
          <div className="mt-3 flex justify-center">
            <ChartLegend series={series} />
          </div>
        ) : null}
      </div>
    );
  }

  if (chart.kind === 'donut') {
    const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
    return (
      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <div style={{ width: 190, height: 190 }} className="relative shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={86} paddingAngle={2} strokeWidth={0} isAnimationActive={false}>
                {data.map((d, i) => (
                  <Cell key={i} fill={typeof d.color === 'string' ? d.color : FALLBACK_COLORS[i % FALLBACK_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const p = payload[0].payload as Record<string, any>;
                  return (
                    <div className="vc-panel px-3 py-2 text-[12.5px]" style={{ borderRadius: 12 }}>
                      <p className="font-bold text-fg">{p.name}</p>
                      <p className="mt-0.5 text-muted">
                        <span className="font-semibold text-fg">{formatCurrency(Number(p.value) || 0, currency)}</span>
                        {total > 0 ? ` · ${((Number(p.value) / total) * 100).toFixed(1)}%` : ''}
                      </p>
                    </div>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-muted">Total</span>
            <span className="font-display text-[15px] font-extrabold text-fg">{formatCurrency(total, currency, { compact: true })}</span>
          </div>
        </div>
        <ul className="min-w-0 flex-1 space-y-2">
          {data.map((d, i) => {
            const value = Number(d.value) || 0;
            const pct = total > 0 ? (value / total) * 100 : 0;
            return (
              <li key={String(d.name)} className="flex items-center gap-2.5 text-[13px]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: typeof d.color === 'string' ? d.color : FALLBACK_COLORS[i % FALLBACK_COLORS.length] }} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-fg-2">{d.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-fg">{formatCurrency(value, currency, { compact: true })}</span>
                <span className="w-11 shrink-0 text-right text-[12px] tabular-nums text-muted">{pct.toFixed(1)}%</span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  if (chart.kind === 'funnel') {
    const max = Math.max(1, ...data.map((d) => Number(d.value) || 0));
    return (
      <div className="space-y-3.5">
        {data.map((d, i) => {
          const value = Number(d.value) || 0;
          const width = Math.max(8, (value / max) * 100);
          const colors = ['#7657F6', '#6C63F2', '#4F8FE8', '#22D3EE', '#16A36A'];
          return (
            <div key={String(d.name)}>
              <div className="mb-1 flex items-center justify-between gap-3 text-[13px]">
                <span className="font-semibold text-fg-2">{d.name}</span>
                <span className="flex items-center gap-2.5">
                  <span className="font-bold tabular-nums text-fg">{formatNumber(value)}</span>
                  {i > 0 ? (
                    <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-muted">{Number(d.conversion ?? 0).toFixed(1)}% of previous</span>
                  ) : (
                    <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[12px] font-semibold text-primary">100%</span>
                  )}
                </span>
              </div>
              <div className="h-8 w-full overflow-hidden rounded-[9px] bg-surface-3">
                <div
                  className="flex h-full items-center rounded-[9px] px-2.5 text-[12px] font-bold text-white transition-all"
                  style={{ width: `${width}%`, background: `linear-gradient(90deg, ${colors[i % colors.length]}, ${colors[(i + 1) % colors.length]})` }}
                >
                  {width > 22 ? formatNumber(value) : ''}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // list
  return (
    <ul className="divide-y divide-border">
      {data.map((row, i) => (
        <li key={String(row.id ?? i)} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
            {ACTIVITY_ICONS[String(row.type || '')] ?? <Activity className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-fg">{row.title}</p>
            <p className="mt-0.5 truncate text-[12px] text-muted">
              {titleCase(String(row.type || ''))}
              {row.owner ? ` · ${row.owner}` : ''}
              {row.at ? ` · ${formatDateTime(row.at)}` : ''}
            </p>
          </div>
          {row.related?.href ? (
            <Link href={row.related.href} className="hidden max-w-[140px] truncate text-[12px] font-semibold text-primary hover:underline sm:block">
              {row.related.label}
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function ChartCard({
  chart,
  currency = 'USD',
  height = 260,
  className,
  action,
  footer,
}: {
  chart: ChartData;
  currency?: string;
  height?: number;
  className?: string;
  action?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Card className={cn('p-5', className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-[15px] font-bold text-fg">{chart.title}</h3>
        {action}
      </div>
      <ChartRenderer chart={chart} currency={currency} height={height} />
      {chart.note ? <p className="mt-3 text-[12px] leading-relaxed text-muted">{chart.note}</p> : null}
      {footer}
    </Card>
  );
}

export function TrendPill({ value, invert, suffix = '%' }: { value: number | null | undefined; invert?: boolean; suffix?: string }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-muted"><Minus className="h-3 w-3" /> n/a</span>;
  }
  const up = value > 0;
  const down = value < 0;
  const good = invert ? down : up;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[12px] font-bold', good ? 'text-success' : down || up ? 'text-danger' : 'text-muted')}>
      {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : down ? <ArrowDownRight className="h-3.5 w-3.5" /> : <Minus className="h-3 w-3" />}
      {Math.abs(value).toFixed(1)}
      {suffix}
    </span>
  );
}
