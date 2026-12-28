'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  MapPin,
  Plus,
  Repeat,
  Users,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, EmptyState, Select, Skeleton, Tabs } from '@/components/ui';
import { ErrorBlock, PageHeader } from '@/components/app/common';
import { EventDetailModal, EventFormModal, eventTypeStyle, type EventRecord } from '@/components/app/event-forms';
import { useAuth } from '@/components/app/auth-provider';
import { cn, dateInputValue, formatDate } from '@/lib/client/format';
import { useList } from '@/lib/client/hooks';
import { EVENT_TYPES, EVENT_TYPE_LABELS } from '@/lib/constants';

type CalendarView = 'month' | 'week' | 'day' | 'agenda';

interface EventRow extends EventRecord {
  isRecurring?: boolean;
  seriesStartAt?: string;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function startOfWeek(d: Date) {
  const s = startOfDay(d);
  return addDays(s, -s.getDay());
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function rangeFor(view: CalendarView, anchor: Date): { from: Date; to: Date; title: string; days: Date[] } {
  if (view === 'day') {
    const from = startOfDay(anchor);
    const to = addDays(from, 1);
    return { from, to, title: anchor.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), days: [from] };
  }
  if (view === 'week') {
    const from = startOfWeek(anchor);
    const to = addDays(from, 7);
    const end = addDays(to, -1);
    const sameMonth = from.getMonth() === end.getMonth();
    const title = sameMonth
      ? `${from.toLocaleDateString('en-US', { month: 'long' })} ${from.getDate()} – ${end.getDate()}, ${end.getFullYear()}`
      : `${from.toLocaleDateString('en-US', { month: 'short' })} ${from.getDate()} – ${end.toLocaleDateString('en-US', { month: 'short' })} ${end.getDate()}, ${end.getFullYear()}`;
    return { from, to, title, days: Array.from({ length: 7 }, (_, i) => addDays(from, i)) };
  }
  if (view === 'month') {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const from = startOfWeek(first);
    const to = addDays(from, 42);
    return { from, to, title: first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), days: Array.from({ length: 42 }, (_, i) => addDays(from, i)) };
  }
  const from = startOfDay(anchor);
  const to = addDays(from, 60);
  return { from, to, title: 'Next 60 days', days: [] };
}

