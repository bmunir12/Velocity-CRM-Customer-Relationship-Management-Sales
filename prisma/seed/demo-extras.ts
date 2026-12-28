import type { Prisma } from '@prisma/client';
import { prisma } from '../../src/lib/prisma';
import { recomputeAllLeadScores } from '../../src/lib/scoring';
import { runAutomationsForEvent } from '../../src/lib/automation';
import { daysAgo, logLine, periodFor, pick, ymd, now } from './helpers';
import type { DemoData } from './demo-org';

const CUSTOM_FIELD_DEFS: Array<{
  module: string;
  name: string;
  label: string;
  fieldType: string;
  options: string[];
  isRequired?: boolean;
  position: number;
}> = [
  { module: 'LEAD', name: 'budget_tier', label: 'Budget tier', fieldType: 'DROPDOWN', options: ['Under $10k', '$10k - $50k', 'Over $50k'], position: 0 },
  { module: 'LEAD', name: 'buying_intent', label: 'Buying intent', fieldType: 'DROPDOWN', options: ['Immediate', '1-3 months', '3-6 months', 'Exploring'], position: 1 },
  { module: 'CONTACT', name: 'preferred_language', label: 'Preferred language', fieldType: 'DROPDOWN', options: ['English', 'Spanish', 'French', 'German'], position: 0 },
  { module: 'COMPANY', name: 'account_tier', label: 'Account tier', fieldType: 'DROPDOWN', options: ['Strategic', 'Enterprise', 'Mid-Market', 'SMB'], position: 0 },
  { module: 'DEAL', name: 'primary_competitor', label: 'Primary competitor', fieldType: 'TEXT', options: [], position: 0 },
  { module: 'DEAL', name: 'decision_timeline', label: 'Decision timeline', fieldType: 'DROPDOWN', options: ['This quarter', 'Next quarter', '6+ months'], position: 1 },
];

const EXTRA_TAGS = [
  { name: 'Hot Lead', color: '#EF4444' },
  { name: 'Mid-Market', color: '#22D3EE' },
  { name: 'Partner', color: '#16A36A' },
  { name: 'Upsell', color: '#F59E0B' },
  { name: 'Event', color: '#8B5CF6' },
  { name: 'Q4 Campaign', color: '#7657F6' },
];

const COMPETITORS = ['Spreadsheets', 'Legacy CRM', 'Zoho', 'HubSpot', 'Pipedrive', 'No competitor identified'];

