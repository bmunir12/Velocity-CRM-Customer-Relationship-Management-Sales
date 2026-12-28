import 'server-only';
import { prisma } from '@/lib/prisma';
import type { AuthContext } from '@/lib/auth';
import { addMonths, startOfMonth, endOfMonth, format, subMonths, startOfDay, addDays } from 'date-fns';
import { round2, parseJson } from '@/lib/utils';
import { DASHBOARD_WIDGETS } from '@/lib/constants';

// ---------------------------------------------------------------------------
// Date range helpers
// ---------------------------------------------------------------------------

export interface DashboardRange {
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  preset: string;
}

export function resolveDashboardRange(params: URLSearchParams, now = new Date()): DashboardRange {
  const preset = params.get('preset') || (params.get('from') || params.get('to') ? 'custom' : 'last_12_months');
  let from: Date;
  let to: Date = now;
  if (preset === 'custom') {
    const f = params.get('from');
    const t = params.get('to');
    from = f ? new Date(f) : startOfMonth(subMonths(now, 11));
    to = t ? new Date(`${t}T23:59:59.999`) : now;
  } else if (preset === 'this_month') {
    from = startOfMonth(now);
  } else if (preset === 'last_month') {
    from = startOfMonth(subMonths(now, 1));
    to = endOfMonth(subMonths(now, 1));
  } else if (preset === 'this_quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    from = new Date(now.getFullYear(), qStartMonth, 1);
  } else if (preset === 'this_year') {
    from = new Date(now.getFullYear(), 0, 1);
  } else if (preset === 'last_30_days') {
    from = startOfDay(addDays(now, -29));
  } else if (preset === 'last_90_days') {
    from = startOfDay(addDays(now, -89));
  } else {
    // last_12_months
    from = startOfMonth(subMonths(now, 11));
  }
  if (Number.isNaN(from.getTime())) from = startOfMonth(subMonths(now, 11));
  if (Number.isNaN(to.getTime())) to = now;
  if (to < from) [from, to] = [to, from];
  const span = to.getTime() - from.getTime();
  const prevTo = new Date(from.getTime() - 1);
  const prevFrom = new Date(from.getTime() - span - 1);
  return { from, to, prevFrom, prevTo, preset };
}

function monthKeys(from: Date, to: Date): string[] {
  const keys: string[] = [];
  let cursor = startOfMonth(from);
  const end = startOfMonth(to);
  let guard = 0;
  while (cursor <= end && guard < 60) {
    keys.push(format(cursor, 'yyyy-MM'));
    cursor = addMonths(cursor, 1);
    guard += 1;
  }
  return keys;
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return format(new Date(y, m - 1, 1), 'MMM yy');
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return round2(((current - previous) / previous) * 100);
}

// ---------------------------------------------------------------------------
// Dashboard payload
// ---------------------------------------------------------------------------