export default function CalendarClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useAuth();

  const initialView = ['month', 'week', 'day', 'agenda'].includes(searchParams.get('view') ?? '') ? (searchParams.get('view') as CalendarView) : 'month';
  const [view, setView] = React.useState<CalendarView>(initialView);
  const [anchor, setAnchor] = React.useState<Date>(() => {
    const d = searchParams.get('date');
    if (d) {
      const parsed = new Date(`${d}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return startOfDay(new Date());
  });
  const [scope, setScope] = React.useState<'all' | 'mine'>('all');
  const [type, setType] = React.useState('');

  const [detail, setDetail] = React.useState<{ id: string; occurrenceStart?: string } | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<EventRecord | null>(null);
  const [formDefaults, setFormDefaults] = React.useState<{ date?: string } | undefined>(undefined);

  // Quick-create (?new=1) and deep-link (?event=id) handling
  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormDefaults({ date: dateInputValue(anchor) });
      setFormOpen(true);
      const params = new URLSearchParams(searchParams.toString());
      params.delete('new');
      const next = params.toString();
      router.replace(next ? `/calendar?${next}` : '/calendar');
    } else if (searchParams.get('event')) {
      setDetail({ id: searchParams.get('event') as string });
      const params = new URLSearchParams(searchParams.toString());
      params.delete('event');
      const next = params.toString();
      router.replace(next ? `/calendar?${next}` : '/calendar');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Reflect view/date in URL for shareable links
  React.useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (view === 'month') params.delete('view');
    else params.set('view', view);
    if (view === 'agenda' || sameDay(anchor, new Date())) params.delete('date');
    else params.set('date', dateInputValue(anchor));
    const next = params.toString();
    const current = searchParams.toString();
    if (next !== current) router.replace(next ? `/calendar?${next}` : '/calendar', { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, anchor]);

  const range = React.useMemo(() => rangeFor(view, anchor), [view, anchor]);
  const eventsRes = useList<EventRow>('/events', {
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    scope: scope === 'mine' ? 'mine' : undefined,
    type: type || undefined,
    pageSize: 500,
  });
  const events = eventsRes.rows;

  const byDay = React.useMemo(() => {
    const map = new Map<string, EventRow[]>();
    for (const e of events) {
      const key = dateInputValue(e.startAt);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    for (const list of map.values()) list.sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
    return map;
  }, [events]);

  const todayKey = dateInputValue(new Date());

  const shift = (dir: -1 | 1) => {
    if (view === 'day') setAnchor((d) => addDays(d, dir));
    else if (view === 'week') setAnchor((d) => addDays(d, dir * 7));
    else if (view === 'month') setAnchor((d) => new Date(d.getFullYear(), d.getMonth() + dir, 1));
    else setAnchor((d) => addDays(d, dir * 30));
  };

  const openNew = (date?: Date, hour?: number, minute?: number) => {
    setEditing(null);
    setFormDefaults({ date: dateInputValue(date ?? anchor), ...(hour != null ? { hour, minute: minute ?? 0 } : {}) } as any);
    setFormOpen(true);
  };

  const openDetail = (e: EventRow) => setDetail({ id: e.id, occurrenceStart: e.isRecurring ? e.startAt : undefined });

  const openEdit = (ev: EventRecord) => {
    setDetail(null);
    setEditing(ev);
    setFormOpen(true);
  };

  const canCreate = can('calendar.create');
  const loading = eventsRes.loading;

  return (
    <div>
      <PageHeader
        icon={<CalendarDays className="h-5 w-5" />}
        title="Calendar"
        description="Plan meetings, calls and follow-ups across day, week, month and agenda views. Recurring events expand automatically and invited teammates are notified."
        actions={
          canCreate ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => openNew()}>
              New event
            </Button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          ariaLabel="Calendar views"
          value={view}
          onChange={(v) => setView(v as CalendarView)}
          items={[
            { value: 'day', label: 'Day' },
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
            { value: 'agenda', label: 'Agenda' },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="icon-sm" aria-label="Previous period" onClick={() => shift(-1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setAnchor(startOfDay(new Date()))}>
              Today
            </Button>
            <Button variant="secondary" size="icon-sm" aria-label="Next period" onClick={() => shift(1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Select aria-label="Filter by event type" value={type} onChange={(e) => setType(e.target.value)} className="h-10 w-[140px] text-[13px]">
            <option value="">All types</option>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by calendar" value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'mine')} className="h-10 w-[140px] text-[13px]">
            <option value="all">Everyone</option>
            <option value="mine">My events</option>
          </Select>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-extrabold text-fg">{range.title}</h2>
        <div className="flex items-center gap-3 text-[12px] text-muted">
          {EVENT_TYPES.map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5">
              <span className={cn('h-2 w-2 rounded-full', eventTypeStyle(t).dot)} aria-hidden="true" />
              {EVENT_TYPE_LABELS[t]}
            </span>
          ))}
          <span className="text-[12px]">· {events.length} event{events.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {eventsRes.error ? (
        <Card>
          <ErrorBlock message={eventsRes.error} onRetry={eventsRes.refresh} />
        </Card>
      ) : view === 'month' ? (
        loading && events.length === 0 ? (
          <Skeleton className="h-[600px] w-full rounded-[16px]" />
        ) : (
          <Card className="overflow-hidden">
            <div className="grid grid-cols-7 border-b border-border bg-surface-2/60">
              {DAY_NAMES.map((d) => (
                <div key={d} className="px-2 py-2 text-center text-[12px] font-bold uppercase tracking-wide text-muted">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {range.days.map((d) => {
                const key = dateInputValue(d);
                const inMonth = d.getMonth() === anchor.getMonth() && d.getFullYear() === anchor.getFullYear();
                const isToday = key === todayKey;
                const list = byDay.get(key) ?? [];
                return (
                  <div
                    key={key}
                    className={cn('group relative min-h-[112px] border-b border-r border-border p-1.5 sm:min-h-[128px]', !inMonth && 'bg-surface-2/50')}
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          setAnchor(d);
                          setView('day');
                        }}
                        className={cn(
                          'flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] font-bold tabular-nums transition-colors',
                          isToday ? 'bg-primary text-white' : inMonth ? 'text-fg hover:bg-primary-soft hover:text-primary' : 'text-muted hover:bg-surface-3',
                        )}
                        title={`Open ${formatDate(d)}`}
                      >
                        {d.getDate()}
                      </button>
                      {canCreate ? (
                        <button
                          type="button"
                          onClick={() => openNew(d)}
                          aria-label={`Add event on ${formatDate(d)}`}
                          className="flex h-5 w-5 items-center justify-center rounded-md text-muted opacity-0 transition-opacity hover:bg-primary-soft hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      {list.slice(0, 3).map((e, idx) => {
                        const st = eventTypeStyle(e.type);
                        return (
                          <button
                            key={`${e.id}-${e.startAt}-${idx}`}
                            type="button"
                            onClick={() => openDetail(e)}
                            className={cn('flex w-full items-center gap-1 truncate rounded-md border px-1.5 py-0.5 text-left text-[12px] font-semibold transition-opacity hover:opacity-80', st.chip)}
                            title={e.title}
                          >
                            {!e.allDay ? <span className="shrink-0 tabular-nums opacity-75">{new Date(e.startAt).toLocaleTimeString('en-US', { hour: 'numeric' })}</span> : null}
                            <span className="truncate">{e.title}</span>
                            {e.isRecurring ? <Repeat className="ml-auto h-2.5 w-2.5 shrink-0" /> : null}
                          </button>
                        );
                      })}
                      {list.length > 3 ? (
                        <button type="button" onClick={() => { setAnchor(d); setView('day'); }} className="px-1.5 text-[12px] font-semibold text-primary hover:underline">
                          +{list.length - 3} more
                        </button>
                      ) : null}
                    </div>
                    {list.length === 0 && canCreate ? (
                      <button
                        type="button"
                        onClick={() => openNew(d)}
                        aria-label={`Schedule an event on ${formatDate(d)}`}
                        className="absolute inset-x-1.5 bottom-1.5 top-8 rounded-[8px] text-left text-[12px] text-muted opacity-0 transition-opacity hover:border hover:border-dashed hover:border-primary/40 hover:bg-primary-soft/40 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <span className="sr-only">Add event</span>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Card>
        )
      ) : view === 'week' ? (
        loading && events.length === 0 ? (
          <Skeleton className="h-[480px] w-full rounded-[16px]" />
        ) : (
          <div className="grid gap-3 lg:grid-cols-7">
            {range.days.map((d) => {
              const key = dateInputValue(d);
              const list = byDay.get(key) ?? [];
              const isToday = key === todayKey;
              return (
                <Card key={key} className={cn('flex min-h-[260px] flex-col overflow-hidden', isToday && 'border-primary/50 ring-1 ring-primary/20')}>
                  <div className={cn('flex items-center justify-between border-b border-border px-3 py-2.5', isToday ? 'bg-primary-soft' : 'bg-surface-2/60')}>
                    <div>
                      <p className={cn('text-[12px] font-bold uppercase tracking-wide', isToday ? 'text-primary' : 'text-muted')}>{DAY_NAMES[d.getDay()]}</p>
                      <p className={cn('text-[17px] font-extrabold tabular-nums', isToday ? 'text-primary' : 'text-fg')}>{d.getDate()}</p>
                    </div>
                    {canCreate ? (
                      <button type="button" onClick={() => openNew(d)} aria-label={`Add event on ${formatDate(d)}`} className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-primary-soft hover:text-primary">
                        <Plus className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-2">
                    {list.length === 0 ? (
                      <button type="button" disabled={!canCreate} onClick={() => openNew(d)} className="flex flex-1 items-center justify-center rounded-[10px] border border-dashed border-border-strong px-2 py-4 text-[12px] text-muted enabled:hover:border-primary/40 enabled:hover:text-primary">
                        No events
                      </button>
                    ) : (
                      list.map((e, idx) => {
                        const st = eventTypeStyle(e.type);
                        return (
                          <button key={`${e.id}-${e.startAt}-${idx}`} type="button" onClick={() => openDetail(e)} className={cn('rounded-[10px] border p-2 text-left transition-shadow hover:shadow-sm', st.chip)}>
                            <p className="flex items-center gap-1 text-[12px] font-bold tabular-nums opacity-80">
                              <Clock className="h-3 w-3" /> {e.allDay ? 'All day' : timeLabel(e.startAt)}
                              {e.isRecurring ? <Repeat className="ml-auto h-3 w-3" /> : null}
                            </p>
                            <p className="mt-0.5 line-clamp-2 text-[12.5px] font-bold leading-snug">{e.title}</p>
                            {e.location ? <p className="mt-0.5 truncate text-[12px] opacity-75">{e.location}</p> : null}
                          </button>
                        );
                      })
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : view === 'day' ? (
        loading && events.length === 0 ? (
          <Skeleton className="h-[420px] w-full rounded-[16px]" />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-surface-2/60 px-4 py-3">
              <div>
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">{DAY_NAMES_LONG[anchor.getDay()]}</p>
                <p className="text-[15px] font-extrabold text-fg">{formatDate(anchor)}</p>
              </div>
              <span className="text-[12.5px] text-muted">{(byDay.get(dateInputValue(anchor)) ?? []).length} event(s)</span>
            </div>
            {(byDay.get(dateInputValue(anchor)) ?? []).length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="h-6 w-6" />}
                title="Nothing scheduled"
                description="There are no events on this day. Schedule a meeting, call or follow-up to fill your calendar."
                action={
                  canCreate ? (
                    <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => openNew(anchor)}>
                      New event
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className="divide-y divide-border">
                {(byDay.get(dateInputValue(anchor)) ?? []).map((e, idx) => {
                  const st = eventTypeStyle(e.type);
                  return (
                    <li key={`${e.id}-${e.startAt}-${idx}`}>
                      <button type="button" onClick={() => openDetail(e)} className="flex w-full items-stretch gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2/60 sm:gap-4">
                        <div className={cn('w-1 shrink-0 rounded-full', st.bar)} aria-hidden="true" />
                        <div className="w-[92px] shrink-0 text-[12.5px] font-semibold tabular-nums text-fg-2">
                          <p>{e.allDay ? 'All day' : timeLabel(e.startAt)}</p>
                          {!e.allDay && e.endAt ? <p className="text-[12px] text-muted">to {timeLabel(e.endAt)}</p> : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-bold text-fg">{e.title}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                            <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[12px] font-bold', st.chip)}>{EVENT_TYPE_LABELS[e.type] ?? e.type}</span>
                            {e.isRecurring ? (
                              <span className="inline-flex items-center gap-1">
                                <Repeat className="h-3 w-3" /> Recurring
                              </span>
                            ) : null}
                            {e.location ? (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3 w-3" /> {e.location}
                              </span>
                            ) : null}
                            {(e.attendees?.length ?? 0) > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3 w-3" /> {e.attendees!.length}
                              </span>
                            ) : null}
                            {e.deal ? <span className="truncate">Deal: {e.deal.name}</span> : e.company ? <span className="truncate">Company: {e.company.name}</span> : e.contact ? <span className="truncate">Contact: {e.contact.firstName} {e.contact.lastName}</span> : e.lead ? <span className="truncate">Lead: {e.lead.firstName} {e.lead.lastName}</span> : null}
                          </div>
                          {e.description ? <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-fg-2">{e.description}</p> : null}
                        </div>
                        {e.owner ? <Avatar name={`${e.owner.firstName} ${e.owner.lastName}`} src={e.owner.avatarUrl} size="sm" className="hidden sm:inline-flex" /> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )
      ) : (
        // Agenda
        loading && events.length === 0 ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-[14px]" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <Card>
            <EmptyState
              icon={<List className="h-6 w-6" />}
              title="No upcoming events"
              description="Events scheduled in the next 60 days will appear here in chronological order."
              action={
                canCreate ? (
                  <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => openNew()}>
                    New event
                  </Button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <div className="space-y-5">
            {[...byDay.entries()].map(([key, list]) => {
              const d = new Date(`${key}T00:00:00`);
              const isToday = key === todayKey;
              return (
                <section key={key} aria-label={formatDate(d)}>
                  <div className="mb-2 flex items-center gap-3">
                    <span className={cn('flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-[12px] text-[12px] font-bold uppercase leading-none', isToday ? 'bg-primary text-white' : 'bg-surface-3 text-fg-2')}>
                      <span>{DAY_NAMES[d.getDay()]}</span>
                      <span className="text-[15px] font-extrabold tabular-nums">{d.getDate()}</span>
                    </span>
                    <div>
                      <h3 className="text-[14px] font-bold text-fg">
                        {isToday ? 'Today · ' : ''}
                        {d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                      </h3>
                      <p className="text-[12px] text-muted">
                        {list.length} event{list.length === 1 ? '' : 's'}
                      </p>
                    </div>
                  </div>
                  <Card className="overflow-hidden">
                    <ul className="divide-y divide-border">
                      {list.map((e, idx) => {
                        const st = eventTypeStyle(e.type);
                        return (
                          <li key={`${e.id}-${e.startAt}-${idx}`}>
                            <button type="button" onClick={() => openDetail(e)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2/60">
                              <span className={cn('h-9 w-1 shrink-0 rounded-full', st.bar)} aria-hidden="true" />
                              <span className="w-[84px] shrink-0 text-[12.5px] font-bold tabular-nums text-fg-2">{e.allDay ? 'All day' : timeLabel(e.startAt)}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13.5px] font-bold text-fg">{e.title}</span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-muted">
                                  <span>{EVENT_TYPE_LABELS[e.type] ?? e.type}</span>
                                  {e.location ? <span className="truncate">· {e.location}</span> : null}
                                  {e.company ? <span className="truncate">· {e.company.name}</span> : e.deal ? <span className="truncate">· {e.deal.name}</span> : null}
                                  {e.isRecurring ? <Repeat className="h-3 w-3" /> : null}
                                </span>
                              </span>
                              <Badge tone="muted" className="hidden shrink-0 sm:inline-flex">
                                {e.attendees?.length ?? 0} attendee{(e.attendees?.length ?? 0) === 1 ? '' : 's'}
                              </Badge>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                </section>
              );
            })}
          </div>
        )
      )}

      <EventFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        event={editing}
        defaults={formDefaults}
        onSaved={() => eventsRes.refresh()}
      />

      <EventDetailModal
        eventId={detail?.id ?? null}
        occurrenceStart={detail?.occurrenceStart}
        onClose={() => setDetail(null)}
        onChanged={() => eventsRes.refresh()}
        onEdit={openEdit}
      />
    </div>
  );
}
