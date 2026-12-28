'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  Activity,
  Award,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Info,
  Medal,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, ConfirmDialog, DropdownMenu, EmptyState, Input, Skeleton } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, useDirectory, type ColumnDef } from '@/components/app/common';
import { TargetFormModal, TeamFormModal, currentPeriod, periodLabel, shiftPeriod, type TargetRow, type TeamRow } from '@/components/app/team-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatCurrency, formatPercent } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface LeaderboardRow {
  userId: string;
  user: { id?: string; firstName: string; lastName: string; email?: string; avatarUrl?: string | null };
  role: string;
  title: string | null;
  revenue: number;
  dealsWon: number;
  dealsLost: number;
  winRate: number;
  avgDealSize: number;
  openPipeline: number;
  openDeals: number;
  tasksCompleted: number;
  leadsConverted: number;
  target: number | null;
  attainment: number | null;
  gap: number | null;
  rank: number;
}

interface LeaderboardResponse {
  period: string;
  currency: string;
  rows: LeaderboardRow[];
  totals: {
    revenue: number;
    dealsWon: number;
    openPipeline: number;
    target: number | null;
    attainment: number | null;
    tasksCompleted: number;
    activitiesCompleted: number;
  };
}

interface TargetsResponse {
  targets: TargetRow[];
  periods: string[];
}

type TabKey = 'leaderboard' | 'targets' | 'teams';

const TABS: Array<{ value: TabKey; label: string; icon: React.ReactNode }> = [
  { value: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="h-4 w-4" /> },
  { value: 'targets', label: 'Targets', icon: <Target className="h-4 w-4" /> },
  { value: 'teams', label: 'Teams', icon: <Users className="h-4 w-4" /> },
];

