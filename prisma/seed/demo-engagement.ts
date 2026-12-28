import { prisma } from '../../src/lib/prisma';
import { calculateQuoteTotals } from '../../src/lib/quotes';
import { DAY, addDays, at, chance, daysAgo, daysFromNow, logLine, now, pick, rndInt } from './helpers';
import type { DemoData } from './demo-org';
import { seedDemoExtras } from './demo-extras';

const COMPLETED_OUTCOMES = [
  'Positive — agreed to follow up next week.',
  'Shared pricing, awaiting feedback from the buying team.',
  'Strong fit — moving to a technical deep-dive.',
  'Asked for a proposal with a phased rollout.',
  'Not ready yet — revisit next quarter.',
  'Confirmed budget and decision timeline.',
  'Introduced the implementation team.',
];

const TASK_TITLES: Array<(c: string) => string> = [
  (c) => `Send revised proposal to ${c}`,
  (c) => `Follow up on contract redlines — ${c}`,
  (c) => `Schedule technical discovery with ${c}`,
  (c) => `Prepare ROI summary for ${c}`,
  (c) => `Confirm budget approval with ${c}`,
  (c) => `Share onboarding timeline with ${c}`,
  (c) => `Chase signature on order form — ${c}`,
  (c) => `Check in after demo — ${c}`,
  (c) => `Introduce implementation manager to ${c}`,
  (c) => `Quarterly account review prep — ${c}`,
  (c) => `Update renewal forecast for ${c}`,
  (c) => `Collect security questionnaire answers from ${c}`,
];

const EVENT_PLANS: Array<{ offset: number; hour: number; dur: number; type: string; title: string }> = [
  { offset: 1, hour: 10, dur: 45, type: 'MEETING', title: 'Product demo — {company}' },
  { offset: 2, hour: 14, dur: 30, type: 'CALL', title: 'Pricing follow-up — {company}' },
  { offset: 3, hour: 11, dur: 60, type: 'MEETING', title: 'Quarterly business review — {company}' },
  { offset: 5, hour: 9, dur: 30, type: 'FOLLOW_UP', title: 'Check-in on proposal — {company}' },
  { offset: 8, hour: 15, dur: 45, type: 'MEETING', title: 'Proposal walkthrough — {company}' },
  { offset: 12, hour: 13, dur: 30, type: 'CALL', title: 'Contract questions — {company}' },
  { offset: -2, hour: 13, dur: 45, type: 'MEETING', title: 'Discovery call — {company}' },
  { offset: -4, hour: 10, dur: 30, type: 'CALL', title: 'Pricing discussion — {company}' },
  { offset: -7, hour: 16, dur: 60, type: 'MEETING', title: 'Technical deep-dive — {company}' },
  { offset: -10, hour: 11, dur: 30, type: 'FOLLOW_UP', title: 'Check-in call — {company}' },
];

const NOTE_BODIES = [
  'Intro call went well — they are replacing a legacy CRM that the sales team has outgrown. Decision expected before the end of the quarter.',
  'Champion confirmed the budget is approved; procurement needs a security questionnaire and our SOC 2 summary.',
  'They want a phased rollout: 25 seats in the first wave, expanding to 80 once the sales team is onboarded.',
  'Competitor is in the deal but lacks workflow automation and custom reporting. Price is the main objection so far.',
  'Technical team loved the API and webhook support. Asked for a sandbox to test data import before signing.',
  'Renewal risk: usage dropped last month after a reorganisation. Booked a training session for the new team lead.',
  'Referred two other teams inside the account. Potential to expand into the European region next fiscal year.',
  'Legal asked for a mutual NDA and a data processing addendum before the final review.',
  'Met at the industry conference — very engaged, wants to see the automation builder in action.',
  'Executive sponsor is on board. Remaining step is aligning IT on the single sign-on rollout timeline.',
  'Asked for a comparison against their current spreadsheet process; sent the ROI calculator.',
  'Follow-up scheduled after their board meeting. Keep the momentum going with a customer reference call.',
];

