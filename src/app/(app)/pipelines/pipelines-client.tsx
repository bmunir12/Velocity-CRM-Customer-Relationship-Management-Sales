'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Columns3,
  GripVertical,
  KanbanSquare,
  Pencil,
  Plus,
  RefreshCw,
  Target,
  Timer,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, EmptyState, SearchInput, Select, Skeleton, Tabs } from '@/components/ui';
import { ChartCard, type ChartData } from '@/components/app/charts';
import { ErrorBlock, PageHeader, StatCard, useDirectory } from '@/components/app/common';
import { PipelineFormModal, type PipelineEditRecord } from '@/components/app/pipeline-form';
import { PriorityBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatCurrency, formatDate } from '@/lib/client/format';
import { useApi, useDebounced } from '@/lib/client/hooks';

interface PipelineStageLite {
  id: string;
  name: string;
  color: string;
  probability: number;
  isWon: boolean;
  isLost: boolean;
  position: number;
  dealCount?: number;
  totalValue?: number;
}

interface PipelineLite {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  stages: PipelineStageLite[];
  _count?: { deals: number };
}

interface BoardDeal {
  id: string;
  dealNumber: string;
  name: string;
  value: number;
  currency: string;
  probability: number;
  expectedCloseDate: string | null;
  priority: string;
  stageId: string;
  owner?: { id: string; firstName: string; lastName: string; avatarUrl?: string | null } | null;
  company?: { id: string; name: string } | null;
  contact?: { id: string; firstName: string; lastName: string } | null;
}

interface BoardStage extends PipelineStageLite {
  deals: BoardDeal[];
  count: number;
  totalValue: number;
  weightedValue: number;
}

interface BoardData {
  pipeline: { id: string; name: string; description?: string | null; isDefault?: boolean };
  stages: BoardStage[];
  totals: { deals: number; value: number; weighted: number };
}