function personName(p?: { firstName?: string | null; lastName?: string | null; email?: string | null } | null): string {
  if (!p) return '—';
  const n = `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim();
  return n || p.email || '—';
}

function attainmentTone(pct: number | null): { text: string; bar: string; badge: 'success' | 'primary' | 'warning' | 'danger' | 'muted' } {
  if (pct === null || pct === undefined) return { text: 'text-muted', bar: 'bg-muted', badge: 'muted' };
  if (pct >= 100) return { text: 'text-success', bar: 'bg-success', badge: 'success' };
  if (pct >= 70) return { text: 'text-primary', bar: 'bg-primary', badge: 'primary' };
  if (pct >= 40) return { text: 'text-warning', bar: 'bg-warning', badge: 'warning' };
  return { text: 'text-danger', bar: 'bg-danger', badge: 'danger' };
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function TeamClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can, me } = useAuth();
  const { members, teams: directoryTeams } = useDirectory();
  const currency = me?.organization?.currency || 'USD';

  const tabParam = searchParams.get('tab') as TabKey | null;
  const [tab, setTab] = React.useState<TabKey>(tabParam && TABS.some((t) => t.value === tabParam) ? tabParam : 'leaderboard');
  const periodParam = searchParams.get('period');
  const [period, setPeriod] = React.useState(periodParam && /^\d{4}-\d{2}$/.test(periodParam) ? periodParam : currentPeriod());

  const [targetModalOpen, setTargetModalOpen] = React.useState(false);
  const [editingTarget, setEditingTarget] = React.useState<TargetRow | null>(null);
  const [confirmTargetDelete, setConfirmTargetDelete] = React.useState<TargetRow | null>(null);

  const [teamModalOpen, setTeamModalOpen] = React.useState(false);
  const [editingTeam, setEditingTeam] = React.useState<TeamRow | null>(null);
  const [confirmTeamDelete, setConfirmTeamDelete] = React.useState<TeamRow | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const [targetPeriodFilter, setTargetPeriodFilter] = React.useState('');

  const canManage = can('team.manage');
  const canViewBoard = can('team.view');

  const leaderboard = useApi<LeaderboardResponse>(canViewBoard ? '/leaderboard' : null, { period });
  const targetsRes = useApi<TargetsResponse>('/targets');
  const targets = React.useMemo(() => targetsRes.data?.targets ?? [], [targetsRes.data]);
  const teamsRes = useApi<TeamRow[]>('/teams');
  const teams = React.useMemo(() => teamsRes.data ?? [], [teamsRes.data]);

  const setTabAndUrl = (nextTab: TabKey, nextPeriod: string = period) => {
    setTab(nextTab);
    router.replace(`/team?tab=${nextTab}&period=${nextPeriod}`, { scroll: false });
  };

  const changePeriod = (next: string) => {
    if (!/^\d{4}-\d{2}$/.test(next)) return;
    setPeriod(next);
    router.replace(`/team?tab=${tab}&period=${next}`, { scroll: false });
  };

  // Quick-create deep link: /team?new=1 opens a new target (or team when targets aren't manageable).
  const handledNew = React.useRef(false);
  React.useEffect(() => {
    if (handledNew.current) return;
    if (searchParams.get('new') === '1') {
      handledNew.current = true;
      if (canManage) {
        setEditingTarget(null);
        setTargetModalOpen(true);
        setTab('targets');
      }
      router.replace(`/team?tab=targets&period=${period}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const board = leaderboard.data;
  const rows = React.useMemo(() => board?.rows ?? [], [board]);
  const boardCurrency = board?.currency || currency;
  const isCurrentMonth = period === currentPeriod();

  const refreshAll = () => {
    leaderboard.refresh();
    targetsRes.refresh();
    teamsRes.refresh();
  };

  const openNewTarget = () => {
    setEditingTarget(null);
    setTargetModalOpen(true);
  };
  const openEditTarget = (t: TargetRow) => {
    setEditingTarget(t);
    setTargetModalOpen(true);
  };
  const openNewTeam = () => {
    setEditingTeam(null);
    setTeamModalOpen(true);
  };
  const openEditTeam = (t: TeamRow) => {
    setEditingTeam(t);
    setTeamModalOpen(true);
  };

  const deleteTarget = async () => {
    if (!confirmTargetDelete) return;
    setBusy(`target-${confirmTargetDelete.id}`);
    try {
      await api(`/targets/${confirmTargetDelete.id}`, { method: 'DELETE' });
      toast.success('Target removed.');
      setConfirmTargetDelete(null);
      targetsRes.refresh();
      leaderboard.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const deleteTeam = async () => {
    if (!confirmTeamDelete) return;
    setBusy(`team-${confirmTeamDelete.id}`);
    try {
      const res = await api<{ unassignedLeads?: number }>(`/teams/${confirmTeamDelete.id}`, { method: 'DELETE' });
      toast.success(res.unassignedLeads ? `Team deleted. ${res.unassignedLeads} lead(s) are now unassigned.` : 'Team deleted.');
      setConfirmTeamDelete(null);
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  // ---------------- Leaderboard derived ----------------
  const podium = rows.slice(0, 3);
  const rest = rows;

  const meRow = rows.find((r) => r.userId === me?.user.id);

  // ---------------- Targets derived ----------------
  const targetPeriods = React.useMemo(() => {
    const set = new Set<string>(targetsRes.data?.periods ?? []);
    set.add(currentPeriod());
    set.add(period);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [targetsRes.data, period]);

  const visibleTargets = React.useMemo(() => {
    const list = targetPeriodFilter ? targets.filter((t) => t.period === targetPeriodFilter) : targets;
    return [...list].sort((a, b) => b.period.localeCompare(a.period) || b.amount - a.amount);
  }, [targets, targetPeriodFilter]);

  const achievedForTarget = React.useCallback(
    (t: TargetRow): { value: number; pct: number } | null => {
      if (!board || t.period !== board.period) return null;
      if (t.userId) {
        const row = rows.find((r) => r.userId === t.userId);
        const value = row?.revenue ?? 0;
        return { value, pct: t.amount > 0 ? (value / t.amount) * 100 : 0 };
      }
      if (t.teamId) {
        const dirTeam = directoryTeams.find((x) => x.id === t.teamId);
        if (!dirTeam) return null;
        const value = rows.filter((r) => dirTeam.memberIds.includes(r.userId)).reduce((s, r) => s + r.revenue, 0);
        return { value, pct: t.amount > 0 ? (value / t.amount) * 100 : 0 };
      }
      return null;
    },
    [board, rows, directoryTeams],
  );

  // ---------------- Columns ----------------
  const leaderboardColumns = React.useMemo<ColumnDef<LeaderboardRow, any>[]>(
    () => [
      {
        id: 'rank',
        header: '#',
        size: 54,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <span
              className={cn(
                'inline-flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-extrabold tabular-nums',
                r.rank === 1 ? 'bg-warning-soft text-warning' : r.rank === 2 ? 'bg-surface-3 text-fg-2' : r.rank === 3 ? 'bg-accent-soft text-accent' : 'text-muted',
              )}
            >
              {r.rank}
            </span>
          );
        },
      },
      {
        id: 'rep',
        header: 'Representative',
        cell: ({ row }) => {
          const r = row.original;
          const isMe = r.userId === me?.user.id;
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar name={`${r.user.firstName} ${r.user.lastName}`} src={r.user.avatarUrl} size="sm" />
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate font-semibold text-fg">
                  <span className="truncate">{personName(r.user)}</span>
                  {isMe ? <Badge tone="primary" className="!px-1.5 !py-0 !text-[12px]">You</Badge> : null}
                </p>
                <p className="truncate text-[12px] text-muted">
                  {r.title ? `${r.title} · ` : ''}
                  {r.role}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        id: 'revenue',
        header: 'Revenue won',
        cell: ({ row }) => <span className="whitespace-nowrap font-extrabold tabular-nums text-fg">{formatCurrency(row.original.revenue, boardCurrency, { decimals: 0 })}</span>,
      },
      {
        id: 'deals',
        header: 'Won / Lost',
        cell: ({ row }) => {
          const r = row.original;
          return (
            <span className="whitespace-nowrap tabular-nums text-fg-2">
              <span className="font-semibold text-success">{r.dealsWon}</span>
              <span className="mx-1 text-muted">/</span>
              <span className="text-fg-2">{r.dealsLost}</span>
            </span>
          );
        },
      },
      {
        id: 'winRate',
        header: 'Win rate',
        cell: ({ row }) => <span className="whitespace-nowrap tabular-nums text-fg-2">{row.original.dealsWon + row.original.dealsLost > 0 ? formatPercent(row.original.winRate, 0) : '—'}</span>,
      },
      {
        id: 'avgDealSize',
        header: 'Avg deal',
        cell: ({ row }) => <span className="whitespace-nowrap tabular-nums text-fg-2">{row.original.dealsWon > 0 ? formatCurrency(row.original.avgDealSize, boardCurrency, { decimals: 0 }) : '—'}</span>,
      },
      {
        id: 'openPipeline',
        header: 'Open pipeline',
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <p className="font-semibold tabular-nums text-fg-2">{formatCurrency(row.original.openPipeline, boardCurrency, { decimals: 0 })}</p>
            <p className="text-[12px] text-muted">{row.original.openDeals} open deal{row.original.openDeals === 1 ? '' : 's'}</p>
          </div>
        ),
      },
      {
        id: 'activity',
        header: 'Activity',
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="whitespace-nowrap text-[12px] text-muted">
              <p>
                <span className="font-bold text-fg-2">{r.tasksCompleted}</span> tasks done
              </p>
              <p>
                <span className="font-bold text-fg-2">{r.leadsConverted}</span> leads converted
              </p>
            </div>
          );
        },
      },
      {
        id: 'attainment',
        header: 'Target attainment',
        cell: ({ row }) => {
          const r = row.original;
          if (r.target === null || r.target === undefined) {
            return <span className="text-[12px] text-muted">No target set</span>;
          }
          const tone = attainmentTone(r.attainment);
          return (
            <div className="min-w-[150px] max-w-[190px]">
              <div className="flex items-center justify-between gap-2">
                <span className={cn('text-[12.5px] font-extrabold tabular-nums', tone.text)}>{formatPercent(r.attainment ?? 0, 0)}</span>
                <span className="text-[12px] tabular-nums text-muted">
                  {formatCurrency(r.revenue, boardCurrency, { decimals: 0 })} / {formatCurrency(r.target, boardCurrency, { decimals: 0 })}
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                <div className={cn('h-full rounded-full transition-[width] duration-500', tone.bar)} style={{ width: `${Math.max(0, Math.min(100, r.attainment ?? 0))}%` }} />
              </div>
              {r.gap !== null && r.gap > 0 ? <p className="mt-0.5 text-[12px] text-muted">{formatCurrency(r.gap, boardCurrency, { decimals: 0 })} to go</p> : <p className="mt-0.5 text-[12px] font-semibold text-success">Target reached</p>}
            </div>
          );
        },
      },
    ],
    [boardCurrency, me?.user.id],
  );

  const targetColumns = React.useMemo<ColumnDef<TargetRow, any>[]>(
    () => [
      {
        id: 'period',
        header: 'Period',
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <p className="font-semibold text-fg">{periodLabel(row.original.period)}</p>
            <p className="text-[12px] tabular-nums text-muted">{row.original.period}</p>
          </div>
        ),
      },
      {
        id: 'who',
        header: 'Assigned to',
        cell: ({ row }) => {
          const t = row.original;
          if (t.team) {
            return (
              <span className="inline-flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
                  <Users className="h-3.5 w-3.5" />
                </span>
                <span>
                  <span className="block font-semibold text-fg">{t.team.name}</span>
                  <span className="block text-[12px] text-muted">Team target</span>
                </span>
              </span>
            );
          }
          return (
            <span className="inline-flex items-center gap-2">
              <Avatar name={personName(t.user)} src={t.user?.avatarUrl} size="sm" />
              <span>
                <span className="block font-semibold text-fg">{personName(t.user)}</span>
                <span className="block text-[12px] text-muted">{t.user?.email ?? 'Individual target'}</span>
              </span>
            </span>
          );
        },
      },
      {
        id: 'amount',
        header: 'Target',
        cell: ({ row }) => <span className="whitespace-nowrap font-extrabold tabular-nums text-fg">{formatCurrency(row.original.amount, currency, { decimals: 0 })}</span>,
      },
      {
        id: 'achieved',
        header: 'Achieved',
        cell: ({ row }) => {
          const t = row.original;
          const ach = achievedForTarget(t);
          if (!ach) return <span className="text-[12px] text-muted" title="Switch the leaderboard period to this month to compare actual revenue.">—</span>;
          const tone = attainmentTone(ach.pct);
          return (
            <div className="min-w-[140px] max-w-[180px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold tabular-nums text-fg-2">{formatCurrency(ach.value, boardCurrency, { decimals: 0 })}</span>
                <span className={cn('text-[12px] font-extrabold tabular-nums', tone.text)}>{formatPercent(ach.pct, 0)}</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                <div className={cn('h-full rounded-full', tone.bar)} style={{ width: `${Math.max(0, Math.min(100, ach.pct))}%` }} />
              </div>
            </div>
          );
        },
      },
      ...(canManage
        ? ([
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
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for target ${t.period}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      }
                      items={[
                        { label: 'Edit amount', icon: <Pencil className="h-4 w-4" />, onClick: () => openEditTarget(t) },
                        { label: 'Delete target', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmTargetDelete(t) },
                      ]}
                    />
                  </div>
                );
              },
            },
          ] as ColumnDef<TargetRow, any>[])
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [board, boardCurrency, currency, canManage, directoryTeams, rows],
  );

  const headerAction =
    tab === 'leaderboard' && canManage ? (
      <Button leftIcon={<Target className="h-4 w-4" />} onClick={openNewTarget}>
        Set target
      </Button>
    ) : tab === 'targets' && canManage ? (
      <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openNewTarget}>
        New target
      </Button>
    ) : tab === 'teams' && canManage ? (
      <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openNewTeam}>
        New team
      </Button>
    ) : null;

  return (
    <div>
      <PageHeader
        icon={<Trophy className="h-5 w-5" />}
        title="Sales Team"
        description="Track team performance with a live leaderboard, set monthly revenue targets, and organise reps into teams. Every figure is calculated from real deals, tasks and targets."
        actions={
          <>
            <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={refreshAll} loading={(leaderboard.loading || targetsRes.loading || teamsRes.loading) && Boolean(board || targetsRes.data || teamsRes.data)}>
              Refresh
            </Button>
            {headerAction}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border">
        <div className="flex items-center gap-1" role="tablist" aria-label="Sales team sections">
          {TABS.map((t) => {
            const active = tab === t.value;
            return (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTabAndUrl(t.value)}
                className={cn(
                  'relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 text-sm font-semibold transition-colors',
                  active ? 'border-primary text-fg' : 'border-transparent text-muted hover:text-fg',
                )}
              >
                {t.icon}
                {t.label}
                {t.value === 'teams' && teams.length > 0 ? (
                  <span className={cn('rounded-full px-1.5 py-0.5 text-[12px] font-bold leading-none', active ? 'bg-primary-soft text-primary' : 'bg-surface-3 text-muted')}>{teams.length}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        {tab === 'leaderboard' ? (
          <div className="flex items-center gap-1.5 pb-1">
            <Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => changePeriod(shiftPeriod(period, -1))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Input
              type="month"
              aria-label="Leaderboard month"
              value={period}
              onChange={(e) => changePeriod(e.target.value)}
              className="!h-9 w-[150px] text-[13px] font-semibold"
            />
            <Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => changePeriod(shiftPeriod(period, 1))} disabled={period >= currentPeriod() && !isCurrentMonth ? false : false}>
              <ChevronRight className="h-4 w-4" />
            </Button>
            {!isCurrentMonth ? (
              <Button variant="secondary" size="sm" onClick={() => changePeriod(currentPeriod())}>
                This month
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* ============================== LEADERBOARD ============================== */}
      {tab === 'leaderboard' ? (
        !canViewBoard ? (
          <Card className="p-6 text-center text-[13px] text-muted">You don&apos;t have permission to view the leaderboard.</Card>
        ) : leaderboard.error && !board ? (
          <Card>
            <ErrorBlock message={leaderboard.error} onRetry={leaderboard.refresh} />
          </Card>
        ) : leaderboard.loading && !board ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[86px] w-full rounded-[14px]" />
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-[170px] w-full rounded-[16px]" />
              ))}
            </div>
            <Skeleton className="h-[300px] w-full rounded-[16px]" />
          </div>
        ) : board ? (
          <div className={cn('space-y-5', leaderboard.loading && 'opacity-70 transition-opacity')}>
            {/* Period title */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-[16px] font-extrabold tracking-tight text-fg">
                  <CalendarDays className="h-4 w-4 text-primary" /> {periodLabel(board.period)}
                  {isCurrentMonth ? <Badge tone="primary">Current month</Badge> : <Badge tone="muted">Past month</Badge>}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  Revenue is counted from deals won in this calendar month. Open pipeline and activity counts are live as of today.
                </p>
              </div>
            </div>

            {/* Totals */}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
                  <TrendingUp className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-muted">Team revenue won</p>
                  <p className="truncate text-[20px] font-extrabold leading-tight tabular-nums text-fg">{formatCurrency(board.totals.revenue, boardCurrency, { decimals: 0 })}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-success-soft text-success">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-muted">Deals won</p>
                  <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">
                    {board.totals.dealsWon}
                    <span className="ml-1.5 text-[12px] font-semibold text-muted">{rows.length} rep{rows.length === 1 ? '' : 's'}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-info-soft text-info">
                  <Briefcase className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-muted">Open pipeline</p>
                  <p className="truncate text-[20px] font-extrabold leading-tight tabular-nums text-fg">{formatCurrency(board.totals.openPipeline, boardCurrency, { decimals: 0 })}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
                <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]', board.totals.attainment === null ? 'bg-surface-3 text-muted' : attainmentTone(board.totals.attainment).badge === 'success' ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent')}>
                  <Target className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-muted">Target attainment</p>
                  {board.totals.target === null || board.totals.attainment === null ? (
                    <p className="text-[15px] font-bold leading-tight text-muted">No targets for {periodLabel(board.period)}</p>
                  ) : (
                    <p className="truncate text-[20px] font-extrabold leading-tight tabular-nums text-fg">
                      <span className={attainmentTone(board.totals.attainment).text}>{formatPercent(board.totals.attainment, 0)}</span>
                      <span className="ml-1.5 text-[12px] font-semibold text-muted">of {formatCurrency(board.totals.target, boardCurrency, { decimals: 0 })}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>

            {board.totals.target !== null && board.totals.attainment !== null ? (
              <div className="rounded-[12px] border border-border bg-surface-2/50 px-4 py-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                  <span className="font-semibold text-fg-2">Team progress toward {formatCurrency(board.totals.target, boardCurrency, { decimals: 0 })} target</span>
                  <span className="tabular-nums text-muted">
                    {formatCurrency(board.totals.revenue, boardCurrency, { decimals: 0 })} won · {board.totals.revenue >= board.totals.target ? `${formatCurrency(board.totals.revenue - board.totals.target, boardCurrency, { decimals: 0 })} ahead` : `${formatCurrency(board.totals.target - board.totals.revenue, boardCurrency, { decimals: 0 })} to go`}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <div className={cn('h-full rounded-full transition-[width] duration-500', attainmentTone(board.totals.attainment).bar)} style={{ width: `${Math.max(0, Math.min(100, board.totals.attainment))}%` }} />
                </div>
              </div>
            ) : null}

            {rows.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Users className="h-6 w-6" />}
                  title="No active members yet"
                  description="Invite team members from Settings → Members to see them on the leaderboard."
                  action={
                    <Link href="/settings?tab=members" className="text-[13px] font-semibold text-primary hover:underline">
                      Manage members →
                    </Link>
                  }
                />
              </Card>
            ) : (
              <>
                {/* Podium */}
                <div className="grid gap-3 md:grid-cols-3">
                  {podium.map((r, i) => {
                    const tone = attainmentTone(r.attainment);
                    const style = [
                      'border-warning/40 bg-gradient-to-br from-warning-soft/70 to-surface',
                      'border-border-strong bg-gradient-to-br from-surface-3/70 to-surface',
                      'border-accent/30 bg-gradient-to-br from-accent-soft/50 to-surface',
                    ][i];
                    const Icon = [Crown, Medal, Award][i];
                    return (
                      <div key={r.userId} className={cn('relative overflow-hidden rounded-[16px] border p-4', style, i === 0 && 'md:order-2', i === 1 && 'md:order-1', i === 2 && 'md:order-3')}>
                        <div className="flex items-start justify-between gap-2">
                          <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-extrabold', i === 0 ? 'bg-warning/20 text-warning' : i === 1 ? 'bg-surface-3 text-fg-2' : 'bg-accent-soft text-accent')}>
                            <Icon className="h-3.5 w-3.5" /> #{r.rank} {i === 0 ? 'Top seller' : i === 1 ? 'Runner-up' : 'Third place'}
                          </span>
                          {r.userId === me?.user.id ? <Badge tone="primary">You</Badge> : null}
                        </div>
                        <div className="mt-3 flex items-center gap-3">
                          <Avatar name={`${r.user.firstName} ${r.user.lastName}`} src={r.user.avatarUrl} size="md" />
                          <div className="min-w-0">
                            <p className="truncate text-[15px] font-extrabold text-fg">{personName(r.user)}</p>
                            <p className="truncate text-[12px] text-muted">{r.title || r.role}</p>
                          </div>
                        </div>
                        <p className="mt-3 text-[25px] font-extrabold leading-none tabular-nums tracking-tight text-fg">{formatCurrency(r.revenue, boardCurrency, { decimals: 0 })}</p>
                        <p className="mt-1 text-[12px] text-muted">
                          {r.dealsWon} deal{r.dealsWon === 1 ? '' : 's'} won{r.dealsWon + r.dealsLost > 0 ? ` · ${formatPercent(r.winRate, 0)} win rate` : ''}
                        </p>
                        {r.target !== null ? (
                          <div className="mt-3">
                            <div className="flex items-center justify-between text-[12px]">
                              <span className="font-semibold text-fg-2">Target {formatCurrency(r.target, boardCurrency, { decimals: 0 })}</span>
                              <span className={cn('font-extrabold tabular-nums', tone.text)}>{formatPercent(r.attainment ?? 0, 0)}</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-3/80">
                              <div className={cn('h-full rounded-full transition-[width] duration-500', tone.bar)} style={{ width: `${Math.max(0, Math.min(100, r.attainment ?? 0))}%` }} />
                            </div>
                          </div>
                        ) : (
                          <p className="mt-3 text-[12px] text-muted">No target set for {periodLabel(board.period)}</p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Full table */}
                <Card className="overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                    <h3 className="text-[14px] font-bold text-fg">All representatives</h3>
                    <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-success" /> {board.totals.tasksCompleted} tasks completed
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Activity className="h-3.5 w-3.5 text-info" /> {board.totals.activitiesCompleted} activities logged
                      </span>
                    </div>
                  </div>
                  <DataTable<LeaderboardRow> columns={leaderboardColumns} data={rest} getRowId={(r) => r.userId} />
                </Card>

                {meRow ? (
                  <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
                        <Flame className="h-5 w-5" />
                      </span>
                      <div>
                        <p className="text-[13.5px] font-bold text-fg">Your month at a glance</p>
                        <p className="text-[12.5px] text-muted">
                          Rank #{meRow.rank} of {rows.length} · {formatCurrency(meRow.revenue, boardCurrency, { decimals: 0 })} won from {meRow.dealsWon} deal{meRow.dealsWon === 1 ? '' : 's'}
                          {meRow.target !== null ? ` · ${formatPercent(meRow.attainment ?? 0, 0)} of target` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href="/deals" className="text-[12.5px] font-semibold text-primary hover:underline">
                        View your deals →
                      </Link>
                      {canManage && meRow.target === null ? (
                        <Button size="sm" variant="secondary" leftIcon={<Target className="h-3.5 w-3.5" />} onClick={openNewTarget}>
                          Set a target
                        </Button>
                      ) : null}
                    </div>
                  </Card>
                ) : null}
              </>
            )}
          </div>
        ) : null
      ) : null}

      {/* ============================== TARGETS ============================== */}
      {tab === 'targets' ? (
        <div>
          <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[12px] font-bold uppercase tracking-wide text-muted">Period</span>
              <div className="vc-scroll flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setTargetPeriodFilter('')}
                  aria-pressed={targetPeriodFilter === ''}
                  className={cn(
                    'h-8 shrink-0 rounded-full border px-3 text-[12.5px] font-semibold transition-colors',
                    targetPeriodFilter === '' ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-surface text-fg-2 hover:border-border-strong',
                  )}
                >
                  All periods
                </button>
                {targetPeriods.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setTargetPeriodFilter(p)}
                    aria-pressed={targetPeriodFilter === p}
                    className={cn(
                      'h-8 shrink-0 rounded-full border px-3 text-[12.5px] font-semibold transition-colors',
                      targetPeriodFilter === p ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-surface text-fg-2 hover:border-border-strong',
                    )}
                  >
                    {periodLabel(p)}
                  </button>
                ))}
              </div>
            </div>
            <p className="flex items-center gap-1.5 text-[12px] text-muted">
              <Info className="h-3.5 w-3.5 shrink-0" /> Add a new target for the same member and month to update it in place.
            </p>
          </Card>

          {targetsRes.error && !targetsRes.data ? (
            <Card>
              <ErrorBlock message={targetsRes.error} onRetry={targetsRes.refresh} />
            </Card>
          ) : (
            <>
              {visibleTargets.length > 0 && board ? (
                <div className="mb-4 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-[14px] border border-border bg-surface px-4 py-3">
                    <p className="text-[12px] font-medium text-muted">Targets shown</p>
                    <p className="mt-0.5 text-[19px] font-extrabold tabular-nums text-fg">{visibleTargets.length}</p>
                  </div>
                  <div className="rounded-[14px] border border-border bg-surface px-4 py-3">
                    <p className="text-[12px] font-medium text-muted">Combined target value</p>
                    <p className="mt-0.5 truncate text-[19px] font-extrabold tabular-nums text-fg">{formatCurrency(visibleTargets.reduce((s, t) => s + t.amount, 0), currency, { decimals: 0 })}</p>
                  </div>
                  <div className="rounded-[14px] border border-border bg-surface px-4 py-3">
                    <p className="text-[12px] font-medium text-muted">Achieved (leaderboard month)</p>
                    <p className="mt-0.5 truncate text-[19px] font-extrabold tabular-nums text-fg">
                      {formatCurrency(
                        visibleTargets.reduce((s, t) => s + (t.period === board.period ? achievedForTarget(t)?.value ?? 0 : 0), 0),
                        currency,
                        { decimals: 0 },
                      )}
                      <span className="ml-1.5 text-[12px] font-semibold text-muted">in {periodLabel(board.period)}</span>
                    </p>
                  </div>
                </div>
              ) : null}

              <DataTable<TargetRow>
                columns={targetColumns}
                data={visibleTargets}
                loading={targetsRes.loading && !targetsRes.data}
                getRowId={(r) => r.id}
                empty={
                  <div className="py-10 text-center">
                    <Target className="mx-auto h-7 w-7 text-muted" />
                    <p className="mt-2 text-sm font-semibold text-fg">{targetPeriodFilter ? `No targets for ${periodLabel(targetPeriodFilter)}` : 'No sales targets yet'}</p>
                    <p className="mt-1 text-[13px] text-muted">
                      {targetPeriodFilter ? 'Choose another period or set a target for this month.' : 'Set monthly revenue goals for reps or teams to track attainment on the leaderboard.'}
                    </p>
                    {canManage ? (
                      <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={openNewTarget}>
                        New target
                      </Button>
                    ) : null}
                  </div>
                }
              />
            </>
          )}
        </div>
      ) : null}

      {/* ============================== TEAMS ============================== */}
      {tab === 'teams' ? (
        <div>
          {teamsRes.error && !teamsRes.data ? (
            <Card>
              <ErrorBlock message={teamsRes.error} onRetry={teamsRes.refresh} />
            </Card>
          ) : teamsRes.loading && !teamsRes.data ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-[220px] w-full rounded-[16px]" />
              ))}
            </div>
          ) : teams.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="No teams yet"
                description="Create teams to group reps for lead assignment, team targets and reporting filters. Team members must be active workspace members."
                action={
                  canManage ? (
                    <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openNewTeam}>
                      New team
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {teams.map((t) => {
                const shown = t.members.slice(0, 6);
                const extra = t.members.length - shown.length;
                return (
                  <Card key={t.id} className="flex flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-accent-soft text-accent">
                          <Users className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-[15px] font-bold text-fg">{t.name}</h3>
                          {t.description ? <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-relaxed text-muted">{t.description}</p> : <p className="mt-0.5 text-[12.5px] italic text-muted">No description</p>}
                        </div>
                      </div>
                      {canManage ? (
                        <DropdownMenu
                          align="right"
                          trigger={
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for team ${t.name}`}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          }
                          items={[
                            { label: 'Edit team', icon: <Pencil className="h-4 w-4" />, onClick: () => openEditTeam(t) },
                            { label: 'Delete team', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmTeamDelete(t) },
                          ]}
                        />
                      ) : null}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-muted">
                      <span>
                        <span className="font-bold text-fg-2">{t.memberCount}</span> member{t.memberCount === 1 ? '' : 's'}
                      </span>
                      <span>
                        <span className="font-bold text-fg-2">{t.leadCount}</span> lead{t.leadCount === 1 ? '' : 's'}
                      </span>
                      <span>
                        <span className="font-bold text-fg-2">{t.targetCount}</span> target{t.targetCount === 1 ? '' : 's'}
                      </span>
                    </div>

                    {t.manager ? (
                      <div className="mt-3 flex items-center gap-2 rounded-[10px] border border-border bg-surface-2/60 px-2.5 py-2">
                        <Avatar name={`${t.manager.firstName} ${t.manager.lastName}`} src={t.manager.avatarUrl} size="xs" />
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-semibold text-fg">{personName(t.manager)}</p>
                          <p className="text-[12px] uppercase tracking-wide text-muted">Team manager</p>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 rounded-[10px] border border-dashed border-border px-2.5 py-2 text-[12px] text-muted">No manager assigned</p>
                    )}

                    <div className="mt-3 flex-1">
                      {t.members.length === 0 ? (
                        <p className="text-[12px] text-muted">No members in this team yet.</p>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {shown.map((m) => (
                            <span key={m.userId} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface py-0.5 pl-0.5 pr-2 text-[12px] font-medium text-fg-2" title={`${personName(m.user)}${m.user.email ? ` · ${m.user.email}` : ''}`}>
                              <Avatar name={personName(m.user)} src={m.user.avatarUrl} size="xs" />
                              <span className="max-w-[110px] truncate">{personName(m.user)}</span>
                            </span>
                          ))}
                          {extra > 0 ? <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[12px] font-semibold text-muted">+{extra} more</span> : null}
                        </div>
                      )}
                    </div>

                    {canManage ? (
                      <div className="mt-4 flex items-center gap-2 border-t border-border pt-3">
                        <Button variant="secondary" size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEditTeam(t)}>
                          Edit team
                        </Button>
                        <Link href={`/reports?type=sales&teamId=${t.id}`} className="ml-auto text-[12.5px] font-semibold text-primary hover:underline">
                          Team sales report →
                        </Link>
                      </div>
                    ) : null}
                  </Card>
                );
              })}
            </div>
          )}

          {teams.length > 0 && members.length > 0 ? (
            <p className="mt-4 flex items-center gap-1.5 text-[12px] text-muted">
              <UserPlus className="h-3.5 w-3.5" /> Need to add someone new? Invite them from{' '}
              <Link href="/settings?tab=members" className="font-semibold text-primary hover:underline">
                Settings → Members
              </Link>
              .
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Modals */}
      <TargetFormModal
        open={targetModalOpen}
        onClose={() => {
          setTargetModalOpen(false);
          setEditingTarget(null);
        }}
        target={editingTarget}
        defaultPeriod={targetPeriodFilter || period || currentPeriod()}
        currency={currency}
        members={members}
        teams={teams.map((t) => ({ id: t.id, name: t.name }))}
        onSaved={() => {
          targetsRes.refresh();
          leaderboard.refresh();
        }}
      />

      <TeamFormModal
        open={teamModalOpen}
        onClose={() => {
          setTeamModalOpen(false);
          setEditingTeam(null);
        }}
        team={editingTeam}
        members={members}
        onSaved={() => {
          teamsRes.refresh();
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmTargetDelete)}
        onClose={() => setConfirmTargetDelete(null)}
        onConfirm={deleteTarget}
        loading={Boolean(confirmTargetDelete && busy === `target-${confirmTargetDelete.id}`)}
        title="Delete this target?"
        message={
          <>
            The target of <span className="font-semibold text-fg">{confirmTargetDelete ? formatCurrency(confirmTargetDelete.amount, currency, { decimals: 0 }) : ''}</span> for{' '}
            <span className="font-semibold text-fg">{confirmTargetDelete ? periodLabel(confirmTargetDelete.period) : ''}</span> will be removed. Achievement history is not affected.
          </>
        }
        confirmLabel="Delete target"
      />

      <ConfirmDialog
        open={Boolean(confirmTeamDelete)}
        onClose={() => setConfirmTeamDelete(null)}
        onConfirm={deleteTeam}
        loading={Boolean(confirmTeamDelete && busy === `team-${confirmTeamDelete.id}`)}
        title="Delete this team?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmTeamDelete?.name}</span> will be removed along with its team targets.
            {confirmTeamDelete && confirmTeamDelete.leadCount > 0 ? (
              <>
                {' '}
                Its <span className="font-semibold text-fg">{confirmTeamDelete.leadCount}</span> lead{confirmTeamDelete.leadCount === 1 ? '' : 's'} will become unassigned from the team.
              </>
            ) : null}{' '}
            No member accounts or leads are deleted.
          </>
        }
        confirmLabel="Delete team"
      />
    </div>
  );
}