const TASK_COMMENTS = [
  'Called the customer — waiting to hear back on budget sign-off.',
  'Shared the latest draft by email and copied the account owner.',
  'On track — next step is booked for Thursday morning.',
  'Blocked on legal review; following up again tomorrow.',
  'Customer confirmed receipt and will revert by end of week.',
];

export async function seedDemoEngagement(data: DemoData): Promise<void> {
  const { orgId, users, leads, contacts, deals, companies, products, openDeals, counter } = data;

  logLine('Activities, tasks, calendar, notes and quotes');
  const contactById = new Map(contacts.map((c) => [c.id, c]));
  const companyNameById = new Map(companies.map((c) => [c.id, c.name]));

  // --- Lead engagement activities (feed lead scoring) ----------------------
  for (const [idx, lead] of leads.entries()) {
    if (idx >= 36) continue;
    const touches = idx < 24 ? (idx % 3 === 0 ? 3 : 2) : 1;
    for (let t = 0; t < touches; t++) {
      const type = t === 0 ? 'CALL' : t === 1 ? 'EMAIL' : 'MEETING';
      const person = `${lead.firstName} ${lead.lastName}`;
      const raw = new Date(lead.createdAt.getTime() + (t + 1) * rndInt(2, 5) * DAY + rndInt(1, 8) * 3_600_000);
      const ts = raw.getTime() > now.getTime() - 3_600_000 ? new Date(now.getTime() - (t + 1) * 3_600_000) : raw;
      await prisma.activity.create({
        data: {
          organizationId: orgId,
          type,
          title:
            type === 'CALL'
              ? `Discovery call with ${person}`
              : type === 'EMAIL'
                ? `Intro email to ${person}`
                : `Product demo — ${lead.companyName}`,
          description:
            type === 'EMAIL'
              ? `Sent overview deck and pricing guide to ${lead.email ?? person}.`
              : `Discussed ${lead.companyName}'s evaluation timeline, current tools and decision process.`,
          leadId: lead.id,
          assignedToId: lead.ownerId,
          createdById: lead.ownerId,
          status: 'COMPLETED',
          priority: 'MEDIUM',
          startAt: ts,
          dueAt: ts,
          completedAt: new Date(ts.getTime() + rndInt(10, 40) * 60_000),
          outcome: pick(COMPLETED_OUTCOMES),
          durationMinutes: type === 'MEETING' ? rndInt(30, 45) : type === 'CALL' ? rndInt(6, 20) : null,
          direction: type === 'EMAIL' ? 'OUTBOUND' : pick(['OUTBOUND', 'INBOUND']),
          callResult: type === 'CALL' ? pick(['Connected', 'Connected', 'Connected', 'No Answer', 'Voicemail']) : null,
          createdAt: ts,
        },
      });
    }
  }

  // --- Deal activities -----------------------------------------------------
  for (let i = 0; i < 16; i++) {
    const deal = deals[(i * 5 + 2) % deals.length];
    const type = ['CALL', 'MEETING', 'EMAIL', 'MEETING'][i % 4];
    const company = deal.companyId ? (companyNameById.get(deal.companyId) ?? 'the account') : 'the account';
    const ts = daysAgo(rndInt(1, 60));
    await prisma.activity.create({
      data: {
        organizationId: orgId,
        type,
        title:
          type === 'CALL'
            ? `Check-in call — ${company}`
            : type === 'EMAIL'
              ? `Follow-up email — ${company}`
              : `Working session — ${company}`,
        description: pick([
          'Reviewed open items and agreed the next steps with the buying team.',
          'Walked through the rollout plan and implementation milestones.',
          'Answered questions on pricing, security and integrations.',
          'Aligned on the timeline for legal review and signature.',
        ]),
        dealId: deal.id,
        contactId: deal.contactId,
        companyId: deal.companyId,
        assignedToId: deal.ownerId,
        createdById: deal.ownerId,
        status: 'COMPLETED',
        priority: 'MEDIUM',
        startAt: ts,
        dueAt: ts,
        completedAt: new Date(ts.getTime() + rndInt(15, 50) * 60_000),
        outcome: pick(COMPLETED_OUTCOMES),
        durationMinutes: type === 'MEETING' ? rndInt(30, 60) : type === 'CALL' ? rndInt(8, 25) : null,
        direction: 'OUTBOUND',
        callResult: type === 'CALL' ? pick(['Connected', 'Connected', 'Voicemail']) : null,
        createdAt: ts,
      },
    });
  }

  // --- Contact activities --------------------------------------------------
  for (let i = 0; i < 10; i++) {
    const contact = contacts[(i * 3 + 1) % contacts.length];
    const type = ['CALL', 'EMAIL', 'MEETING'][i % 3];
    const ts = daysAgo(rndInt(2, 55));
    await prisma.activity.create({
      data: {
        organizationId: orgId,
        type,
        title:
          type === 'CALL'
            ? `Intro call with ${contact.firstName} ${contact.lastName}`
            : type === 'EMAIL'
              ? `Sent product brochure to ${contact.firstName}`
              : `Relationship meeting — ${companyNameById.get(contact.companyId) ?? 'customer'}`,
        description: `Touchpoint with ${contact.firstName} ${contact.lastName}, ${contact.jobTitle}.`,
        contactId: contact.id,
        companyId: contact.companyId,
        assignedToId: contact.ownerId,
        createdById: contact.ownerId,
        status: 'COMPLETED',
        priority: 'MEDIUM',
        startAt: ts,
        dueAt: ts,
        completedAt: new Date(ts.getTime() + rndInt(10, 30) * 60_000),
        outcome: pick(COMPLETED_OUTCOMES),
        durationMinutes: type === 'CALL' ? rndInt(5, 18) : type === 'MEETING' ? 30 : null,
        direction: 'OUTBOUND',
        callResult: type === 'CALL' ? 'Connected' : null,
        createdAt: ts,
      },
    });
  }

  // --- Upcoming (pending) follow-ups --------------------------------------
  for (let i = 0; i < 6; i++) {
    const deal = openDeals[i % openDeals.length];
    const company = deal.companyId ? (companyNameById.get(deal.companyId) ?? 'the account') : 'the account';
    const type = ['CALL', 'FOLLOW_UP', 'MEETING'][i % 3];
    const due = at(i + 1, 9 + i, 30);
    await prisma.activity.create({
      data: {
        organizationId: orgId,
        type,
        title:
          type === 'CALL'
            ? `Follow-up call — ${company}`
            : type === 'FOLLOW_UP'
              ? `Send follow-up materials to ${company}`
              : `Next steps meeting — ${company}`,
        description: 'Scheduled follow-up to keep the opportunity moving.',
        dealId: deal.id,
        contactId: deal.contactId,
        companyId: deal.companyId,
        assignedToId: deal.ownerId,
        createdById: deal.ownerId,
        status: 'PENDING',
        priority: i % 2 === 0 ? 'HIGH' : 'MEDIUM',
        dueAt: due,
        reminderAt: new Date(due.getTime() - 30 * 60_000),
        createdAt: daysAgo(rndInt(1, 6)),
      },
    });
  }

  // --- Tasks ---------------------------------------------------------------
  const taskStatuses = [
    'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED', 'NOT_STARTED',
    'IN_PROGRESS', 'IN_PROGRESS', 'IN_PROGRESS', 'IN_PROGRESS', 'IN_PROGRESS', 'IN_PROGRESS',
    'WAITING', 'WAITING',
    'COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED',
    'CANCELLED', 'CANCELLED',
  ];
  const taskDueOffsets = [1, 3, 5, 8, -2, 4, 6, 0, 2, -1, 4, 7, 10, 3, 6, -3, -5, -8, -10, -12, -15, -20, 2, 5];
  const taskRows: Array<{ id: string; assignee: string }> = [];

  for (let idx = 0; idx < 24; idx++) {
    const status = taskStatuses[idx];
    const linkedDeal = deals[(idx * 5 + 1) % deals.length];
    const useLead = idx % 4 === 3;
    const lead = leads[(idx * 3 + 17) % leads.length];
    const companyName = useLead
      ? lead.companyName
      : (linkedDeal.companyId ? (companyNameById.get(linkedDeal.companyId) ?? 'the account') : 'the account');
    const title = TASK_TITLES[idx % TASK_TITLES.length](companyName);
    const assignee = useLead ? lead.ownerId : linkedDeal.ownerId;
    const dueDate = status === 'COMPLETED' ? daysAgo(rndInt(3, 14)) : daysFromNow(taskDueOffsets[idx]);
    const createdAt = new Date(Math.min(addDays(dueDate, -rndInt(4, 9)).getTime(), now.getTime() - 2 * 3_600_000));
    const completedAt =
      status === 'COMPLETED' ? new Date(Math.min(dueDate.getTime() + rndInt(0, 1) * DAY, now.getTime() - 3_600_000)) : null;
    const recurrence = idx === 4 ? 'WEEKLY' : idx === 10 ? 'WEEKLY' : idx === 20 ? 'MONTHLY' : 'NONE';
    const priority = pick(['HIGH', 'MEDIUM', 'MEDIUM', 'LOW', 'URGENT']);

    const task = await prisma.task.create({
      data: {
        organizationId: orgId,
        title,
        description: pick([
          'Keep the deal moving — confirm the next step and update the record afterwards.',
          'Coordinate with the team and share findings in the comments.',
          'Customer is waiting on this — prioritise before end of week.',
          'Follow the standard playbook and log the outcome.',
        ]),
        status,
        priority,
        dueDate,
        reminderAt: status === 'COMPLETED' || status === 'CANCELLED' ? null : new Date(dueDate.getTime() - DAY),
        assignedToId: assignee,
        createdById: chance(0.5) ? users.manager.id : assignee,
        recurrence,
        recurrenceUntil: recurrence !== 'NONE' ? daysFromNow(60) : null,
        completedAt,
        createdAt,
        ...(useLead
          ? { leadId: lead.id }
          : { dealId: linkedDeal.id, contactId: linkedDeal.contactId, companyId: linkedDeal.companyId }),
      },
    });
    taskRows.push({ id: task.id, assignee });
  }

  // Task comments
  for (const [idx, t] of taskRows.entries()) {
    if ((idx >= 7 && idx <= 12) || (idx >= 15 && idx <= 18)) {
      await prisma.taskComment.create({
        data: {
          taskId: t.id,
          userId: idx % 2 === 0 ? users.manager.id : t.assignee,
          body: TASK_COMMENTS[idx % TASK_COMMENTS.length],
          createdAt: daysAgo(rndInt(1, 5)),
        },
      });
      if (idx % 3 === 0) {
        await prisma.taskComment.create({
          data: {
            taskId: t.id,
            userId: t.assignee,
            body: 'On it — will update here once done.',
            createdAt: daysAgo(rndInt(0.4, 2)),
          },
        });
      }
    }
  }

  // --- Calendar events -----------------------------------------------------
  for (const [i, plan] of EVENT_PLANS.entries()) {
    const deal = deals[(i * 4 + 6) % deals.length];
    const contact = deal.contactId ? contactById.get(deal.contactId) ?? contacts[i % contacts.length] : contacts[i % contacts.length];
    const company = deal.companyId ? (companyNameById.get(deal.companyId) ?? 'Customer') : 'Customer';
    const startAt = at(plan.offset, plan.hour, i % 2 === 0 ? 0 : 30);
    const endAt = new Date(startAt.getTime() + plan.dur * 60_000);
    const past = plan.offset < 0;
    const event = await prisma.calendarEvent.create({
      data: {
        organizationId: orgId,
        title: plan.title.replace('{company}', company),
        description: past ? 'Completed meeting — recap shared with attendees.' : 'Upcoming meeting to advance the opportunity.',
        type: plan.type,
        startAt,
        endAt,
        allDay: false,
        location: plan.type === 'MEETING' ? 'Zoom' : 'Phone',
        meetingUrl: plan.type === 'MEETING' ? `https://meet.velocitycrm.test/${company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i + 1}` : null,
        recurrence: i === 3 ? 'WEEKLY' : 'NONE',
        recurrenceUntil: i === 3 ? daysFromNow(60) : null,
        notes: past ? 'Recap sent to all attendees. Next steps captured in the deal record.' : 'Agenda: review progress, confirm next steps, agree owners.',
        outcome: past ? 'Completed — next steps agreed and logged.' : null,
        ownerId: deal.ownerId,
        contactId: contact?.id ?? null,
        companyId: deal.companyId,
        dealId: deal.id,
        createdAt: addDays(startAt, -rndInt(2, 7)),
      },
    });
    const attendeeRows: Array<{ eventId: string; userId?: string | null; name?: string | null; email?: string | null; status: string }> = [
      { eventId: event.id, userId: deal.ownerId, status: 'ACCEPTED' },
      { eventId: event.id, userId: users.manager.id, status: past ? 'ACCEPTED' : i % 2 === 0 ? 'ACCEPTED' : 'PENDING' },
    ];
    if (contact) {
      attendeeRows.push({ eventId: event.id, name: `${contact.firstName} ${contact.lastName}`, email: contact.email, status: past ? 'ACCEPTED' : 'PENDING' });
    }
    await prisma.eventAttendee.createMany({ data: attendeeRows });
  }

  // --- Notes ---------------------------------------------------------------
  for (let i = 0; i < 12; i++) {
    const authorId = pick([users.manager.id, users.manager.id, users.rep.id, users.rep2.id, users.owner.id]);
    const body = NOTE_BODIES[i % NOTE_BODIES.length];
    const createdAt = daysAgo(rndInt(1, 45));
    if (i % 3 === 0) {
      const lead = leads[(i * 3 + 10) % leads.length];
      await prisma.note.create({ data: { organizationId: orgId, body, authorId, leadId: lead.id, createdAt } });
    } else if (i % 3 === 1) {
      const contact = contacts[(i * 5 + 2) % contacts.length];
      await prisma.note.create({ data: { organizationId: orgId, body, authorId, contactId: contact.id, companyId: contact.companyId, createdAt } });
    } else {
      const deal = deals[(i * 4 + 3) % deals.length];
      await prisma.note.create({
        data: { organizationId: orgId, body, authorId, dealId: deal.id, companyId: deal.companyId, contactId: deal.contactId, createdAt },
      });
    }
  }

  // --- Quotes --------------------------------------------------------------
  const productBySku = new Map(products.map((p) => [p.sku, p]));
  const quotePlans: Array<{
    status: string;
    dealIdx: number;
    title: string;
    taxRate: number;
    issueDaysAgo: number;
    validInDays: number;
    items: Array<{ sku: string; qty: number; discount: number }>;
  }> = [
    {
      status: 'ACCEPTED', dealIdx: 15, title: 'Enterprise CRM rollout', taxRate: 0, issueDaysAgo: 28, validInDays: 12,
      items: [{ sku: 'VEL-CRM-ENT', qty: 18, discount: 10 }, { sku: 'VEL-IMP-01', qty: 1, discount: 0 }],
    },
    {
      status: 'ACCEPTED', dealIdx: 13, title: 'Enterprise licence & success package', taxRate: 0, issueDaysAgo: 66, validInDays: -36,
      items: [{ sku: 'VEL-CRM-ENT', qty: 30, discount: 12 }, { sku: 'VEL-SUP-01', qty: 1, discount: 0 }, { sku: 'VEL-TRN-01', qty: 2, discount: 5 }],
    },
    {
      status: 'SENT', dealIdx: 29, title: 'CRM Professional team rollout', taxRate: 8.25, issueDaysAgo: 9, validInDays: 21,
      items: [{ sku: 'VEL-CRM-PRO', qty: 15, discount: 5 }, { sku: 'VEL-IMP-01', qty: 1, discount: 0 }],
    },
    {
      status: 'SENT', dealIdx: 30, title: 'Analytics & automation bundle', taxRate: 0, issueDaysAgo: 6, validInDays: 24,
      items: [{ sku: 'VEL-CRM-PRO', qty: 10, discount: 0 }, { sku: 'VEL-ANL-01', qty: 1, discount: 0 }, { sku: 'VEL-AUT-01', qty: 1, discount: 10 }],
    },
    {
      status: 'SENT', dealIdx: 31, title: 'Premium support renewal', taxRate: 0, issueDaysAgo: 3, validInDays: 27,
      items: [{ sku: 'VEL-CRM-ENT', qty: 12, discount: 0 }, { sku: 'VEL-SUP-01', qty: 1, discount: 0 }],
    },
    {
      status: 'DRAFT', dealIdx: 32, title: 'Discovery phase proposal', taxRate: 0, issueDaysAgo: 1, validInDays: 30,
      items: [{ sku: 'VEL-CRM-ENT', qty: 35, discount: 8 }, { sku: 'VEL-IMP-01', qty: 1, discount: 0 }, { sku: 'VEL-TRN-01', qty: 3, discount: 0 }],
    },
    {
      status: 'DRAFT', dealIdx: 33, title: 'Multi-region rollout estimate', taxRate: 0, issueDaysAgo: 0, validInDays: 30,
      items: [{ sku: 'VEL-CRM-ENT', qty: 50, discount: 15 }, { sku: 'VEL-ANL-01', qty: 2, discount: 0 }, { sku: 'VEL-AUT-01', qty: 2, discount: 0 }],
    },
    {
      status: 'REJECTED', dealIdx: 22, title: 'SMB growth package', taxRate: 0, issueDaysAgo: 46, validInDays: -16,
      items: [{ sku: 'VEL-CRM-PRO', qty: 8, discount: 0 }, { sku: 'VEL-EML-01', qty: 1, discount: 0 }],
    },
    {
      status: 'EXPIRED', dealIdx: 24, title: 'Starter CRM pilot', taxRate: 0, issueDaysAgo: 44, validInDays: -14,
      items: [{ sku: 'VEL-CRM-PRO', qty: 6, discount: 0 }, { sku: 'VEL-EML-01', qty: 1, discount: 0 }],
    },
    {
      status: 'SENT', dealIdx: 34, title: 'Sales enablement & onboarding', taxRate: 0, issueDaysAgo: 12, validInDays: 18,
      items: [{ sku: 'VEL-CRM-PRO', qty: 20, discount: 5 }, { sku: 'VEL-TRN-01', qty: 2, discount: 0 }, { sku: 'VEL-IMP-01', qty: 1, discount: 0 }],
    },
  ];

  for (const [qi, plan] of quotePlans.entries()) {
    const deal = deals[plan.dealIdx];
    const company = deal.companyId ? (companyNameById.get(deal.companyId) ?? 'Customer') : 'Customer';
    const lineInputs = plan.items.map((it) => {
      const p = productBySku.get(it.sku);
      if (!p) throw new Error(`Seed product not found: ${it.sku}`);
      return { product: p, quantity: it.qty, unitPrice: p.unitPrice, discountPercent: it.discount, taxRate: plan.taxRate };
    });
    const totals = calculateQuoteTotals(lineInputs);
    const issueDate = daysAgo(plan.issueDaysAgo);
    await prisma.quote.create({
      data: {
        organizationId: orgId,
        quoteNumber: counter.next('quote'),
        title: `${plan.title} — ${company}`,
        dealId: deal.id,
        contactId: deal.contactId,
        companyId: deal.companyId,
        ownerId: deal.ownerId,
        status: plan.status,
        currency: 'USD',
        issueDate,
        validUntil: daysFromNow(plan.validInDays),
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
        terms: 'Payment due within 30 days of invoice. Prices valid for the period stated above. Implementation is billed 50% at kick-off and 50% at go-live.',
        notes: qi === 8 ? 'Customer asked to revisit next quarter after their fiscal year end.' : null,
        createdAt: issueDate,
        items: {
          create: lineInputs.map((line, li) => ({
            productId: line.product.id,
            name: line.product.name,
            description: line.product.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            taxRate: line.taxRate,
            lineTotal: totals.lines[li].lineTotal,
            position: li,
          })),
        },
      },
    });
  }

  await seedDemoExtras(data);
}
