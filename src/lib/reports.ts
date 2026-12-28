import 'server-only';
import { prisma } from '@/lib/prisma';
import type { AuthContext } from '@/lib/auth';
import { format, startOfWeek, addWeeks, addDays } from 'date-fns';
import { round2 } from '@/lib/utils';
import { ACTIVITY_TYPES, LEAD_RATINGS, PRIORITY_LABELS } from '@/lib/constants';

export interface ReportFilters {
  from: Date;
  to: Date;
  userId?: string | null;
  teamId?: string | null;
  pipelineId?: string | null;
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: string;
  format?: string;
}

export interface ReportSection {
  id: string;
  title: string;
  columns: ReportColumn[];
  rows: Array<Record<string, string | number | null>>;
  note?: string;
}

export interface ReportSummaryItem {
  label: string;
  value: string;
  raw?: number;
  format?: string;
}

export interface BuiltReport {
  type: 'sales' | 'leads' | 'activities' | 'customers';
  title: string;
  periodLabel: string;
  from: string;
  to: string;
  generatedAt: string;
  currency: string;
  summary: ReportSummaryItem[];
  sections: ReportSection[];
}

function fmtMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${currency} ${Math.round(value).toLocaleString('en-US')}`;
  }
}

function fmtNum(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
}

function fmtPct(value: number): string {
  return `${round2(value)}%`;
}

function fmtDate(d: Date | null | undefined): string {
  return d ? format(d, 'MMM d, yyyy') : '—';
}

export function resolveReportFilters(ctx: AuthContext, params: URLSearchParams): ReportFilters {
  const now = new Date();
  const fromRaw = params.get('from');
  const toRaw = params.get('to');
  const from = fromRaw ? new Date(fromRaw) : new Date(now.getFullYear(), now.getMonth() - 11, 1);
  let to = toRaw ? new Date(toRaw) : now;
  if (toRaw && /^\d{4}-\d{2}-\d{2}$/.test(toRaw)) to = new Date(`${toRaw}T23:59:59.999`);
  if (Number.isNaN(from.getTime())) throw new Error('Invalid from date');
  if (Number.isNaN(to.getTime())) throw new Error('Invalid to date');
  return {
    from: from <= to ? from : to,
    to: from <= to ? to : from,
    userId: params.get('userId') || null,
    teamId: params.get('teamId') || null,
    pipelineId: params.get('pipelineId') || null,
  };
}

function userName(ctx: AuthContext, members: Array<{ userId: string; user: { firstName: string; lastName: string } }>, id: string | null | undefined): string {
  if (!id) return 'Unassigned';
  const m = members.find((x) => x.userId === id);
  return m ? `${m.user.firstName} ${m.user.lastName}` : 'Former member';
}

function teamUserIds(teamId: string | null | undefined, memberships: Array<{ teamId: string; userId: string }>): string[] | null {
  if (!teamId) return null;
  return memberships.filter((m) => m.teamId === teamId).map((m) => m.userId);
}

/**
 * Build a report exclusively from live database rows for the organization,
 * honouring the period and optional owner / team / pipeline filters.
 */
export async function buildReport(ctx: AuthContext, type: string, filters: ReportFilters): Promise<BuiltReport> {
  if (!['sales', 'leads', 'activities', 'customers'].includes(type)) throw new Error('Unknown report type');
  const orgId = ctx.organizationId;
  const { from, to } = filters;
  const [org, members, teamMembers] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true, name: true } }),
    prisma.organizationMember.findMany({ where: { organizationId: orgId }, include: { user: { select: { firstName: true, lastName: true } } } }),
    prisma.teamMember.findMany({ where: { team: { organizationId: orgId } }, select: { teamId: true, userId: true } }),
  ]);
  const currency = org?.currency || 'USD';
  const teamUsers = teamUserIds(filters.teamId, teamMembers);
  const ownerFilter = (id: string | null | undefined): boolean => {
    if (filters.userId) return id === filters.userId;
    if (teamUsers) return Boolean(id && teamUsers.includes(id));
    return true;
  };
  const periodLabel = `${format(from, 'MMM d, yyyy')} – ${format(to, 'MMM d, yyyy')}`;
  const base = { periodLabel, from: from.toISOString(), to: to.toISOString(), generatedAt: new Date().toISOString(), currency };
  if (type === 'sales') return { ...base, ...(await buildSalesReport(ctx, filters, currency, members, ownerFilter)) };
  if (type === 'leads') return { ...base, ...(await buildLeadsReport(ctx, filters, currency, members, ownerFilter)) };
  if (type === 'activities') return { ...base, ...(await buildActivitiesReport(ctx, filters, members, ownerFilter)) };
  return { ...base, ...(await buildCustomersReport(ctx, filters, currency, members, ownerFilter)) };
}

type MemberRow = Array<{ userId: string; user: { firstName: string; lastName: string } }>;

// ---------------------------------------------------------------------------
// Sales report
// ---------------------------------------------------------------------------

async function buildSalesReport(ctx: AuthContext, f: ReportFilters, currency: string, members: MemberRow, ownerFilter: (id: string | null | undefined) => boolean) {
  const orgId = ctx.organizationId;
  const teamUsers = f.teamId
    ? (await prisma.teamMember.findMany({ where: { teamId: f.teamId }, select: { userId: true } })).map((m) => m.userId)
    : null;
  const [wonAll, lostAll, openDeals, stages, targets, createdInPeriod] = await Promise.all([
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: { gte: f.from, lte: f.to } }, include: { owner: { select: { id: true, firstName: true, lastName: true } }, company: { select: { name: true } }, stage: true } }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, lostAt: { gte: f.from, lte: f.to } }, include: { owner: { select: { id: true, firstName: true, lastName: true } }, company: { select: { name: true } } } }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: null, lostAt: null }, include: { owner: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.pipelineStage.findMany({ where: { pipeline: { organizationId: orgId } }, include: { pipeline: { select: { id: true, name: true } } }, orderBy: [{ pipeline: { createdAt: 'asc' } }, { position: 'asc' }] }),
    prisma.salesTarget.findMany({ where: { organizationId: orgId } }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: f.from, lte: f.to } }, select: { id: true, value: true, ownerId: true } }),
  ]);
  const createdInPeriodWithDates = await prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: f.from, lte: f.to } }, select: { id: true, value: true, ownerId: true, createdAt: true } });
  const won = wonAll.filter((d) => ownerFilter(d.ownerId) && (!f.pipelineId || d.pipelineId === f.pipelineId));
  const lost = lostAll.filter((d) => ownerFilter(d.ownerId) && (!f.pipelineId || d.pipelineId === f.pipelineId));
  const open = openDeals.filter((d) => ownerFilter(d.ownerId) && (!f.pipelineId || d.pipelineId === f.pipelineId));

  const revenue = round2(won.reduce((s, d) => s + d.value, 0));
  const wonCount = won.length;
  const lostCount = lost.length;
  const winRate = wonCount + lostCount > 0 ? (wonCount / (wonCount + lostCount)) * 100 : 0;
  const avgDeal = wonCount > 0 ? revenue / wonCount : 0;
  const cycle = wonCount > 0 ? won.reduce((s, d) => s + Math.max(0, (d.wonAt!.getTime() - d.createdAt.getTime()) / 86_400_000), 0) / wonCount : 0;
  const pipelineValue = round2(open.reduce((s, d) => s + d.value, 0));
  const weighted = round2(open.reduce((s, d) => s + (d.value * d.probability) / 100, 0));

  const repIds = Array.from(new Set([...won.map((d) => d.ownerId), ...lost.map((d) => d.ownerId), ...open.map((d) => d.ownerId), ...createdInPeriod.filter((d) => ownerFilter(d.ownerId)).map((d) => d.ownerId)]));
  const repRows = repIds
    .map((id) => {
      const rw = won.filter((d) => d.ownerId === id);
      const rl = lost.filter((d) => d.ownerId === id);
      const ro = open.filter((d) => d.ownerId === id);
      const rv = rw.reduce((s, d) => s + d.value, 0);
      return {
        rep: id ? userName(ctx, members, id) : 'Unassigned',
        dealsWon: rw.length,
        dealsLost: rl.length,
        winRate: rw.length + rl.length > 0 ? round2((rw.length / (rw.length + rl.length)) * 100) : 0,
        revenue: round2(rv),
        avgDealSize: rw.length ? round2(rv / rw.length) : 0,
        openPipeline: round2(ro.reduce((s, d) => s + d.value, 0)),
        quotaAttainment: (() => {
          const t = targets.filter((x) => x.userId === id && x.period >= format(f.from, 'yyyy-MM') && x.period <= format(f.to, 'yyyy-MM')).reduce((s, x) => s + x.amount, 0);
          return t > 0 ? round2((rw.filter((d) => d.wonAt! >= new Date(`${format(f.from, 'yyyy-MM')}-01T00:00:00`)).reduce((s, d) => s + d.value, 0) / t) * 100) : null;
        })(),
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const monthMap = new Map<string, { won: number; revenue: number; lost: number; lostValue: number; created: number }>();
  for (const d of won) {
    const k = format(d.wonAt!, 'yyyy-MM');
    const m = monthMap.get(k) ?? { won: 0, revenue: 0, lost: 0, lostValue: 0, created: 0 };
    m.won += 1;
    m.revenue += d.value;
    monthMap.set(k, m);
  }
  for (const d of lost) {
    const k = format(d.lostAt!, 'yyyy-MM');
    const m = monthMap.get(k) ?? { won: 0, revenue: 0, lost: 0, lostValue: 0, created: 0 };
    m.lost += 1;
    m.lostValue += d.value;
    monthMap.set(k, m);
  }
  for (const d of createdInPeriodWithDates.filter((x) => ownerFilter(x.ownerId))) {
    const k = format(d.createdAt, 'yyyy-MM');
    const m = monthMap.get(k) ?? { won: 0, revenue: 0, lost: 0, lostValue: 0, created: 0 };
    m.created += 1;
    monthMap.set(k, m);
  }
  const monthRows = [...monthMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, m]) => ({ month: format(new Date(`${k}-01T00:00:00`), 'MMM yyyy'), ...m, revenue: round2(m.revenue), lostValue: round2(m.lostValue), winRate: m.won + m.lost > 0 ? round2((m.won / (m.won + m.lost)) * 100) : 0 }));

  const stageRows = stages
    .filter((s) => !f.pipelineId || s.pipelineId === f.pipelineId)
    .map((s) => {
      const list = s.isWon ? won.filter((d) => d.stageId === s.id) : s.isLost ? lost.filter((d) => d.stageId === s.id) : open.filter((d) => d.stageId === s.id);
      return {
        stage: s.name,
        pipeline: s.pipeline.name,
        probability: s.probability,
        deals: list.length,
        value: round2(list.reduce((sum, d) => sum + d.value, 0)),
        weighted: s.isWon ? round2(list.reduce((sum, d) => sum + d.value, 0)) : s.isLost ? 0 : round2(list.reduce((sum, d) => sum + (d.value * s.probability) / 100, 0)),
      };
    })
    .filter((r) => r.deals > 0);

  const wonRows = [...won]
    .sort((a, b) => b.value - a.value)
    .map((d) => ({
      deal: d.name,
      company: d.company?.name || '—',
      owner: userName(ctx, members, d.ownerId),
      value: round2(d.value),
      stage: d.stage.name,
      closedOn: fmtDate(d.wonAt),
      cycleDays: Math.round(Math.max(0, (d.wonAt!.getTime() - d.createdAt.getTime()) / 86_400_000)),
    }));

  const lostRows = [...lost]
    .sort((a, b) => b.value - a.value)
    .map((d) => ({
      deal: d.name,
      company: d.company?.name || '—',
      owner: userName(ctx, members, d.ownerId),
      value: round2(d.value),
      lostOn: fmtDate(d.lostAt),
      reason: d.lostReason || '—',
    }));

  const targetRows = targets
    .filter((t) => t.period >= format(f.from, 'yyyy-MM') && t.period <= format(f.to, 'yyyy-MM'))
    .filter((t) => (f.userId ? t.userId === f.userId : teamUsers ? Boolean(t.userId && teamUsers.includes(t.userId)) : true))
    .map((t) => {
      const monthWon = won.filter((d) => d.wonAt && format(d.wonAt, 'yyyy-MM') === t.period);
      const achieved = t.userId
        ? monthWon.filter((d) => d.ownerId === t.userId).reduce((s, d) => s + d.value, 0)
        : monthWon.reduce((s, d) => s + d.value, 0);
      return {
        period: format(new Date(`${t.period}-01T00:00:00`), 'MMM yyyy'),
        target: round2(t.amount),
        achieved: round2(achieved),
        attainment: t.amount > 0 ? round2((achieved / t.amount) * 100) : 0,
      };
    });

  return {
    type: 'sales' as const,
    title: 'Sales Report',
    summary: [
      { label: 'Revenue Won', value: fmtMoney(revenue, currency), raw: revenue, format: 'currency' },
      { label: 'Deals Won', value: fmtNum(wonCount), raw: wonCount },
      { label: 'Deals Lost', value: fmtNum(lostCount), raw: lostCount },
      { label: 'Win Rate', value: fmtPct(winRate), raw: round2(winRate), format: 'percent' },
      { label: 'Avg Deal Size', value: fmtMoney(avgDeal, currency), raw: round2(avgDeal), format: 'currency' },
      { label: 'Avg Sales Cycle', value: `${round2(cycle)} days`, raw: round2(cycle) },
      { label: 'Open Pipeline', value: fmtMoney(pipelineValue, currency), raw: pipelineValue, format: 'currency' },
      { label: 'Weighted Pipeline', value: fmtMoney(weighted, currency), raw: weighted, format: 'currency' },
    ],
    sections: [
      { id: 'rep_performance', title: 'Sales by Representative', columns: [{ key: 'rep', label: 'Representative' }, { key: 'dealsWon', label: 'Won', align: 'right' }, { key: 'dealsLost', label: 'Lost', align: 'right' }, { key: 'winRate', label: 'Win Rate', align: 'right', format: 'percent' }, { key: 'revenue', label: 'Revenue', align: 'right', format: 'currency' }, { key: 'avgDealSize', label: 'Avg Deal', align: 'right', format: 'currency' }, { key: 'openPipeline', label: 'Open Pipeline', align: 'right', format: 'currency' }], rows: repRows },
      { id: 'monthly_revenue', title: 'Revenue by Month', columns: [{ key: 'month', label: 'Month' }, { key: 'won', label: 'Deals Won', align: 'right' }, { key: 'revenue', label: 'Revenue', align: 'right', format: 'currency' }, { key: 'lost', label: 'Deals Lost', align: 'right' }, { key: 'lostValue', label: 'Lost Value', align: 'right', format: 'currency' }, { key: 'winRate', label: 'Win Rate', align: 'right', format: 'percent' }], rows: monthRows },
      { id: 'deals_by_stage', title: 'Deals by Stage', columns: [{ key: 'stage', label: 'Stage' }, { key: 'pipeline', label: 'Pipeline' }, { key: 'probability', label: 'Probability', align: 'right', format: 'percent' }, { key: 'deals', label: 'Deals', align: 'right' }, { key: 'value', label: 'Value', align: 'right', format: 'currency' }, { key: 'weighted', label: 'Weighted', align: 'right', format: 'currency' }], rows: stageRows, note: 'Open deals are counted in their current stage; won and lost deals only in the winning/losing stage.' },
      { id: 'won_deals', title: 'Won Deals', columns: [{ key: 'deal', label: 'Deal' }, { key: 'company', label: 'Company' }, { key: 'owner', label: 'Owner' }, { key: 'value', label: 'Value', align: 'right', format: 'currency' }, { key: 'closedOn', label: 'Closed On' }, { key: 'cycleDays', label: 'Cycle (days)', align: 'right' }], rows: wonRows },
      { id: 'lost_deals', title: 'Lost Deals', columns: [{ key: 'deal', label: 'Deal' }, { key: 'company', label: 'Company' }, { key: 'owner', label: 'Owner' }, { key: 'value', label: 'Value', align: 'right', format: 'currency' }, { key: 'lostOn', label: 'Lost On' }, { key: 'reason', label: 'Reason' }], rows: lostRows },
      ...(targetRows.length ? [{ id: 'targets', title: 'Revenue vs Target', columns: [{ key: 'period', label: 'Period' }, { key: 'target', label: 'Target', align: 'right' as const, format: 'currency' as const }, { key: 'achieved', label: 'Achieved', align: 'right' as const, format: 'currency' as const }, { key: 'attainment', label: 'Attainment', align: 'right' as const, format: 'percent' as const }], rows: targetRows }] : []),
    ],
  };
}

// ---------------------------------------------------------------------------
// Leads report
// ---------------------------------------------------------------------------

async function buildLeadsReport(ctx: AuthContext, f: ReportFilters, currency: string, members: MemberRow, ownerFilter: (id: string | null | undefined) => boolean) {
  const orgId = ctx.organizationId;
  const leads = (await prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: f.from, lte: f.to } }, include: { owner: { select: { id: true, firstName: true, lastName: true } } } })).filter((l) => ownerFilter(l.ownerId));
  const allOpen = (await prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null, status: { notIn: ['Converted', 'Lost', 'Unqualified'] } }, select: { id: true, status: true, score: true, ownerId: true, createdAt: true, source: true, estimatedBudget: true } })).filter((l) => ownerFilter(l.ownerId));
  const total = leads.length;
  const converted = leads.filter((l) => l.status === 'Converted' || l.convertedAt).length;
  const qualified = leads.filter((l) => ['Qualified', 'Converted'].includes(l.status)).length;
  const unassigned = leads.filter((l) => !l.ownerId).length;
  const avgScore = total > 0 ? round2(leads.reduce((s, l) => s + l.score, 0) / total) : 0;
  const hot = leads.filter((l) => l.rating === 'HOT').length;

  const sourceRows = [...new Set(leads.map((l) => l.source || 'Unknown'))]
    .map((src) => {
      const list = leads.filter((l) => (l.source || 'Unknown') === src);
      const conv = list.filter((l) => l.status === 'Converted' || l.convertedAt).length;
      return { source: src, leads: list.length, share: total ? round2((list.length / total) * 100) : 0, converted: conv, conversionRate: list.length ? round2((conv / list.length) * 100) : 0, estBudget: round2(list.reduce((s, l) => s + (l.estimatedBudget ?? 0), 0)) };
    })
    .sort((a, b) => b.leads - a.leads);

  const statusNames = [...new Set(leads.map((l) => l.status))];
  const statusRows = statusNames.map((st) => {
    const list = leads.filter((l) => l.status === st);
    return { status: st, leads: list.length, share: total ? round2((list.length / total) * 100) : 0, avgScore: list.length ? round2(list.reduce((s, l) => s + l.score, 0) / list.length) : 0 };
  }).sort((a, b) => b.leads - a.leads);

  const ratingRows = LEAD_RATINGS.map((r) => {
    const list = leads.filter((l) => l.rating === r);
    return { rating: String(r).charAt(0) + String(r).slice(1).toLowerCase(), leads: list.length, share: total ? round2((list.length / total) * 100) : 0, avgScore: list.length ? round2(list.reduce((s, l) => s + l.score, 0) / list.length) : 0 };
  });

  const repIds = Array.from(new Set(leads.map((l) => l.ownerId)));
  const repRows = repIds.map((id) => {
    const list = leads.filter((l) => l.ownerId === id);
    const conv = list.filter((l) => l.status === 'Converted' || l.convertedAt).length;
    return { rep: id ? userName(ctx, members, id) : 'Unassigned', assigned: list.length, converted: conv, conversionRate: list.length ? round2((conv / list.length) * 100) : 0, avgScore: list.length ? round2(list.reduce((s, l) => s + l.score, 0) / list.length) : 0 };
  }).sort((a, b) => b.assigned - a.assigned);

  const now = new Date();
  const buckets = [
    { label: '0–7 days', min: 0, max: 7 },
    { label: '8–14 days', min: 8, max: 14 },
    { label: '15–30 days', min: 15, max: 30 },
    { label: '31–60 days', min: 31, max: 60 },
    { label: '60+ days', min: 61, max: Infinity },
  ];
  const agingRows = buckets.map((b) => {
    const list = allOpen.filter((l) => {
      const days = Math.floor((now.getTime() - l.createdAt.getTime()) / 86_400_000);
      return days >= b.min && days <= b.max;
    });
    return { age: b.label, openLeads: list.length, avgScore: list.length ? round2(list.reduce((s, x) => s + x.score, 0) / list.length) : 0, estBudget: round2(list.reduce((s, x) => s + (x.estimatedBudget ?? 0), 0)) };
  });

  const industryRows = [...new Set(leads.map((l) => l.industry || 'Unknown'))].map((ind) => {
    const list = leads.filter((l) => (l.industry || 'Unknown') === ind);
    const conv = list.filter((l) => l.status === 'Converted' || l.convertedAt).length;
    return { industry: ind, leads: list.length, converted: conv, conversionRate: list.length ? round2((conv / list.length) * 100) : 0 };
  }).sort((a, b) => b.leads - a.leads).slice(0, 12);

  return {
    type: 'leads' as const,
    title: 'Lead Report',
    summary: [
      { label: 'Leads Created', value: fmtNum(total), raw: total },
      { label: 'Qualified', value: fmtNum(qualified), raw: qualified },
      { label: 'Converted', value: fmtNum(converted), raw: converted },
      { label: 'Conversion Rate', value: fmtPct(total ? (converted / total) * 100 : 0), raw: total ? round2((converted / total) * 100) : 0, format: 'percent' },
      { label: 'Avg Lead Score', value: fmtNum(avgScore), raw: avgScore },
      { label: 'Hot Leads', value: fmtNum(hot), raw: hot },
      { label: 'Unassigned', value: fmtNum(unassigned), raw: unassigned },
      { label: 'Estimated Budget', value: fmtMoney(leads.reduce((s, l) => s + (l.estimatedBudget ?? 0), 0), currency), raw: round2(leads.reduce((s, l) => s + (l.estimatedBudget ?? 0), 0)), format: 'currency' },
    ],
    sections: [
      { id: 'by_source', title: 'Leads by Source', columns: [{ key: 'source', label: 'Source' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'share', label: 'Share', align: 'right', format: 'percent' }, { key: 'converted', label: 'Converted', align: 'right' }, { key: 'conversionRate', label: 'Conversion', align: 'right', format: 'percent' }, { key: 'estBudget', label: 'Est. Budget', align: 'right', format: 'currency' }], rows: sourceRows },
      { id: 'by_status', title: 'Leads by Status', columns: [{ key: 'status', label: 'Status' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'share', label: 'Share', align: 'right', format: 'percent' }, { key: 'avgScore', label: 'Avg Score', align: 'right' }], rows: statusRows },
      { id: 'by_rating', title: 'Leads by Rating', columns: [{ key: 'rating', label: 'Rating' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'share', label: 'Share', align: 'right', format: 'percent' }, { key: 'avgScore', label: 'Avg Score', align: 'right' }], rows: ratingRows },
      { id: 'by_rep', title: 'Conversion by Representative', columns: [{ key: 'rep', label: 'Representative' }, { key: 'assigned', label: 'Leads', align: 'right' }, { key: 'converted', label: 'Converted', align: 'right' }, { key: 'conversionRate', label: 'Conversion', align: 'right', format: 'percent' }, { key: 'avgScore', label: 'Avg Score', align: 'right' }], rows: repRows },
      { id: 'aging', title: 'Open Lead Aging (as of today)', columns: [{ key: 'age', label: 'Age Bucket' }, { key: 'openLeads', label: 'Open Leads', align: 'right' }, { key: 'avgScore', label: 'Avg Score', align: 'right' }], rows: agingRows, note: `Based on ${allOpen.length} currently open leads (not Converted, Lost or Unqualified).` },
      { id: 'by_industry', title: 'Leads by Industry', columns: [{ key: 'industry', label: 'Industry' }, { key: 'leads', label: 'Leads', align: 'right' }, { key: 'converted', label: 'Converted', align: 'right' }, { key: 'conversionRate', label: 'Conversion', align: 'right', format: 'percent' }], rows: industryRows },
    ],
  };
}

// ---------------------------------------------------------------------------
// Activities report
// ---------------------------------------------------------------------------

async function buildActivitiesReport(ctx: AuthContext, f: ReportFilters, members: MemberRow, ownerFilter: (id: string | null | undefined) => boolean) {
  const orgId = ctx.organizationId;
  const [activitiesRaw, tasksRaw, emailsRaw] = await Promise.all([
    prisma.activity.findMany({ where: { organizationId: orgId, createdAt: { gte: f.from, lte: f.to } }, include: { assignedTo: { select: { id: true, firstName: true, lastName: true } }, lead: { select: { id: true, firstName: true, lastName: true } }, deal: { select: { id: true, name: true } } } }),
    prisma.task.findMany({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: f.from, lte: f.to } }, include: { assignedTo: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.email.findMany({ where: { organizationId: orgId, createdAt: { gte: f.from, lte: f.to } }, select: { id: true, userId: true, status: true, createdAt: true } }),
  ]);
  const activities = activitiesRaw.filter((a) => ownerFilter(a.assignedToId));
  const tasks = tasksRaw.filter((t) => ownerFilter(t.assignedToId));
  const emails = emailsRaw.filter((e) => ownerFilter(e.userId));

  const completed = activities.filter((a) => a.status === 'COMPLETED').length;
  const pending = activities.filter((a) => a.status === 'PENDING' || a.status === 'IN_PROGRESS').length;
  const overdue = activities.filter((a) => ['PENDING', 'IN_PROGRESS'].includes(a.status) && a.dueAt && a.dueAt < new Date()).length;
  const calls = activities.filter((a) => a.type === 'CALL').length;
  const meetings = activities.filter((a) => a.type === 'MEETING').length;
  const tasksCompleted = tasks.filter((t) => t.status === 'COMPLETED').length;
  const tasksOverdue = tasks.filter((t) => !['COMPLETED', 'CANCELLED'].includes(t.status) && t.dueDate && t.dueDate < new Date()).length;

  const typeRows = ACTIVITY_TYPES.map((type) => {
    const list = activities.filter((a) => a.type === type);
    const comp = list.filter((a) => a.status === 'COMPLETED').length;
    return { type, label: type.replace('_', ' '), total: list.length, completed: comp, pending: list.filter((a) => a.status === 'PENDING' || a.status === 'IN_PROGRESS').length, completionRate: list.length ? round2((comp / list.length) * 100) : 0 };
  }).filter((r) => r.total > 0);

  const statusNames = ['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'COMPLETED', 'CANCELLED'];
  const taskStatusRows = statusNames.map((st) => {
    const list = tasks.filter((t) => t.status === st);
    return { status: st.replace('_', ' '), tasks: list.length, share: tasks.length ? round2((list.length / tasks.length) * 100) : 0 };
  });

  const now = new Date();
  const overdueRows = [
    ...activities.filter((a) => ['PENDING', 'IN_PROGRESS'].includes(a.status) && a.dueAt && a.dueAt < now).map((a) => ({
      itemType: 'Activity',
      title: a.title,
      assignee: a.assignedTo ? `${a.assignedTo.firstName} ${a.assignedTo.lastName}` : 'Unassigned',
      related: a.deal?.name || (a.lead ? `${a.lead.firstName} ${a.lead.lastName}` : '—'),
      dueDate: fmtDate(a.dueAt),
      daysOverdue: Math.floor((now.getTime() - a.dueAt!.getTime()) / 86_400_000),
      priority: PRIORITY_LABELS[a.priority] || a.priority,
    })),
    ...tasks.filter((t) => !['COMPLETED', 'CANCELLED'].includes(t.status) && t.dueDate && t.dueDate < now).map((t) => ({
      itemType: 'Task',
      title: t.title,
      assignee: t.assignedTo ? `${t.assignedTo.firstName} ${t.assignedTo.lastName}` : 'Unassigned',
      related: '—',
      dueDate: fmtDate(t.dueDate),
      daysOverdue: Math.floor((now.getTime() - t.dueDate!.getTime()) / 86_400_000),
      priority: PRIORITY_LABELS[t.priority] || t.priority,
    })),
  ].sort((a, b) => b.daysOverdue - a.daysOverdue);

  const repIds = Array.from(new Set([...activities.map((a) => a.assignedToId), ...tasks.map((t) => t.assignedToId), ...emails.map((e) => e.userId)]));
  const repRows = repIds.map((id) => {
    const ra = activities.filter((a) => a.assignedToId === id);
    const rt = tasks.filter((t) => t.assignedToId === id);
    return {
      rep: id ? userName(ctx, members, id) : 'Unassigned',
      activities: ra.length,
      completed: ra.filter((a) => a.status === 'COMPLETED').length,
      calls: ra.filter((a) => a.type === 'CALL').length,
      meetings: ra.filter((a) => a.type === 'MEETING').length,
      tasksCompleted: rt.filter((t) => t.status === 'COMPLETED').length,
      tasksOverdue: rt.filter((t) => !['COMPLETED', 'CANCELLED'].includes(t.status) && t.dueDate && t.dueDate < now).length,
      emailsSent: emails.filter((e) => e.userId === id && e.status === 'SENT').length,
    };
  }).sort((a, b) => b.activities + b.tasksCompleted - (a.activities + a.tasksCompleted));

  // Weekly volume
  const weekStart = startOfWeek(f.from, { weekStartsOn: 1 });
  const weekRows: Array<{ week: string; activities: number; tasksCreated: number; tasksCompleted: number; emailsSent: number }> = [];
  let cursor = weekStart;
  let guard = 0;
  while (cursor <= f.to && guard < 60) {
    const next = addWeeks(cursor, 1);
    const inWeek = (d: Date | null | undefined) => d && d >= cursor && d < next;
    weekRows.push({
      week: `${format(cursor, 'MMM d')} – ${format(addDays(next, -1), 'MMM d')}`,
      activities: activities.filter((a) => inWeek(a.completedAt ?? a.createdAt)).length,
      tasksCreated: tasks.filter((t) => inWeek(t.createdAt)).length,
      tasksCompleted: tasks.filter((t) => inWeek(t.completedAt)).length,
      emailsSent: emails.filter((e) => e.status === 'SENT' && inWeek(e.createdAt)).length,
    });
    cursor = next;
    guard += 1;
  }
  const weekly = weekRows.slice(-26);

  return {
    type: 'activities' as const,
    title: 'Activity Report',
    summary: [
      { label: 'Activities Logged', value: fmtNum(activities.length), raw: activities.length },
      { label: 'Completed', value: fmtNum(completed), raw: completed },
      { label: 'Pending', value: fmtNum(pending), raw: pending },
      { label: 'Overdue Activities', value: fmtNum(overdue), raw: overdue },
      { label: 'Calls', value: fmtNum(calls), raw: calls },
      { label: 'Meetings', value: fmtNum(meetings), raw: meetings },
      { label: 'Tasks Completed', value: fmtNum(tasksCompleted), raw: tasksCompleted },
      { label: 'Tasks Overdue', value: fmtNum(tasksOverdue), raw: tasksOverdue },
    ],
    sections: [
      { id: 'by_type', title: 'Activities by Type', columns: [{ key: 'label', label: 'Type' }, { key: 'total', label: 'Total', align: 'right' }, { key: 'completed', label: 'Completed', align: 'right' }, { key: 'pending', label: 'Pending', align: 'right' }, { key: 'completionRate', label: 'Completion', align: 'right', format: 'percent' }], rows: typeRows },
      { id: 'tasks_by_status', title: 'Tasks by Status', columns: [{ key: 'status', label: 'Status' }, { key: 'tasks', label: 'Tasks', align: 'right' }, { key: 'share', label: 'Share', align: 'right', format: 'percent' }], rows: taskStatusRows },
      { id: 'overdue', title: 'Overdue Items', columns: [{ key: 'itemType', label: 'Type' }, { key: 'title', label: 'Title' }, { key: 'assignee', label: 'Assignee' }, { key: 'related', label: 'Related To' }, { key: 'dueDate', label: 'Due' }, { key: 'daysOverdue', label: 'Days Overdue', align: 'right' }, { key: 'priority', label: 'Priority' }], rows: overdueRows, note: `${overdueRows.length} open item(s) past their due date as of ${format(now, 'MMM d, yyyy')}.` },
      { id: 'by_rep', title: 'Productivity by Representative', columns: [{ key: 'rep', label: 'Representative' }, { key: 'activities', label: 'Activities', align: 'right' }, { key: 'completed', label: 'Completed', align: 'right' }, { key: 'calls', label: 'Calls', align: 'right' }, { key: 'meetings', label: 'Meetings', align: 'right' }, { key: 'tasksCompleted', label: 'Tasks Done', align: 'right' }, { key: 'tasksOverdue', label: 'Tasks Overdue', align: 'right' }, { key: 'emailsSent', label: 'Emails Sent', align: 'right' }], rows: repRows },
      { id: 'weekly_volume', title: 'Activity Volume by Week', columns: [{ key: 'week', label: 'Week' }, { key: 'activities', label: 'Activities', align: 'right' }, { key: 'tasksCreated', label: 'Tasks Created', align: 'right' }, { key: 'tasksCompleted', label: 'Tasks Completed', align: 'right' }, { key: 'emailsSent', label: 'Emails Sent', align: 'right' }], rows: weekly },
    ],
  };
}

// ---------------------------------------------------------------------------
// Customers report
// ---------------------------------------------------------------------------

async function buildCustomersReport(ctx: AuthContext, f: ReportFilters, currency: string, members: MemberRow, ownerFilter: (id: string | null | undefined) => boolean) {
  const orgId = ctx.organizationId;
  const [contactsRaw, companiesRaw, wonAll, openAll, emails, activities] = await Promise.all([
    prisma.contact.findMany({ where: { organizationId: orgId, deletedAt: null }, include: { company: { select: { id: true, name: true } } } }),
    prisma.company.findMany({ where: { organizationId: orgId, deletedAt: null }, select: { id: true, name: true, industry: true, country: true, createdAt: true, ownerId: true } }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: { not: null } }, select: { id: true, value: true, companyId: true, contactId: true, ownerId: true, wonAt: true, name: true } }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: null, lostAt: null }, select: { id: true, value: true, companyId: true, contactId: true, ownerId: true } }),
    prisma.email.findMany({ where: { organizationId: orgId }, select: { contactId: true, companyId: true, createdAt: true, status: true, userId: true } }),
    prisma.activity.findMany({ where: { organizationId: orgId }, select: { contactId: true, companyId: true, createdAt: true, assignedToId: true, status: true } }),
  ]);
  const contacts = contactsRaw.filter((c) => ownerFilter(c.ownerId));
  const companies = companiesRaw.filter((c) => ownerFilter(c.ownerId));
  const won = wonAll.filter((d) => ownerFilter(d.ownerId));
  const open = openAll.filter((d) => ownerFilter(d.ownerId));
  const emailsF = emails.filter((e) => ownerFilter(e.userId));
  const acts = activities.filter((a) => ownerFilter(a.assignedToId));

  const newContacts = contacts.filter((c) => c.createdAt >= f.from && c.createdAt <= f.to);
  const newCompanies = companies.filter((c) => c.createdAt >= f.from && c.createdAt <= f.to);
  const revenue = round2(won.reduce((s, d) => s + d.value, 0));
  const customersWithOpen = new Set(open.map((d) => d.companyId || d.contactId).filter(Boolean)).size;
  const repeatBuyers = (() => {
    const counts = new Map<string, number>();
    for (const d of won) if (d.companyId) counts.set(d.companyId, (counts.get(d.companyId) ?? 0) + 1);
    return [...counts.values()].filter((c) => c > 1).length;
  })();

  const companyRows = companies
    .map((c) => {
      const cc = contacts.filter((x) => x.companyId === c.id);
      const cw = won.filter((d) => d.companyId === c.id);
      const co = open.filter((d) => d.companyId === c.id);
      return { company: c.name, industry: c.industry || '—', country: c.country || '—', contacts: cc.length, wonDeals: cw.length, revenue: round2(cw.reduce((s, d) => s + d.value, 0)), openPipeline: round2(co.reduce((s, d) => s + d.value, 0)) };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const countryRows = [...new Set(contacts.map((c) => c.country || 'Unknown'))]
    .map((country) => {
      const list = contacts.filter((c) => (c.country || 'Unknown') === country);
      return { country, contacts: list.length, share: contacts.length ? round2((list.length / contacts.length) * 100) : 0, companies: new Set(list.map((c) => c.companyId).filter(Boolean)).size };
    })
    .sort((a, b) => b.contacts - a.contacts)
    .slice(0, 15);

  const monthRows: Array<{ month: string; newContacts: number; newCompanies: number }> = [];
  let cursor = new Date(f.from.getFullYear(), f.from.getMonth(), 1);
  let guard = 0;
  while (cursor <= f.to && guard < 36) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    monthRows.push({
      month: format(cursor, 'MMM yyyy'),
      newContacts: newContacts.filter((c) => c.createdAt >= cursor && c.createdAt < next).length,
      newCompanies: newCompanies.filter((c) => c.createdAt >= cursor && c.createdAt < next).length,
    });
    cursor = next;
    guard += 1;
  }

  const topCustomerRows = companies
    .map((c) => {
      const cw = won.filter((d) => d.companyId === c.id);
      const emailDates = emailsF.filter((e) => e.companyId === c.id).map((e) => e.createdAt);
      const actDates = acts.filter((a) => a.companyId === c.id).map((a) => a.createdAt);
      const all = [...emailDates, ...actDates];
      const lastInteraction = all.length ? new Date(Math.max(...all.map((d) => d.getTime()))) : null;
      return { company: c.name, wonDeals: cw.length, revenue: round2(cw.reduce((s, d) => s + d.value, 0)), industry: c.industry || '—', lastInteraction: fmtDate(lastInteraction), owner: userName(ctx, members, c.ownerId) };
    })
    .filter((r) => r.wonDeals > 0)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 20);

  const contactInteractionRows = contacts
    .map((c) => {
      const emailCount = emailsF.filter((e) => e.contactId === c.id).length;
      const sentCount = emailsF.filter((e) => e.contactId === c.id && e.status === 'SENT').length;
      const actList = acts.filter((a) => a.contactId === c.id);
      const dates = [...emailsF.filter((e) => e.contactId === c.id).map((e) => e.createdAt), ...actList.map((a) => a.createdAt)];
      return {
        contact: `${c.firstName} ${c.lastName}`,
        company: c.company?.name || '—',
        emails: emailCount,
        emailsSent: sentCount,
        activities: actList.length,
        completed: actList.filter((a) => a.status === 'COMPLETED').length,
        lastInteraction: dates.length ? fmtDate(new Date(Math.max(...dates.map((d) => d.getTime())))) : '—',
      };
    })
    .filter((r) => r.emails > 0 || r.activities > 0)
    .sort((a, b) => b.emails + b.activities - (a.emails + a.activities))
    .slice(0, 30);

  return {
    type: 'customers' as const,
    title: 'Customer Report',
    summary: [
      { label: 'Total Contacts', value: fmtNum(contacts.length), raw: contacts.length },
      { label: 'New Contacts', value: fmtNum(newContacts.length), raw: newContacts.length },
      { label: 'Total Companies', value: fmtNum(companies.length), raw: companies.length },
      { label: 'New Companies', value: fmtNum(newCompanies.length), raw: newCompanies.length },
      { label: 'Customer Revenue', value: fmtMoney(revenue, currency), raw: revenue, format: 'currency' },
      { label: 'Accounts with Open Deals', value: fmtNum(customersWithOpen), raw: customersWithOpen },
      { label: 'Repeat Buyers', value: fmtNum(repeatBuyers), raw: repeatBuyers },
      { label: 'Emails Sent', value: fmtNum(emailsF.filter((e) => e.status === 'SENT').length), raw: emailsF.filter((e) => e.status === 'SENT').length },
    ],
    sections: [
      { id: 'by_company', title: 'Contacts, Deals & Revenue by Company', columns: [{ key: 'company', label: 'Company' }, { key: 'industry', label: 'Industry' }, { key: 'country', label: 'Country' }, { key: 'contacts', label: 'Contacts', align: 'right' }, { key: 'wonDeals', label: 'Won Deals', align: 'right' }, { key: 'revenue', label: 'Revenue', align: 'right', format: 'currency' }, { key: 'openPipeline', label: 'Open Pipeline', align: 'right', format: 'currency' }], rows: companyRows },
      { id: 'top_customers', title: 'Top Customers by Revenue', columns: [{ key: 'company', label: 'Customer' }, { key: 'industry', label: 'Industry' }, { key: 'owner', label: 'Owner' }, { key: 'wonDeals', label: 'Deals', align: 'right' }, { key: 'revenue', label: 'Revenue', align: 'right', format: 'currency' }, { key: 'lastInteraction', label: 'Last Interaction' }], rows: topCustomerRows },
      { id: 'growth', title: 'Customer Growth by Month', columns: [{ key: 'month', label: 'Month' }, { key: 'newContacts', label: 'New Contacts', align: 'right' }, { key: 'newCompanies', label: 'New Companies', align: 'right' }], rows: monthRows },
      { id: 'by_country', title: 'Contacts by Country', columns: [{ key: 'country', label: 'Country' }, { key: 'contacts', label: 'Contacts', align: 'right' }, { key: 'share', label: 'Share', align: 'right', format: 'percent' }, { key: 'companies', label: 'Companies', align: 'right' }], rows: countryRows },
      { id: 'interactions', title: 'Customer Interactions', columns: [{ key: 'contact', label: 'Contact' }, { key: 'company', label: 'Company' }, { key: 'emails', label: 'Emails', align: 'right' }, { key: 'emailsSent', label: 'Sent', align: 'right' }, { key: 'activities', label: 'Activities', align: 'right' }, { key: 'completed', label: 'Completed', align: 'right' }, { key: 'lastInteraction', label: 'Last Interaction' }], rows: contactInteractionRows },
    ],
  };
}

/** Human-readable summary of a report for embedding in PDFs / logs. */
export function reportPeriodLabel(f: ReportFilters): string {
  return `${format(f.from, 'MMM d, yyyy')} – ${format(f.to, 'MMM d, yyyy')}`;
}