export async function getDashboardData(ctx: AuthContext, params: URLSearchParams) {
  const range = resolveDashboardRange(params);
  const orgId = ctx.organizationId;
  const { from, to, prevFrom, prevTo } = range;

  const dealSel = { id: true, value: true, probability: true, ownerId: true, stageId: true, pipelineId: true, source: true, createdAt: true, wonAt: true, lostAt: true, expectedCloseDate: true, name: true, currency: true, updatedAt: true } as const;

  const [
    wonDealsPeriod, wonDealsPrev, lostDealsPeriod, lostDealsPrev,
    openDeals, createdDealsPeriod, dealsWonAll, dealsLostAll,
    leadsPeriod, leadsPrev, leadsAll, contactsPeriod, contactsPrev,
    _companiesPeriod, _activitiesPeriod, _activitiesPrev, tasksCompletedPeriod, tasksOverdue, tasksOpen, eventsUpcoming,
    stages, pipelines, owners, emailSentPeriod, emailFailedPeriod,
    recentLeads, recentDeals, upcomingActivities, overdueTasks, upcomingMeetings, notifications, targets,
  ] = await Promise.all([
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: { gte: from, lte: to } }, select: dealSel }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: { gte: prevFrom, lte: prevTo } }, select: dealSel }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, lostAt: { gte: from, lte: to } }, select: dealSel }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, lostAt: { gte: prevFrom, lte: prevTo } }, select: dealSel }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: null, lostAt: null }, select: dealSel }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to } }, select: dealSel }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, wonAt: { not: null } }, select: dealSel }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null, lostAt: { not: null } }, select: dealSel }),
    prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to } }, select: { id: true, status: true, source: true, rating: true, ownerId: true, createdAt: true, convertedAt: true, score: true, industry: true, companyName: true, estimatedBudget: true } }),
    prisma.lead.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: prevFrom, lte: prevTo } } }),
    prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null }, select: { id: true, status: true, source: true, rating: true, ownerId: true, createdAt: true, convertedAt: true, score: true, industry: true, estimatedBudget: true, firstName: true, lastName: true, email: true, companyName: true } }),
    prisma.contact.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to } } }),
    prisma.contact.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: prevFrom, lte: prevTo } } }),
    prisma.company.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to } } }),
    prisma.activity.count({ where: { organizationId: orgId, createdAt: { gte: from, lte: to } } }),
    prisma.activity.count({ where: { organizationId: orgId, createdAt: { gte: prevFrom, lte: prevTo } } }),
    prisma.task.count({ where: { organizationId: orgId, deletedAt: null, completedAt: { gte: from, lte: to } } }),
    prisma.task.count({ where: { organizationId: orgId, deletedAt: null, status: { notIn: ['COMPLETED', 'CANCELLED'] }, dueDate: { lt: new Date() } } }),
    prisma.task.count({ where: { organizationId: orgId, deletedAt: null, status: { notIn: ['COMPLETED', 'CANCELLED'] } } }),
    prisma.calendarEvent.findMany({ where: { organizationId: orgId, startAt: { gte: new Date(), lte: addDays(new Date(), 30) } }, orderBy: { startAt: 'asc' }, take: 8, include: { owner: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.pipelineStage.findMany({ where: { pipeline: { organizationId: orgId } }, include: { pipeline: { select: { id: true, name: true } } }, orderBy: [{ pipeline: { createdAt: 'asc' } }, { position: 'asc' }] }),
    prisma.pipeline.findMany({ where: { organizationId: orgId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }], select: { id: true, name: true } }),
    prisma.organizationMember.findMany({ where: { organizationId: orgId, status: 'ACTIVE' }, include: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, email: true } } } }),
    prisma.email.count({ where: { organizationId: orgId, status: 'SENT', sentAt: { gte: from, lte: to } } }),
    prisma.email.count({ where: { organizationId: orgId, status: 'FAILED', createdAt: { gte: from, lte: to } } }),
    prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 6, include: { owner: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.deal.findMany({ where: { organizationId: orgId, deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 6, include: { owner: { select: { id: true, firstName: true, lastName: true } }, stage: { select: { name: true, color: true } } } }),
    prisma.activity.findMany({ where: { organizationId: orgId, status: { in: ['PENDING', 'IN_PROGRESS'] } }, orderBy: [{ dueAt: 'asc' }], take: 6, include: { lead: { select: { id: true, firstName: true, lastName: true } }, deal: { select: { id: true, name: true } }, assignedTo: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.task.findMany({ where: { organizationId: orgId, deletedAt: null, status: { notIn: ['COMPLETED', 'CANCELLED'] }, dueDate: { lt: new Date() } }, orderBy: { dueDate: 'asc' }, take: 6, include: { assignedTo: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.calendarEvent.findMany({ where: { organizationId: orgId, startAt: { gte: new Date() } }, orderBy: { startAt: 'asc' }, take: 6, include: { owner: { select: { id: true, firstName: true, lastName: true } } } }),
    prisma.notification.findMany({ where: { organizationId: orgId, userId: ctx.user.id }, orderBy: { createdAt: 'desc' }, take: 6 }),
    prisma.salesTarget.findMany({ where: { organizationId: orgId }, orderBy: { period: 'asc' } }),
  ]);

  // ---- Core computed values -------------------------------------------------
  const revenue = round2(wonDealsPeriod.reduce((s, d) => s + d.value, 0));
  const prevRevenue = round2(wonDealsPrev.reduce((s, d) => s + d.value, 0));
  const wonCount = wonDealsPeriod.length;
  const lostCount = lostDealsPeriod.length;
  const prevWonCount = wonDealsPrev.length;
  const pipelineValue = round2(openDeals.reduce((s, d) => s + d.value, 0));
  const weightedPipeline = round2(openDeals.reduce((s, d) => s + (d.value * d.probability) / 100, 0));
  const avgDealSize = wonCount > 0 ? round2(revenue / wonCount) : 0;
  const prevAvgDealSize = prevWonCount > 0 ? round2(prevRevenue / prevWonCount) : 0;
  const winRate = wonCount + lostCount > 0 ? round2((wonCount / (wonCount + lostCount)) * 100) : 0;
  const prevWinRate = prevWonCount + lostDealsPrev.length > 0 ? round2((prevWonCount / (prevWonCount + lostDealsPrev.length)) * 100) : 0;
  const salesCycleDays = wonCount > 0 ? round2(wonDealsPeriod.reduce((s, d) => s + Math.max(0, (d.wonAt!.getTime() - d.createdAt.getTime()) / 86_400_000), 0) / wonCount) : 0;
  const newLeads = leadsPeriod.length;
  const convertedLeads = leadsPeriod.filter((l) => l.status === 'Converted' || l.convertedAt).length;
  const leadConversionRate = newLeads > 0 ? round2((convertedLeads / newLeads) * 100) : 0;
  const qualifiedLeads = leadsPeriod.filter((l) => ['Qualified', 'Converted'].includes(l.status)).length;
  const prevQualifiedLeads = leadsAll.filter((l) => ['Qualified', 'Converted'].includes(l.status) && l.createdAt >= prevFrom && l.createdAt <= prevTo).length;
  const totalCustomers = contactsPeriod;
  const activitiesCompleted = tasksCompletedPeriod;

  const kpis = [
    { id: 'total_revenue', label: 'Total Revenue', value: revenue, format: 'currency', change: pctChange(revenue, prevRevenue), hint: 'Closed-won deal value in period' },
    { id: 'new_leads', label: 'New Leads', value: newLeads, format: 'number', change: pctChange(newLeads, leadsPrev), hint: 'Leads created in period' },
    { id: 'qualified_leads', label: 'Qualified Leads', value: qualifiedLeads, format: 'number', change: pctChange(qualifiedLeads, prevQualifiedLeads), hint: 'Leads that reached Qualified or Converted' },
    { id: 'lead_conversion', label: 'Lead Conversion Rate', value: leadConversionRate, format: 'percent', change: null, hint: 'Converted ÷ leads created in period' },
    { id: 'deals_won', label: 'Deals Won', value: wonCount, format: 'number', change: pctChange(wonCount, prevWonCount), hint: 'Deals marked won in period' },
    { id: 'deals_lost', label: 'Deals Lost', value: lostCount, format: 'number', change: pctChange(lostCount, lostDealsPrev.length), hint: 'Deals marked lost in period', invert: true },
    { id: 'win_rate', label: 'Win Rate', value: winRate, format: 'percent', change: round2(winRate - prevWinRate), hint: 'Won ÷ (won + lost) in period', changeType: 'pp' },
    { id: 'open_deals', label: 'Open Deals', value: openDeals.length, format: 'number', change: null, hint: 'Deals still in play' },
    { id: 'pipeline_value', label: 'Pipeline Value', value: pipelineValue, format: 'currency', change: null, hint: 'Gross value of open deals' },
    { id: 'weighted_pipeline', label: 'Weighted Pipeline', value: weightedPipeline, format: 'currency', change: null, hint: 'Open value × stage probability' },
    { id: 'avg_deal_size', label: 'Average Deal Size', value: avgDealSize, format: 'currency', change: pctChange(avgDealSize, prevAvgDealSize), hint: 'Revenue ÷ deals won in period' },
    { id: 'sales_cycle', label: 'Avg. Sales Cycle', value: salesCycleDays, format: 'days', change: null, hint: 'Days from creation to won', invert: true },
    { id: 'activities_completed', label: 'Activities Completed', value: activitiesCompleted, format: 'number', change: pctChange(activitiesCompleted, tasksCompletedPeriod), hint: 'Tasks completed in period' },
    { id: 'customers', label: 'New Customers', value: totalCustomers, format: 'number', change: pctChange(totalCustomers, contactsPrev), hint: 'Contacts added in period' },
  ];

  // ---- Monthly series ---------------------------------------------------------
  const months = monthKeys(from, to);
  const monthIndex = new Map(months.map((m, i) => [m, i]));
  const blank = () => months.map(() => 0);

  const revenueByMonth = blank();
  const wonByMonth = blank();
  const lostByMonth = blank();
  const leadsByMonth = blank();
  const convertedByMonth = blank();
  const createdDealsByMonth = blank();
  const createdDealsValueByMonth = blank();
  const activitiesByMonth = blank();

  for (const d of wonDealsPeriod) {
    const k = format(d.wonAt!, 'yyyy-MM');
    const i = monthIndex.get(k);
    if (i !== undefined) {
      revenueByMonth[i] += d.value;
      wonByMonth[i] += 1;
    }
  }
  for (const d of lostDealsPeriod) {
    const i = monthIndex.get(format(d.lostAt!, 'yyyy-MM'));
    if (i !== undefined) lostByMonth[i] += 1;
  }
  for (const d of createdDealsPeriod) {
    const i = monthIndex.get(format(d.createdAt, 'yyyy-MM'));
    if (i !== undefined) {
      createdDealsByMonth[i] += 1;
      createdDealsValueByMonth[i] += d.value;
    }
  }
  for (const l of leadsPeriod) {
    const i = monthIndex.get(format(l.createdAt, 'yyyy-MM'));
    if (i !== undefined) {
      leadsByMonth[i] += 1;
      if (l.status === 'Converted' || l.convertedAt) convertedByMonth[i] += 1;
    }
  }
  // Activities per month (query grouped for accuracy across the range)
  const actGroups = await prisma.activity.groupBy({
    by: ['createdAt'],
    where: { organizationId: orgId, createdAt: { gte: from, lte: to } },
    _count: { _all: true },
  }).catch(() => [] as Array<{ createdAt: Date; _count: { _all: number } }>);
  for (const g of actGroups) {
    const i = monthIndex.get(format(g.createdAt, 'yyyy-MM'));
    if (i !== undefined) activitiesByMonth[i] += g._count._all;
  }

  const labels = months.map(monthLabel);

  // Revenue overview (area) — won revenue + created pipeline value per month
  const revenueOverview = {
    id: 'revenue_overview',
    title: 'Revenue Overview',
    kind: 'area' as const,
    data: months.map((_, i) => ({ name: labels[i], revenue: round2(revenueByMonth[i]), pipeline: round2(createdDealsValueByMonth[i]) })),
    series: [
      { key: 'revenue', label: 'Won revenue' },
      { key: 'pipeline', label: 'New pipeline' },
    ],
  };

  // Sales performance — deals created vs won vs lost per month
  const salesPerformance = {
    id: 'sales_performance',
    title: 'Sales Performance',
    kind: 'bar' as const,
    data: months.map((_, i) => ({ name: labels[i], created: createdDealsByMonth[i], won: wonByMonth[i], lost: lostByMonth[i] })),
    series: [
      { key: 'created', label: 'Deals created' },
      { key: 'won', label: 'Deals won' },
      { key: 'lost', label: 'Deals lost' },
    ],
  };

  // Lead conversion funnel — based on leads created in the period
  const funnelStages = [
    { key: 'captured', label: 'Leads Captured', test: () => true },
    { key: 'contacted', label: 'Contacted', test: (l: (typeof leadsPeriod)[number]) => l.status !== 'New' },
    { key: 'qualified', label: 'Qualified', test: (l: (typeof leadsPeriod)[number]) => ['Qualified', 'Converted'].includes(l.status) },
    { key: 'converted', label: 'Converted', test: (l: (typeof leadsPeriod)[number]) => l.status === 'Converted' || Boolean(l.convertedAt) },
  ];
  const leadFunnel = {
    id: 'lead_conversion_funnel',
    title: 'Lead Conversion Funnel',
    kind: 'funnel' as const,
    data: funnelStages.map((s, i) => {
      const count = leadsPeriod.filter(s.test).length;
      const prev = i === 0 ? count : leadsPeriod.filter(funnelStages[i - 1].test).length;
      return { name: s.label, value: count, conversion: i === 0 ? 100 : prev > 0 ? round2((count / prev) * 100) : 0 };
    }),
  };

  // Deals by stage (open deals grouped by stage across pipelines)
  const allDealsForStages = [...openDeals, ...wonDealsPeriod, ...lostDealsPeriod];
  const dealsByStage = {
    id: 'deals_by_stage',
    title: 'Deals by Stage',
    kind: 'bar' as const,
    data: stages
      .filter((s) => !s.isLost)
      .map((s) => {
        const list = (s.isWon ? allDealsForStages.filter((d) => d.stageId === s.id) : openDeals.filter((d) => d.stageId === s.id));
        return { name: pipelines.length > 1 ? `${s.name} · ${s.pipeline.name}` : s.name, count: list.length, value: round2(list.reduce((sum, d) => sum + d.value, 0)), color: s.color };
      })
      .filter((d) => d.count > 0 || true),
    series: [{ key: 'value', label: 'Deal value' }],
  };

  // Pipeline distribution (open deals value by stage) — donut
  const pipelineDistribution = {
    id: 'pipeline_distribution',
    title: 'Pipeline Distribution',
    kind: 'donut' as const,
    data: stages
      .filter((s) => !s.isWon && !s.isLost)
      .map((s) => ({ name: pipelines.length > 1 ? `${s.name} · ${s.pipeline.name}` : s.name, value: round2(openDeals.filter((d) => d.stageId === s.id).reduce((sum, d) => sum + d.value, 0)), color: s.color }))
      .filter((d) => d.value > 0),
  };

  // Monthly won vs lost
  const wonVsLost = {
    id: 'won_vs_lost',
    title: 'Monthly Won vs Lost',
    kind: 'bar' as const,
    data: months.map((_, i) => ({ name: labels[i], won: wonByMonth[i], lost: lostByMonth[i] })),
    series: [
      { key: 'won', label: 'Won' },
      { key: 'lost', label: 'Lost' },
    ],
  };

  // Lead source performance — leads created in range grouped by source
  const sourceNames = Array.from(new Set(leadsPeriod.map((l) => l.source || 'Unknown')));
  const leadSourcePerformance = {
    id: 'lead_source_performance',
    title: 'Lead Source Performance',
    kind: 'bar' as const,
    data: sourceNames
      .map((src) => {
        const list = leadsPeriod.filter((l) => (l.source || 'Unknown') === src);
        const converted = list.filter((l) => l.status === 'Converted' || l.convertedAt).length;
        return { name: src, leads: list.length, converted, conversionRate: list.length > 0 ? round2((converted / list.length) * 100) : 0 };
      })
      .sort((a, b) => b.leads - a.leads)
      .slice(0, 10),
    series: [
      { key: 'leads', label: 'Leads' },
      { key: 'converted', label: 'Converted' },
    ],
  };

  // Sales rep performance — won value & count per owner in period (plus open pipeline)
  const ownerName = (id: string | null) => {
    const m = owners.find((o) => o.userId === id);
    return m ? `${m.user.firstName} ${m.user.lastName}` : 'Unassigned';
  };
  const repIds = Array.from(new Set([...wonDealsPeriod.map((d) => d.ownerId), ...openDeals.map((d) => d.ownerId), ...lostDealsPeriod.map((d) => d.ownerId)]));
  const repPerformance = {
    id: 'rep_performance',
    title: 'Sales Representative Performance',
    kind: 'bar' as const,
    data: repIds
      .map((id) => {
        const won = wonDealsPeriod.filter((d) => d.ownerId === id);
        const open = openDeals.filter((d) => d.ownerId === id);
        const lost = lostDealsPeriod.filter((d) => d.ownerId === id);
        return {
          name: id ? ownerName(id) : 'Unassigned',
          revenue: round2(won.reduce((s, d) => s + d.value, 0)),
          won: won.length,
          pipeline: round2(open.reduce((s, d) => s + d.value, 0)),
          winRate: won.length + lost.length > 0 ? round2((won.length / (won.length + lost.length)) * 100) : 0,
        };
      })
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10),
    series: [
      { key: 'revenue', label: 'Revenue won' },
      { key: 'pipeline', label: 'Open pipeline' },
    ],
  };

  // Revenue forecast — next 6 months weighted open-deal revenue by expected close month
  const forecastMonths: string[] = [];
  for (let i = 0; i < 6; i++) forecastMonths.push(format(addMonths(startOfMonth(new Date()), i), 'yyyy-MM'));
  const historicalAvg = months.length > 0 ? round2(revenueByMonth.reduce((a, b) => a + b, 0) / Math.max(1, months.filter((_, i) => revenueByMonth[i] > 0).length || 1)) : 0;
  const forecast = forecastMonths.map((k) => {
    const monthDeals = openDeals.filter((d) => d.expectedCloseDate && format(d.expectedCloseDate, 'yyyy-MM') === k);
    const weighted = round2(monthDeals.reduce((s, d) => s + (d.value * d.probability) / 100, 0));
    const gross = round2(monthDeals.reduce((s, d) => s + d.value, 0));
    return { name: monthLabel(k), weighted, gross, count: monthDeals.length };
  });
  const revenueForecast = {
    id: 'revenue_forecast',
    title: 'Revenue Forecast',
    kind: 'area' as const,
    data: forecast,
    series: [
      { key: 'weighted', label: 'Weighted forecast' },
      { key: 'gross', label: 'Gross open value' },
    ],
    note: `Forecast uses open deals bucketed by expected close date and weighted by stage probability. Historical monthly average: ${historicalAvg}.`,
  };

  // Recent activities list chart
  const recentActivityRows = await prisma.activity.findMany({
    where: { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
    take: 8,
    include: { assignedTo: { select: { firstName: true, lastName: true } }, lead: { select: { id: true, firstName: true, lastName: true } }, deal: { select: { id: true, name: true } } },
  });
  const recentActivities = {
    id: 'recent_activities',
    title: 'Recent Activities',
    kind: 'list' as const,
    data: recentActivityRows.map((a) => ({
      id: a.id,
      title: a.title,
      type: a.type,
      status: a.status,
      at: (a.dueAt ?? a.startAt ?? a.createdAt).toISOString(),
      owner: a.assignedTo ? `${a.assignedTo.firstName} ${a.assignedTo.lastName}` : null,
      related: a.deal ? { label: a.deal.name, href: `/deals/${a.deal.id}` } : a.lead ? { label: `${a.lead.firstName} ${a.lead.lastName}`, href: `/leads/${a.lead.id}` } : null,
    })),
  };

  const charts = [revenueOverview, salesPerformance, leadFunnel, dealsByStage, pipelineDistribution, wonVsLost, leadSourcePerformance, repPerformance, revenueForecast, recentActivities];

  // ---- Target progress (current month) ---------------------------------------
  const currentPeriod = format(new Date(), 'yyyy-MM');
  const myTarget = targets.find((t) => t.period === currentPeriod && t.userId === ctx.user.id);
  const orgTargetTotal = targets.filter((t) => t.period === currentPeriod).reduce((s, t) => s + t.amount, 0);
  const monthStart = startOfMonth(new Date());
  const myWonThisMonth = dealsWonAll.filter((d) => d.ownerId === ctx.user.id && d.wonAt && d.wonAt >= monthStart).reduce((s, d) => s + d.value, 0);
  const allWonThisMonth = dealsWonAll.filter((d) => d.wonAt && d.wonAt >= monthStart).reduce((s, d) => s + d.value, 0);

  // ---- Widgets ---------------------------------------------------------------
  const prefs = await prisma.userPreference.findUnique({ where: { userId: ctx.user.id }, select: { dashboardWidgets: true } });
  const savedWidgets = parseJson<string[]>(prefs?.dashboardWidgets, []);
  const widgetIds = savedWidgets.length > 0 ? savedWidgets.filter((id) => DASHBOARD_WIDGETS.some((w) => w.id === id)) : DASHBOARD_WIDGETS.map((w) => w.id);
  const topReps = repPerformance.data.slice(0, 5);

  const widgets: Record<string, unknown> = {
    recent_leads: recentLeads,
    recent_deals: recentDeals,
    upcoming_activities: upcomingActivities,
    overdue_tasks: overdueTasks,
    upcoming_meetings: upcomingMeetings,
    notifications,
    top_reps: topReps,
    recent_interactions: recentActivityRows.slice(0, 6),
  };

  return {
    range: { from: from.toISOString(), to: to.toISOString(), preset: range.preset, label: `${format(from, 'MMM d, yyyy')} – ${format(to, 'MMM d, yyyy')}` },
    currency: (await prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } }))?.currency || 'USD',
    kpis,
    charts,
    target: { period: currentPeriod, mine: myTarget?.amount ?? null, myAchieved: round2(myWonThisMonth), orgTarget: orgTargetTotal > 0 ? round2(orgTargetTotal) : null, orgAchieved: round2(allWonThisMonth) },
    widgets: { enabled: widgetIds, data: Object.fromEntries(widgetIds.map((id) => [id, widgets[id] ?? null])) },
    meta: {
      emailsSent: emailSentPeriod,
      emailsFailed: emailFailedPeriod,
      tasksOpen,
      tasksOverdue,
      wonAllTime: dealsWonAll.length,
      lostAllTime: dealsLostAll.length,
      leadsAllTime: leadsAll.length,
      upcomingEventsCount: eventsUpcoming.length,
      companyCount: orgTargetTotal,
    },
  };
}