export async function seedDemoExtras(data: DemoData): Promise<void> {
  const { orgId, users, teams, pipelines, companies, contacts, leads, deals, wonDeals, openDeals } = data;

  // --- User preferences ----------------------------------------------------
  await prisma.userPreference.createMany({
    data: [users.owner, users.admin, users.manager, users.rep, users.rep2, users.viewer].map((u) => ({
      userId: u.id,
      theme: u.id === users.owner.id ? 'DARK' : 'SYSTEM',
      sidebarCollapsed: false,
      accent: 'violet',
      density: 'comfortable',
      dashboardWidgets: '[]',
      notificationPrefs: '{}',
      recentSearches: '[]',
    })),
  });

  // --- Custom fields + values ---------------------------------------------
  const fieldIds = new Map<string, string>();
  for (const def of CUSTOM_FIELD_DEFS) {
    const row = await prisma.customField.create({
      data: {
        organizationId: orgId,
        module: def.module,
        name: def.name,
        label: def.label,
        fieldType: def.fieldType,
        options: JSON.stringify(def.options),
        isRequired: Boolean(def.isRequired),
        position: def.position,
        isVisible: true,
      },
    });
    fieldIds.set(`${def.module}:${def.name}`, row.id);
  }

  const values: Prisma.CustomFieldValueUncheckedCreateInput[] = [];
  const addValue = (module: string, name: string, recordId: string, value: string) => {
    const customFieldId = fieldIds.get(`${module}:${name}`);
    if (customFieldId) values.push({ customFieldId, recordId, value });
  };

  for (const lead of leads) {
    if (lead.estimatedBudget !== null) {
      addValue('LEAD', 'budget_tier', lead.id, lead.estimatedBudget < 10_000 ? 'Under $10k' : lead.estimatedBudget <= 50_000 ? '$10k - $50k' : 'Over $50k');
    }
    addValue('LEAD', 'buying_intent', lead.id, lead.status === 'Qualified' ? 'Immediate' : pick(['Immediate', '1-3 months', '3-6 months', 'Exploring']));
  }
  for (const contact of contacts) {
    addValue('CONTACT', 'preferred_language', contact.id, pick(['English', 'English', 'English', 'Spanish', 'French', 'German']));
  }
  for (const company of companies) {
    const tier = company.annualRevenue >= 100_000_000 ? 'Strategic' : company.annualRevenue >= 20_000_000 ? 'Enterprise' : company.annualRevenue >= 8_000_000 ? 'Mid-Market' : 'SMB';
    addValue('COMPANY', 'account_tier', company.id, tier);
  }
  for (const deal of deals) {
    addValue('DEAL', 'primary_competitor', deal.id, pick(COMPETITORS));
    addValue('DEAL', 'decision_timeline', deal.id, deal.outcome === 'open' ? pick(['This quarter', 'Next quarter', '6+ months']) : 'This quarter');
  }
  await prisma.customFieldValue.createMany({ data: values, skipDuplicates: true });

  // --- Tags + tagged records ----------------------------------------------
  await prisma.tag.createMany({
    data: EXTRA_TAGS.map((t) => ({ organizationId: orgId, name: t.name, color: t.color })),
    skipDuplicates: true,
  });
  const tags = await prisma.tag.findMany({ where: { organizationId: orgId } });
  const tagId = new Map(tags.map((t) => [t.name, t.id]));
  const recordTags: Prisma.RecordTagUncheckedCreateInput[] = [];
  const tag = (name: string, recordType: string, recordId: string) => {
    const tagIdValue = tagId.get(name);
    if (tagIdValue) recordTags.push({ tagId: tagIdValue, recordType, recordId });
  };

  for (const lead of leads) {
    tag(lead.teamId === teams.enterpriseId ? 'Enterprise' : 'SMB', 'lead', lead.id);
    if (lead.status === 'Qualified') tag('Hot Lead', 'lead', lead.id);
    if ((lead.estimatedBudget ?? 0) >= 50_000) tag('Priority', 'lead', lead.id);
    if (lead.source === 'Webinar' || lead.source === 'Trade Show') tag('Event', 'lead', lead.id);
  }
  for (const deal of deals) {
    tag(deal.pipelineId === pipelines.enterprise.id ? 'Enterprise' : 'SMB', 'deal', deal.id);
    if (deal.outcome === 'open' && deal.value >= 50_000) tag('Priority', 'deal', deal.id);
    if (deal.name.includes('renewal')) tag('Renewal', 'deal', deal.id);
    if (deal.name.includes('add-on') || deal.name.includes('automation expansion')) tag('Upsell', 'deal', deal.id);
  }
  for (const [i, company] of companies.entries()) {
    tag(company.annualRevenue >= 50_000_000 ? 'Enterprise' : 'SMB', 'company', company.id);
    if (company.annualRevenue >= 8_000_000 && company.annualRevenue < 50_000_000) tag('Mid-Market', 'company', company.id);
    if (i % 6 === 0) tag('Partner', 'company', company.id);
  }
  for (const [i, contact] of contacts.entries()) {
    if (i % 7 === 0) tag('Partner', 'contact', contact.id);
    if (i % 9 === 4) tag('Event', 'contact', contact.id);
  }
  await prisma.recordTag.createMany({ data: recordTags, skipDuplicates: true });

  // --- Email signatures ----------------------------------------------------
  await prisma.emailSignature.createMany({
    data: [
      {
        organizationId: orgId,
        userId: users.owner.id,
        name: 'Executive signature',
        body: 'Olivia Bennett\nHead of Revenue | Velocity Demo\nolivia@velocitycrm.test · +1 (415) 555-0100',
        isDefault: true,
      },
      {
        organizationId: orgId,
        userId: users.manager.id,
        name: 'Default signature',
        body: 'Priya Sharma\nSales Manager | Velocity Demo\npriya@velocitycrm.test · +1 (415) 555-0101',
        isDefault: true,
      },
      {
        organizationId: orgId,
        userId: users.rep.id,
        name: 'Default signature',
        body: 'Diego Ramirez\nSenior Account Executive | Velocity Demo\ndiego@velocitycrm.test · +1 (415) 555-0102',
        isDefault: true,
      },
      {
        organizationId: orgId,
        userId: users.rep2.id,
        name: 'Default signature',
        body: 'Sofia Rossi\nAccount Executive | Velocity Demo\nsofia@velocitycrm.test · +1 (415) 555-0103',
        isDefault: true,
      },
    ],
  });

  // --- Workflow automations ------------------------------------------------
  const automations = await Promise.all([
    prisma.automation.create({
      data: {
        organizationId: orgId,
        name: 'Fast-track high-value new leads',
        description: 'When a new lead arrives with a budget above $20,000, tag it, create a qualification task and alert the owner.',
        triggerType: 'lead.created',
        conditions: JSON.stringify({ logic: 'AND', rules: [{ field: 'estimatedBudget', operator: 'greater_than', value: '20000' }] }),
        actions: JSON.stringify([
          { type: 'add_tag', tag: 'Priority' },
          {
            type: 'create_task',
            title: 'Qualify {{name}} from {{company}}',
            description: 'High-value inbound lead. Call within 24 hours to confirm budget, timeline and decision makers.',
            dueInDays: 1,
            priority: 'HIGH',
          },
          {
            type: 'send_notification',
            recipient: 'record_owner',
            title: 'High-value lead assigned: {{name}}',
            message: '{{name}} from {{company}} is evaluating a purchase with a budget above $20,000. Reach out within 24 hours.',
          },
        ]),
        isActive: true,
        createdById: users.admin.id,
      },
    }),
    prisma.automation.create({
      data: {
        organizationId: orgId,
        name: 'Qualified lead → proposal prep',
        description: 'When a lead is marked Qualified, tag it as a hot lead, create a proposal task and notify the owner.',
        triggerType: 'lead.status_changed',
        conditions: JSON.stringify({ logic: 'AND', rules: [{ field: 'status', operator: 'equals', value: 'Qualified' }] }),
        actions: JSON.stringify([
          { type: 'add_tag', tag: 'Hot Lead' },
          {
            type: 'create_task',
            title: 'Prepare proposal for {{name}} ({{company}})',
            description: 'Lead is qualified. Confirm requirements, build the quote and send the proposal within 3 business days.',
            dueInDays: 3,
            priority: 'HIGH',
          },
          {
            type: 'send_notification',
            recipient: 'record_owner',
            title: 'Qualified lead ready for a proposal: {{name}}',
            message: '{{name}} from {{company}} was just marked Qualified. A proposal task has been created for you.',
          },
        ]),
        isActive: true,
        createdById: users.manager.id,
      },
    }),
    prisma.automation.create({
      data: {
        organizationId: orgId,
        name: 'Won deal kick-off',
        description: 'When a deal is won, create a kick-off follow-up, congratulate the owner and notify sales leadership.',
        triggerType: 'deal.won',
        conditions: JSON.stringify({ logic: 'AND', rules: [] }),
        actions: JSON.stringify([
          {
            type: 'create_followup',
            title: 'Kick-off call with {{company}}',
            description: 'Congratulations on the win! Schedule a kick-off call with {{company}}, introduce the implementation team and confirm the rollout plan.',
            dueInDays: 2,
          },
          {
            type: 'send_notification',
            recipient: 'record_owner',
            title: 'Deal won: {{dealName}}',
            message: 'Congratulations! You closed {{dealName}} worth {{value}}. Time to celebrate, then kick off the onboarding.',
          },
          {
            type: 'notify_manager',
            title: 'Deal won: {{dealName}}',
            message: '{{ownerName}} just closed {{dealName}} ({{company}}) worth {{value}}.',
          },
        ]),
        isActive: true,
        createdById: users.admin.id,
      },
    }),
    prisma.automation.create({
      data: {
        organizationId: orgId,
        name: 'Re-engage unqualified leads (draft)',
        description: 'Paused example: re-engage leads marked Unqualified after 30 days. Activate when your nurture campaign is ready.',
        triggerType: 'lead.status_changed',
        conditions: JSON.stringify({ logic: 'AND', rules: [{ field: 'status', operator: 'equals', value: 'Unqualified' }] }),
        actions: JSON.stringify([
          {
            type: 'create_task',
            title: 'Re-engage {{name}} in 30 days',
            description: 'Lead was marked Unqualified. Check back once the quarter rolls over to see whether budget or timing has changed.',
            dueInDays: 30,
            priority: 'LOW',
          },
        ]),
        isActive: false,
        createdById: users.manager.id,
      },
    }),
  ]);

  // --- Run automations against real seeded records (produces real executions)
  const highValueLeads = leads.filter((l) => l.status === 'New' && (l.estimatedBudget ?? 0) > 20_000).slice(0, 3);
  for (const l of highValueLeads) {
    await runAutomationsForEvent({ organizationId: orgId, trigger: 'lead.created', entityType: 'lead', recordId: l.id, actorId: users.admin.id });
  }
  for (const l of leads.filter((x) => x.status === 'Qualified').slice(0, 2)) {
    await runAutomationsForEvent({
      organizationId: orgId,
      trigger: 'lead.status_changed',
      entityType: 'lead',
      recordId: l.id,
      actorId: users.manager.id,
      meta: { from: 'Working', to: 'Qualified' },
    });
  }
  for (const d of [wonDeals[14], wonDeals[13]]) {
    await runAutomationsForEvent({ organizationId: orgId, trigger: 'deal.won', entityType: 'deal', recordId: d.id, actorId: d.ownerId });
  }
  logLine(`Automations: ${automations.length} (${automations.filter((a) => a.isActive).length} active), ${highValueLeads.length + 4} live runs executed`);

  // --- Notifications (hand-written highlights on top of automation alerts) --
  const newLead = leads[35] ?? leads[leads.length - 1];
  const hotLead = leads.find((l) => l.status === 'Qualified') ?? leads[12];
  const recentWon = wonDeals[14];
  const openDeal = openDeals[openDeals.length - 1] ?? deals[0];
  const notifications: Prisma.NotificationUncheckedCreateInput[] = [
    {
      organizationId: orgId,
      userId: users.rep.id,
      type: 'lead_assigned',
      title: `New lead assigned: ${newLead.firstName} ${newLead.lastName}`,
      body: `${newLead.companyName} · ${newLead.source ?? 'Website'} · budget ${newLead.estimatedBudget ? `$${Math.round(newLead.estimatedBudget / 1000)}k` : 'to be confirmed'}`,
      link: `/leads/${newLead.id}`,
      createdAt: daysAgo(0.2),
    },
    {
      organizationId: orgId,
      userId: users.rep2.id,
      type: 'lead_assigned',
      title: `Follow up today: ${hotLead.firstName} ${hotLead.lastName}`,
      body: `${hotLead.companyName} was marked Qualified — the proposal is due in 3 days.`,
      link: `/leads/${hotLead.id}`,
      createdAt: daysAgo(0.6),
    },
    {
      organizationId: orgId,
      userId: users.manager.id,
      type: 'deal_won',
      title: `Deal won: ${recentWon.name}`,
      body: `Closed by ${recentWon.ownerId === users.rep.id ? 'Diego Ramirez' : recentWon.ownerId === users.rep2.id ? 'Sofia Rossi' : recentWon.ownerId === users.owner.id ? 'Olivia Bennett' : 'Priya Sharma'}.`,
      link: `/deals/${recentWon.id}`,
      createdAt: daysAgo(3),
    },
    {
      organizationId: orgId,
      userId: users.owner.id,
      type: 'system',
      title: 'Weekly pipeline digest is ready',
      body: 'Review the latest forecast, stalled deals and team activity in Reports.',
      link: '/reports?type=sales',
      createdAt: daysAgo(1.2),
    },
    {
      organizationId: orgId,
      userId: users.owner.id,
      type: 'deal_assigned',
      title: `Deal needs attention: ${openDeal.name}`,
      body: 'No activity logged in the last 14 days and the expected close date is approaching.',
      link: `/deals/${openDeal.id}`,
      createdAt: daysAgo(2.4),
      readAt: daysAgo(1.6),
    },
    {
      organizationId: orgId,
      userId: users.manager.id,
      type: 'system',
      title: 'Monthly targets for this month are live',
      body: 'Track rep and team progress against target on the Sales Team page.',
      link: '/team?tab=targets',
      createdAt: daysAgo(5),
      readAt: daysAgo(4.2),
    },
    {
      organizationId: orgId,
      userId: users.admin.id,
      type: 'system',
      title: 'SMTP email is not configured yet',
      body: 'Outbound email stays disabled until an administrator adds SMTP credentials in Settings → Email.',
      link: '/settings?tab=email',
      createdAt: daysAgo(6),
      readAt: daysAgo(5.5),
    },
    {
      organizationId: orgId,
      userId: users.rep2.id,
      type: 'system',
      title: 'Reminder: update your open deals',
      body: 'Three of your open opportunities have close dates in the next three weeks.',
      link: '/deals',
      createdAt: daysAgo(4),
      readAt: daysAgo(3),
    },
  ];
  await prisma.notification.createMany({ data: notifications });

  // --- Sales targets (this month + previous two) ---------------------------
  const targetPeriods = [periodFor(-2), periodFor(-1), periodFor(0)];
  const targets: Prisma.SalesTargetUncheckedCreateInput[] = [];
  for (const period of targetPeriods) {
    targets.push(
      { organizationId: orgId, userId: users.rep.id, period, amount: 65_000 },
      { organizationId: orgId, userId: users.rep2.id, period, amount: 55_000 },
      { organizationId: orgId, userId: users.manager.id, period, amount: 110_000 },
      { organizationId: orgId, teamId: teams.enterpriseId, period, amount: 150_000 },
      { organizationId: orgId, teamId: teams.smbId, period, amount: 100_000 },
    );
  }
  await prisma.salesTarget.createMany({ data: targets });

  // --- Saved reports -------------------------------------------------------
  const quarterStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  const saved = (userId: string, name: string, reportType: string, from: string, to: string) => ({
    organizationId: orgId,
    userId,
    name,
    reportType,
    filters: JSON.stringify({ from, to, userId: '', teamId: '', pipelineId: '' }),
  });
  await prisma.savedReport.createMany({
    data: [
      saved(users.owner.id, 'Sales — last 12 months', 'sales', ymd(daysAgo(364)), ymd(now)),
      saved(users.owner.id, 'Leads — this quarter', 'leads', ymd(quarterStart), ymd(now)),
      saved(users.manager.id, 'Activities — last 30 days', 'activities', ymd(daysAgo(30)), ymd(now)),
      saved(users.manager.id, 'Customers — full year', 'customers', ymd(new Date(now.getFullYear(), 0, 1)), ymd(now)),
    ],
  });

  // --- Audit trail highlights ----------------------------------------------
  const audit = (
    actor: { id: string; firstName: string; lastName: string; email: string },
    action: string,
    module: string,
    recordLabel: string,
    recordId: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    days: number,
  ): Prisma.AuditLogUncheckedCreateInput => ({
    organizationId: orgId,
    userId: actor.id,
    actorName: `${actor.firstName} ${actor.lastName}`,
    actorEmail: actor.email,
    action,
    module,
    recordId,
    recordLabel,
    before: before ? JSON.stringify(before) : null,
    after: after ? JSON.stringify(after) : null,
    ipAddress: '127.0.0.1',
    createdAt: daysAgo(days),
  });

  await prisma.auditLog.createMany({
    data: [
      audit(users.admin, 'create', 'leads', `${leads[38].firstName} ${leads[38].lastName} (${leads[38].companyName})`, leads[38].id, null, { status: 'New', source: leads[38].source, estimatedBudget: leads[38].estimatedBudget }, 1.1),
      audit(users.manager, 'update', 'leads', `${leads[13].firstName} ${leads[13].lastName} (${leads[13].companyName})`, leads[13].id, { status: 'Working' }, { status: 'Qualified' }, 2.3),
      audit(users.rep, 'stage_change', 'deals', recentWon.name, recentWon.id, { stage: 'Negotiation', probability: 85 }, { stage: 'Won', probability: 100 }, 3),
      audit(users.manager, 'create', 'quotes', 'Enterprise CRM rollout', deals[15].id, null, { status: 'DRAFT' }, 28),
      audit(users.admin, 'update', 'organization', 'Organization settings', orgId, { scoringWarmThreshold: 30, scoringHotThreshold: 60 }, { scoringWarmThreshold: 35, scoringHotThreshold: 65 }, 12),
      audit(users.owner, 'create', 'automations', 'Won deal kick-off', automations[2].id, null, { triggerType: 'deal.won', isActive: true }, 18),
      audit(users.manager, 'create', 'tasks', 'Quarterly account review prep', openDeals[0]?.id ?? orgId, null, { priority: 'HIGH', status: 'NOT_STARTED' }, 4),
      audit(users.admin, 'invite', 'users', `${users.rep2.email} (Sales Representative)`, users.rep2.id, null, { role: 'Sales Representative' }, 26),
      audit(users.admin, 'create', 'pipelines', 'Enterprise Deals', pipelines.enterprise.id, null, { stages: 6, isDefault: false }, 70),
      audit(users.owner, 'update', 'custom_fields', 'Account tier (COMPANY)', companies[0].id, null, { fieldType: 'DROPDOWN' }, 20),
    ],
  });

  // --- Counters (so the next record created through the UI continues the sequence)
  await prisma.counter.createMany({
    data: Object.entries(data.counter.counts).map(([key, value]) => ({ organizationId: orgId, key, value })),
    skipDuplicates: true,
  });

  // --- Lead scores from live rules + engagement ----------------------------
  const rescored = await recomputeAllLeadScores(orgId);
  logLine(`Lead scores recomputed for ${rescored} leads`);
}