interface AnalyticsData {
  pipeline: { id: string; name: string };
  stageStats: Array<{ stageId: string; name: string; color: string; probability: number; isWon: boolean; isLost: boolean; count: number; value: number; weightedValue: number }>;
  funnel: Array<{ stageId: string; name: string; color: string; reached: number; conversionFromPrevious: number }>;
  avgDaysInStage: Array<{ stageId: string; name: string; avgDays: number; samples: number }>;
  byOwner: Array<{ id: string; name: string; openDeals: number; openValue: number; wonDeals: number; wonValue: number; lostDeals: number }>;
  summary: {
    totalDeals: number;
    openDeals: number;
    wonDeals: number;
    lostDeals: number;
    openValue: number;
    wonValue: number;
    lostValue: number;
    weightedValue: number;
    winRate: number;
    avgDealSize: number;
    salesCycleDays: number;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function DealCardBody({ deal, currency, dragging, overlay }: { deal: BoardDeal; currency: string; dragging?: boolean; overlay?: boolean }) {
  const [mountedAt] = React.useState(() => Date.now());
  const overdue = Boolean(deal.expectedCloseDate && new Date(deal.expectedCloseDate).getTime() < mountedAt);
  return (
    <div
      className={cn(
        'rounded-[12px] border border-border bg-surface p-3 shadow-[0_1px_2px_rgba(16,23,42,0.06)] transition-shadow',
        overlay ? 'rotate-1 border-primary/50 shadow-xl' : 'hover:border-primary/40 hover:shadow-md',
        dragging && 'opacity-40',
      )}
    >
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <Link
            href={`/deals/${deal.id}`}
            className="line-clamp-2 text-[13px] font-bold leading-snug text-fg hover:text-primary hover:underline"
            draggable={false}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {deal.name}
          </Link>
          {deal.company ? (
            <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-muted">
              <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" /> {deal.company.name}
            </p>
          ) : null}
        </div>
        <span className="mt-0.5 shrink-0 text-muted" aria-hidden="true">
          <GripVertical className="h-3.5 w-3.5" />
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-extrabold tabular-nums text-fg">{formatCurrency(deal.value, deal.currency || currency, { decimals: 0 })}</span>
        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[12px] font-bold tabular-nums text-primary">{deal.probability}%</span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
        <span className={cn('inline-flex items-center gap-1 text-[12px] font-medium', overdue ? 'text-danger' : 'text-muted')}>
          {overdue ? <AlertTriangle className="h-3 w-3" aria-hidden="true" /> : <CalendarClock className="h-3 w-3" aria-hidden="true" />}
          {deal.expectedCloseDate ? formatDate(deal.expectedCloseDate) : 'No close date'}
        </span>
        <span className="flex items-center gap-1.5">
          <PriorityBadge priority={deal.priority} />
          {deal.owner ? (
            <span title={`${deal.owner.firstName} ${deal.owner.lastName}`}>
              <Avatar name={`${deal.owner.firstName} ${deal.owner.lastName}`} src={deal.owner.avatarUrl} size="xs" />
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function DraggableDealCard({ deal, currency, canDrag }: { deal: BoardDeal; currency: string; canDrag: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id, disabled: !canDrag, data: { deal } });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      {...listeners}
      {...attributes}
      className={cn('touch-none select-none rounded-[12px]', canDrag ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default')}
    >
      <DealCardBody deal={deal} currency={currency} dragging={isDragging} />
    </div>
  );
}

function BoardColumn({
  stage,
  currency,
  canDrag,
  canCreate,
  pipelineId,
  dragging,
}: {
  stage: BoardStage;
  currency: string;
  canDrag: boolean;
  canCreate: boolean;
  pipelineId: string;
  dragging: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  return (
    <section
      ref={setNodeRef}
      aria-label={`${stage.name} — ${stage.count} deal${stage.count === 1 ? '' : 's'}, ${formatCurrency(stage.totalValue, currency, { decimals: 0 })}`}
      className={cn(
        'flex w-[300px] shrink-0 flex-col overflow-hidden rounded-[16px] border bg-surface-2/50 transition-colors',
        isOver && dragging ? 'border-primary bg-primary-soft/50' : 'border-border',
      )}
    >
      <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: stage.color }} aria-hidden="true" />
      <div className="shrink-0 border-b border-border bg-surface/70 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-2 truncate text-[13.5px] font-bold text-fg">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden="true" />
            <span className="truncate">{stage.name}</span>
          </h3>
          <span className="shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[12px] font-bold tabular-nums text-fg-2">{stage.count}</span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold tabular-nums text-fg-2">{formatCurrency(stage.totalValue, currency, { decimals: 0 })}</span>
          <span className="text-muted">
            {stage.isWon ? 'Won' : stage.isLost ? 'Lost' : `${stage.probability}%`} · wtd {formatCurrency(stage.weightedValue, currency, { compact: stage.weightedValue >= 10_000 })}
          </span>
        </div>
      </div>

      <div className="vc-scroll flex max-h-[calc(100vh-350px)] min-h-[120px] flex-1 flex-col gap-2.5 overflow-y-auto p-2.5">
        {stage.deals.length === 0 ? (
          <div className={cn('flex flex-1 items-center justify-center rounded-[12px] border border-dashed px-3 py-6 text-center text-[12.5px]', isOver && dragging ? 'border-primary text-primary' : 'border-border-strong text-muted')}>
            {isOver && dragging ? `Drop here to mark ${stage.name}` : 'No deals in this stage'}
          </div>
        ) : (
          stage.deals.map((d) => <DraggableDealCard key={d.id} deal={d} currency={currency} canDrag={canDrag} />)
        )}
      </div>

      {canCreate ? (
        <div className="shrink-0 border-t border-border bg-surface/60 p-2">
          <Link
            href={`/deals?new=1&pipelineId=${pipelineId}&stageId=${stage.id}`}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-[9px] text-[12.5px] font-semibold text-muted transition-colors hover:bg-primary-soft hover:text-primary"
          >
            <Plus className="h-3.5 w-3.5" /> Add deal
          </Link>
        </div>
      ) : null}
    </section>
  );
}

function BoardView({
  pipelineId,
  currency,
  canEditDeals,
  canCreateDeals,
  canPipelineEdit,
  ownerId,
  onOwnerChange,
  search,
  onSearch,
  ownerOptions,
  pipelines,
  onPipelinesRefresh,
  onEditPipeline,
}: {
  pipelineId: string;
  currency: string;
  canEditDeals: boolean;
  canCreateDeals: boolean;
  canPipelineEdit: boolean;
  ownerId: string;
  onOwnerChange: (v: string) => void;
  search: string;
  onSearch: (v: string) => void;
  ownerOptions: Array<{ value: string; label: string }>;
  pipelines: PipelineLite[];
  onPipelinesRefresh: () => void;
  onEditPipeline: (p: PipelineLite) => void;
}) {
  const q = useDebounced(search, 250);
  const boardRes = useApi<BoardData>(`/pipelines/${pipelineId || 'default'}/board`, { ownerId: ownerId || undefined, q: q.trim() || undefined }, { enabled: pipelines.length > 0 });
  const { data: board, loading, error, refresh, setData } = boardRes;
  const [activeDeal, setActiveDeal] = React.useState<BoardDeal | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragStart = (e: DragStartEvent) => {
    const deal = (e.active.data.current as { deal?: BoardDeal } | undefined)?.deal ?? null;
    setActiveDeal(deal);
  };

  const onDragEnd = (e: DragEndEvent) => {
    setActiveDeal(null);
    const deal = (e.active.data.current as { deal?: BoardDeal } | undefined)?.deal;
    const targetId = e.over?.id ? String(e.over.id) : null;
    if (!deal || !targetId || targetId === deal.stageId) return;
    if (!board) return;
    const target = board.stages.find((s) => s.id === targetId);
    if (!target) return;

    // Optimistic move for immediate feedback; the server is the source of truth.
    setData((prev) => {
      if (!prev) return prev;
      const stages = prev.stages.map((s) => {
        let deals = s.deals;
        if (s.id === deal.stageId) deals = deals.filter((d) => d.id !== deal.id);
        if (s.id === targetId) deals = [{ ...deal, stageId: targetId }, ...deals.filter((d) => d.id !== deal.id)];
        const totalValue = round2(deals.reduce((sum, d) => sum + d.value, 0));
        const weightedValue = round2(deals.reduce((sum, d) => sum + (d.value * (s.isWon ? 100 : s.isLost ? 0 : s.probability)) / 100, 0));
        return { ...s, deals, count: deals.length, totalValue, weightedValue };
      });
      return {
        ...prev,
        stages,
        totals: {
          deals: stages.reduce((n, s) => n + s.count, 0),
          value: round2(stages.reduce((sum, s) => sum + s.totalValue, 0)),
          weighted: round2(stages.reduce((sum, s) => sum + s.weightedValue, 0)),
        },
      };
    });

    void (async () => {
      try {
        await api(`/deals/${deal.id}/stage`, { method: 'PATCH', body: { stageId: targetId } });
        toast.success(`Moved “${deal.name}” to ${target.name}.`);
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        refresh();
        onPipelinesRefresh();
      }
    })();
  };

  const selectedPipeline = pipelines.find((p) => p.id === (board?.pipeline.id ?? pipelineId)) ?? null;
  const filtered = Boolean(ownerId || search.trim());

  if (pipelines.length > 0 && loading && !board) {
    return (
      <div>
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[76px] w-full rounded-[14px]" />
          ))}
        </div>
        <div className="flex gap-3.5 overflow-hidden">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-[420px] w-[300px] shrink-0 rounded-[16px]" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !board) {
    return (
      <Card>
        <ErrorBlock message={error} onRetry={refresh} />
      </Card>
    );
  }

  if (!board) return null;

  return (
    <div>
      {/* Totals + board controls */}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
            <Target className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">{filtered ? 'Matching deals' : 'Deals on board'}</p>
            <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">{board.totals.deals}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-info-soft text-info">
            <CircleDollarSign className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">{filtered ? 'Matching value' : 'Pipeline value'}</p>
            <p className="truncate text-[19px] font-extrabold leading-tight tabular-nums text-fg">{formatCurrency(board.totals.value, currency, { decimals: 0 })}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-accent-soft text-accent">
            <TrendingUp className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Weighted forecast</p>
            <p className="truncate text-[19px] font-extrabold leading-tight tabular-nums text-fg">{formatCurrency(board.totals.weighted, currency, { decimals: 0 })}</p>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <SearchInput value={search} onChange={onSearch} placeholder="Search deals or companies on this board…" className="min-w-[220px] flex-1 sm:max-w-sm" />
        <Select aria-label="Filter board by owner" value={ownerId} onChange={(e) => onOwnerChange(e.target.value)} className="w-[180px]">
          {ownerOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={refresh} loading={loading}>
          Refresh
        </Button>
        {selectedPipeline && canPipelineEdit ? (
          <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => onEditPipeline(selectedPipeline)}>
            Edit pipeline
          </Button>
        ) : null}
        <span className="ml-auto hidden items-center gap-1.5 text-[12px] text-muted lg:inline-flex">
          <GripVertical className="h-3.5 w-3.5" /> Drag cards between stages to update deal stages
        </span>
      </div>

      {board.stages.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Columns3 className="h-6 w-6" />}
            title="This pipeline has no stages"
            description="Add stages to start moving deals through your sales process."
            action={
              canPipelineEdit ? (
                <Button leftIcon={<Pencil className="h-4 w-4" />} onClick={() => onEditPipeline(selectedPipeline ?? pipelines[0])}>
                  Edit pipeline
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveDeal(null)}>
          <div className="vc-scroll flex items-start gap-3.5 overflow-x-auto pb-3">
            {board.stages.map((stage) => (
              <BoardColumn
                key={stage.id}
                stage={stage}
                currency={currency}
                canDrag={canEditDeals}
                canCreate={canCreateDeals}
                pipelineId={board.pipeline.id}
                dragging={Boolean(activeDeal)}
              />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {activeDeal ? (
              <div className="w-[300px]">
                <DealCardBody deal={activeDeal} currency={currency} overlay />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {filtered && board.totals.deals === 0 ? (
        <p className="mt-3 text-[13px] text-muted">No deals match the current board filters. Clear the search or owner filter to see everything.</p>
      ) : null}
    </div>
  );
}

function AnalyticsView({
  pipelineId,
  currency,
  pipelines,
  enabled,
}: {
  pipelineId: string;
  currency: string;
  pipelines: PipelineLite[];
  enabled: boolean;
}) {
  const { data, loading, error, refresh } = useApi<AnalyticsData>(`/pipelines/${pipelineId || 'default'}/analytics`, undefined, { enabled: enabled && pipelines.length > 0 });

  if (pipelines.length === 0) return null;

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[92px] w-full rounded-[14px]" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-[330px] w-full rounded-[18px]" />
          <Skeleton className="h-[330px] w-full rounded-[18px]" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <Card>
        <ErrorBlock message={error} onRetry={refresh} />
      </Card>
    );
  }

  if (!data) return null;

  const s = data.summary;
  const avgDaysById = new Map(data.avgDaysInStage.map((a) => [a.stageId, a]));

  const funnelChart: ChartData = {
    id: 'pipeline-funnel',
    title: 'Stage conversion funnel',
    kind: 'funnel',
    data: data.funnel.map((f) => ({ name: f.name, value: f.reached, conversion: f.conversionFromPrevious })),
    note: 'Distinct deals that ever reached each stage, reconstructed from recorded stage history.',
  };

  const valueChart: ChartData = {
    id: 'pipeline-stage-value',
    title: 'Pipeline value by stage',
    kind: 'bar',
    data: data.stageStats.map((st) => ({ name: st.name, value: st.value, color: st.color })),
    series: [{ key: 'value', label: 'Deal value' }],
    note: 'Total value of deals currently sitting in each stage.',
  };

  const ownerChart: ChartData = {
    id: 'pipeline-owner-won',
    title: 'Won revenue by owner',
    kind: 'bar',
    data: data.byOwner.map((o) => ({ name: o.name, value: o.wonValue })),
    series: [{ key: 'wonValue', label: 'Won revenue' }],
    note: 'Closed-won deal value per deal owner in this pipeline.',
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Open pipeline value" value={formatCurrency(s.openValue, currency, { decimals: 0 })} hint={`${s.openDeals} open deal${s.openDeals === 1 ? '' : 's'}`} icon={<CircleDollarSign className="h-5 w-5" />} tone="primary" />
        <StatCard label="Weighted forecast" value={formatCurrency(s.weightedValue, currency, { decimals: 0 })} hint="Value × stage win probability" icon={<TrendingUp className="h-5 w-5" />} tone="info" />
        <StatCard label="Won revenue" value={formatCurrency(s.wonValue, currency, { decimals: 0 })} hint={`${s.wonDeals} won deal${s.wonDeals === 1 ? '' : 's'}`} icon={<Trophy className="h-5 w-5" />} tone="success" />
        <StatCard label="Win rate" value={`${s.winRate}%`} hint={`${s.wonDeals} won · ${s.lostDeals} lost of ${s.totalDeals} total`} icon={<CheckCircle2 className="h-5 w-5" />} tone="accent" />
        <StatCard label="Average deal size" value={formatCurrency(s.avgDealSize, currency, { decimals: 0 })} hint="Across all deals in this pipeline" icon={<Target className="h-5 w-5" />} tone="warning" />
        <StatCard label="Average sales cycle" value={`${s.salesCycleDays} days`} hint="Created → won, for won deals" icon={<Timer className="h-5 w-5" />} tone="danger" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard chart={funnelChart} currency={currency} height={260} />
        <ChartCard chart={valueChart} currency={currency} height={280} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="mb-1 text-[15px] font-bold text-fg">Stage details</h3>
          <p className="mb-4 text-[12.5px] text-muted">Deal counts, value and the average time deals spend in each stage.</p>
          <div className="vc-scroll overflow-x-auto rounded-[12px] border border-border">
            <table className="vc-table w-full min-w-[560px]">
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col" className="!text-right">Deals</th>
                  <th scope="col" className="!text-right">Value</th>
                  <th scope="col" className="!text-right">Weighted</th>
                  <th scope="col" className="!text-right">Avg. days</th>
                </tr>
              </thead>
              <tbody>
                {data.stageStats.map((st) => {
                  const avg = avgDaysById.get(st.stageId);
                  return (
                    <tr key={st.stageId}>
                      <td>
                        <span className="inline-flex items-center gap-2 font-semibold text-fg">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: st.color }} aria-hidden="true" />
                          {st.name}
                          {st.isWon ? <Badge tone="success">Won</Badge> : st.isLost ? <Badge tone="danger">Lost</Badge> : null}
                        </span>
                      </td>
                      <td className="text-right tabular-nums">{st.count}</td>
                      <td className="text-right font-semibold tabular-nums text-fg">{formatCurrency(st.value, currency, { decimals: 0 })}</td>
                      <td className="text-right tabular-nums text-fg-2">{formatCurrency(st.weightedValue, currency, { decimals: 0 })}</td>
                      <td className="text-right tabular-nums text-fg-2">
                        {avg ? (
                          <>
                            {avg.avgDays.toFixed(1)}
                            <span className="ml-1 text-[12px] text-muted">({avg.samples})</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            Average days are measured from consecutive stage-history transitions; the number in brackets is the sample size. Stages without transitions show a dash.
          </p>
        </Card>

        <ChartCard chart={ownerChart} currency={currency} height={260} />
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-fg">
            <Users className="h-4 w-4 text-primary" /> Owner performance
          </h3>
          <p className="mt-0.5 text-[12.5px] text-muted">How each rep&apos;s deals in this pipeline are progressing.</p>
        </div>
        {data.byOwner.length === 0 ? (
          <EmptyState icon={<Users className="h-6 w-6" />} title="No deals in this pipeline yet" description="Owner performance appears once deals are added to the pipeline." className="!py-10" />
        ) : (
          <div className="vc-scroll overflow-x-auto">
            <table className="vc-table w-full min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col">Owner</th>
                  <th scope="col" className="!text-right">Open deals</th>
                  <th scope="col" className="!text-right">Open value</th>
                  <th scope="col" className="!text-right">Won</th>
                  <th scope="col" className="!text-right">Won value</th>
                  <th scope="col" className="!text-right">Lost</th>
                  <th scope="col" className="!text-right">Win rate</th>
                </tr>
              </thead>
              <tbody>
                {data.byOwner.map((o) => {
                  const closed = o.wonDeals + o.lostDeals;
                  return (
                    <tr key={o.id}>
                      <td className="font-semibold text-fg">{o.name}</td>
                      <td className="text-right tabular-nums">{o.openDeals}</td>
                      <td className="text-right tabular-nums">{formatCurrency(o.openValue, currency, { decimals: 0 })}</td>
                      <td className="text-right tabular-nums">{o.wonDeals}</td>
                      <td className="text-right font-semibold tabular-nums text-fg">{formatCurrency(o.wonValue, currency, { decimals: 0 })}</td>
                      <td className="text-right tabular-nums">{o.lostDeals}</td>
                      <td className="text-right tabular-nums">{closed > 0 ? `${Math.round((o.wonDeals / closed) * 100)}%` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function PipelinesClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, can } = useAuth();
  const currency = me?.organization?.currency || 'USD';
  const { members } = useDirectory();

  const [tab, setTab] = React.useState<string>(searchParams.get('tab') === 'analytics' ? 'analytics' : 'board');
  const [pipelineId, setPipelineId] = React.useState<string>(searchParams.get('pipeline') ?? '');
  const [search, setSearch] = React.useState('');
  const [ownerId, setOwnerId] = React.useState(searchParams.get('ownerId') ?? '');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<PipelineEditRecord | null>(null);

  const pipelinesRes = useApi<PipelineLite[]>('/pipelines');
  const pipelines = React.useMemo(() => pipelinesRes.data ?? [], [pipelinesRes.data]);

  // Keep the selection valid if a pipeline is deleted or missing.
  React.useEffect(() => {
    if (pipelineId && pipelinesRes.data && !pipelinesRes.data.some((p) => p.id === pipelineId)) {
      setPipelineId('');
    }
  }, [pipelineId, pipelinesRes.data]);

  // Reflect tab / pipeline selection in the URL so views are shareable.
  React.useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === 'board') params.delete('tab');
    else params.set('tab', tab);
    if (pipelineId) params.set('pipeline', pipelineId);
    else params.delete('pipeline');
    const next = params.toString();
    const current = searchParams.toString();
    if (next !== current) router.replace(next ? `/pipelines?${next}` : '/pipelines', { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, pipelineId]);

  const ownerOptions = React.useMemo(
    () => [
      { value: '', label: 'All owners' },
      { value: 'me', label: 'My deals' },
      ...members.map((m) => ({ value: m.id, label: `${m.firstName} ${m.lastName}`.trim() || m.email })),
    ],
    [members],
  );

  const selectedPipeline = pipelines.find((p) => p.id === pipelineId) ?? pipelines.find((p) => p.isDefault) ?? pipelines[0] ?? null;
  const canCreatePipeline = can('pipelines.create');
  const canEditPipeline = can('pipelines.update');
  const canCreateDeals = can('deals.create');
  const canEditDeals = can('deals.update');

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (p: PipelineLite | PipelineEditRecord | null) => {
    if (!p) return;
    setEditing({
      id: p.id,
      name: p.name,
      description: p.description ?? null,
      isDefault: p.isDefault,
      stages: p.stages.map((s) => ({ id: s.id, name: s.name, color: s.color, probability: s.probability, isWon: s.isWon, isLost: s.isLost })),
    });
    setFormOpen(true);
  };

  const refreshAll = () => {
    pipelinesRes.refresh();
  };

  return (
    <div>
      <PageHeader
        icon={<KanbanSquare className="h-5 w-5" />}
        title="Pipelines"
        description="Visualise every deal by stage, drag cards to advance them, and see conversion analytics from real stage history."
        actions={
          <>
            {(canEditPipeline || canCreatePipeline) && pipelines.length > 0 ? (
              <Select
                aria-label="Select pipeline"
                value={pipelineId || (pipelines.find((p) => p.isDefault) ?? pipelines[0])?.id || ''}
                onChange={(e) => setPipelineId(e.target.value)}
                className="w-[200px]"
              >
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isDefault ? ' (default)' : ''}
                  </option>
                ))}
              </Select>
            ) : null}
            {canEditPipeline && selectedPipeline ? (
              <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => openEdit(selectedPipeline)}>
                Edit pipeline
              </Button>
            ) : null}
            {canCreatePipeline ? (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New pipeline
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          ariaLabel="Pipeline views"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'board', label: 'Board', icon: <Columns3 className="h-4 w-4" /> },
            { value: 'analytics', label: 'Analytics', icon: <BarChart3 className="h-4 w-4" /> },
          ]}
        />
        {selectedPipeline?.description ? <p className="text-[12.5px] text-muted">{selectedPipeline.description}</p> : null}
      </div>

      {pipelinesRes.loading && !pipelinesRes.data ? (
        <div>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-[76px] w-full rounded-[14px]" />
            ))}
          </div>
          <div className="flex gap-3.5 overflow-hidden">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-[420px] w-[300px] shrink-0 rounded-[16px]" />
            ))}
          </div>
        </div>
      ) : pipelinesRes.error && !pipelinesRes.data ? (
        <Card>
          <ErrorBlock message={pipelinesRes.error} onRetry={pipelinesRes.refresh} />
        </Card>
      ) : pipelines.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Columns3 className="h-6 w-6" />}
            title="No sales pipelines yet"
            description={
              canCreatePipeline
                ? 'Create your first pipeline with stages such as Qualified, Proposal and Won to start tracking deals on a Kanban board.'
                : 'A pipeline is needed before deals can be tracked. Ask an administrator to create one in Pipelines or Settings.'
            }
            action={
              canCreatePipeline ? (
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                  New pipeline
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : tab === 'board' ? (
        <BoardView
          pipelineId={pipelineId}
          currency={currency}
          canEditDeals={canEditDeals}
          canCreateDeals={canCreateDeals}
          canPipelineEdit={canEditPipeline}
          ownerId={ownerId}
          onOwnerChange={setOwnerId}
          search={search}
          onSearch={setSearch}
          ownerOptions={ownerOptions}
          pipelines={pipelines}
          onPipelinesRefresh={refreshAll}
          onEditPipeline={openEdit}
        />
      ) : (
        <AnalyticsView pipelineId={pipelineId} currency={currency} pipelines={pipelines} enabled={tab === 'analytics'} />
      )}

      <PipelineFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        pipeline={editing}
        onSaved={(saved) => {
          setPipelineId(saved.id);
          pipelinesRes.refresh();
        }}
        onDeleted={(deletedId) => {
          if (pipelineId === deletedId) setPipelineId('');
          pipelinesRes.refresh();
        }}
      />
    </div>
  );
}
