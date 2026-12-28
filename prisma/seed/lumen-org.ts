import { prisma } from '../../src/lib/prisma';
import { setupOrganization } from '../../src/lib/org-setup';
import { calculateQuoteTotals } from '../../src/lib/quotes';
import {
  addDays,
  at,
  createDeal,
  daysAgo,
  daysFromNow,
  logLine,
  logSection,
  makeCounter,
  periodFor,
  rndInt,
  type PipelineInfo,
  type UserRow,
} from './helpers';

/**
 * A second, independent tenant ("Lumen Labs", EUR) used to demonstrate
 * multi-tenant isolation: none of its data is visible to the demo workspace.
 */
export async function seedLumenOrg(owner: UserRow, rep: UserRow): Promise<void> {
  logSection('Second organization — Lumen Labs (tenant isolation sample)');
  const counter = makeCounter();

  const org = await prisma.organization.create({
    data: {
      name: 'Lumen Labs',
      slug: 'lumen-labs',
      email: 'hello@lumenlabs.test',
      phone: '+44 20 7946 0100',
      website: 'https://lumenlabs.test',
      industry: 'Technology',
      addressLine1: '12 Bishopsgate',
      city: 'London',
      country: 'United Kingdom',
      postalCode: 'EC2N 4BQ',
      currency: 'EUR',
      timezone: 'Europe/London',
      dateFormat: 'd MMM yyyy',
      fiscalYearStart: 4,
      scoringWarmThreshold: 30,
      scoringHotThreshold: 60,
    },
  });
  const orgId = org.id;
  const setup = await prisma.$transaction((tx) => setupOrganization(tx, orgId), { timeout: 60_000 });
  const mainPipeline: PipelineInfo = { id: setup.pipelineId, name: 'Sales Pipeline', stages: setup.stages };

  await prisma.organizationMember.createMany({
    data: [
      { organizationId: orgId, userId: owner.id, roleId: setup.roleIds['Organization Owner'], title: 'Managing Director', status: 'ACTIVE' },
      { organizationId: orgId, userId: rep.id, roleId: setup.roleIds['Sales Representative'], title: 'Account Executive', status: 'ACTIVE' },
    ],
  });

  const team = await prisma.team.create({
    data: {
      organizationId: orgId,
      name: 'Core Sales',
      description: 'Lumen Labs founding sales team.',
      managerId: owner.id,
      members: { create: [{ userId: owner.id }, { userId: rep.id }] },
    },
  });

  await prisma.userPreference.createMany({
    data: [
      { userId: owner.id, theme: 'SYSTEM', dashboardWidgets: '[]', notificationPrefs: '{}', recentSearches: '[]' },
      { userId: rep.id, theme: 'SYSTEM', dashboardWidgets: '[]', notificationPrefs: '{}', recentSearches: '[]' },
    ],
    skipDuplicates: true,
  });

  // Products (EUR)
  const productDefs = [
    { sku: 'LUM-CRM-STD', name: 'Lumen CRM Standard — Annual Seat', category: 'Software', type: 'PRODUCT', unitPrice: 990, costPrice: 150, description: 'Core CRM for small sales teams.' },
    { sku: 'LUM-CRM-BUS', name: 'Lumen CRM Business — Annual Seat', category: 'Software', type: 'PRODUCT', unitPrice: 1890, costPrice: 250, description: 'Advanced CRM with automation and reporting.' },
    { sku: 'LUM-ONB', name: 'Guided Onboarding', category: 'Services', type: 'SERVICE', unitPrice: 3200, costPrice: 1200, description: 'Two-week guided onboarding and data migration.' },
  ];
  const products = [];
  for (const p of productDefs) {
    const row = await prisma.product.create({
      data: { organizationId: orgId, ...p, currency: 'EUR', taxRate: 0, status: 'ACTIVE', createdAt: daysAgo(200) },
    });
    products.push({ id: row.id, sku: row.sku, name: row.name, description: row.description, unitPrice: row.unitPrice });
  }

  // Companies + contacts
  const companyDefs = [
    { name: 'Kestrel Optics', industry: 'Technology', city: 'Berlin', country: 'Germany', owner: rep.id },
    { name: 'Aster Bio', industry: 'Healthcare', city: 'Paris', country: 'France', owner: owner.id },
    { name: 'Nordic Freight', industry: 'Logistics', city: 'Amsterdam', country: 'Netherlands', owner: rep.id },
    { name: 'Vela Retail', industry: 'Retail & E-commerce', city: 'Madrid', country: 'Spain', owner: rep.id },
  ];
  const companies = [];
  const contacts = [];
  const contactNames = [
    ['Lena', 'Hoffmann', 'CTO'],
    ['Claire', 'Dubois', 'Head of Operations'],
    ['Daan', 'de Vries', 'COO'],
    ['Lucia', 'Navarro', 'Founder'],
  ];
  for (const [ci, def] of companyDefs.entries()) {
    const createdAt = daysAgo(210 - ci * 18);
    const company = await prisma.company.create({
      data: {
        organizationId: orgId,
        companyNumber: counter.next('company'),
        name: def.name,
        website: `https://${def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.example`,
        industry: def.industry,
        size: ['51-200', '11-50', '201-500', '51-200'][ci],
        annualRevenue: [12_000_000, 6_500_000, 28_000_000, 9_000_000][ci],
        phone: `+49 30 5550${ci + 100}`,
        email: `hello@${def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.example`,
        city: def.city,
        country: def.country,
        ownerId: def.owner,
        createdById: owner.id,
        createdAt,
      },
    });
    companies.push({ id: company.id, name: company.name, ownerId: def.owner, ownerName: def.owner === rep.id ? 'Lucas' : 'Amara', createdAt });

    const [firstName, lastName, jobTitle] = contactNames[ci];
    const contact = await prisma.contact.create({
      data: {
        organizationId: orgId,
        contactNumber: counter.next('contact'),
        firstName,
        lastName,
        email: `${firstName.toLowerCase()}.${lastName.toLowerCase().replace(/\s+/g, '')}@${def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.example`,
        phone: `+49 30 5551${ci + 100}`,
        jobTitle,
        companyId: company.id,
        ownerId: def.owner,
        city: def.city,
        country: def.country,
        createdById: owner.id,
        createdAt: addDays(createdAt, 2),
      },
    });
    contacts.push({ id: contact.id, firstName, lastName, email: contact.email ?? '', companyId: company.id, ownerId: def.owner, jobTitle, createdAt: contact.createdAt });
  }

  // Leads
  const leadDefs = [
    { firstName: 'Mikkel', lastName: 'Sorensen', companyName: 'Fjord Energy', status: 'Qualified', source: 'Referral', budget: 38_000, owner: rep.id },
    { firstName: 'Ines', lastName: 'Costa', companyName: 'Boreal Foods', status: 'Working', source: 'Website', budget: 16_000, owner: rep.id },
    { firstName: 'Tomas', lastName: 'Novak', companyName: 'Elbe Robotics', status: 'New', source: 'Webinar', budget: 52_000, owner: rep.id },
    { firstName: 'Sanne', lastName: 'Bakker', companyName: 'Delta Ports', status: 'Contacted', source: 'Trade Show', budget: 24_000, owner: owner.id },
    { firstName: 'Pierre', lastName: 'Laurent', companyName: 'Maison Lumiere', status: 'Unqualified', source: 'Cold Call', budget: 6_000, owner: rep.id },
  ];
  const leads = [];
  for (const [i, d] of leadDefs.entries()) {
    const createdAt = daysAgo(70 - i * 11);
    const slug = d.companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const row = await prisma.lead.create({
      data: {
        organizationId: orgId,
        leadNumber: counter.next('lead'),
        firstName: d.firstName,
        lastName: d.lastName,
        email: `${d.firstName.toLowerCase()}.${d.lastName.toLowerCase()}@${slug}.example`,
        phone: `+49 30 5552${i + 100}`,
        companyName: d.companyName,
        jobTitle: 'Operations Director',
        industry: 'Technology',
        source: d.source,
        status: d.status,
        estimatedBudget: d.budget,
        expectedPurchaseDate: daysFromNow(20 + i * 8),
        ownerId: d.owner,
        teamId: team.id,
        createdById: owner.id,
        createdAt,
      },
    });
    leads.push({ id: row.id, firstName: d.firstName, lastName: d.lastName, companyName: d.companyName, ownerId: d.owner, createdAt });
  }

  // Deals (one won, one lost, two open)
  const dealPlans: Array<{ companyIdx: number; outcome: 'open' | 'won' | 'lost'; path: number[]; value: number; closeDays: number; name: string }> = [
    { companyIdx: 0, outcome: 'won', path: [0, 1, 2, 4, 6], value: 28_400, closeDays: 18, name: 'Kestrel Optics — Business rollout' },
    { companyIdx: 3, outcome: 'lost', path: [0, 2, 4, 7], value: 9_800, closeDays: 64, name: 'Vela Retail — Standard seats' },
    { companyIdx: 1, outcome: 'open', path: [0, 1, 2], value: 18_600, closeDays: 24, name: 'Aster Bio — Business team plan' },
    { companyIdx: 2, outcome: 'open', path: [0, 1, 2, 3, 4], value: 34_200, closeDays: 12, name: 'Nordic Freight — Multi-team deployment' },
  ];
  const deals = [];
  for (const [i, p] of dealPlans.entries()) {
    const company = companies[p.companyIdx];
    const contact = contacts[p.companyIdx];
    const closed = p.outcome !== 'open';
    const closedAt = closed ? daysAgo(p.closeDays) : null;
    const createdAt = closed ? addDays(closedAt!, -rndInt(35, 55)) : daysAgo(rndInt(18, 48));
    const deal = await createDeal({
      organizationId: orgId,
      dealNumber: counter.next('deal'),
      name: p.name,
      pipeline: mainPipeline,
      path: p.path,
      value: p.value,
      currency: 'EUR',
      ownerId: company.ownerId,
      createdAt,
      expectedCloseDate: closed ? closedAt : daysFromNow(p.closeDays),
      outcome: p.outcome,
      closedAt,
      companyId: company.id,
      contactId: contact.id,
      lostReason: p.outcome === 'lost' ? 'Price too high' : null,
      source: i % 2 === 0 ? 'Referral' : 'Website',
      type: 'New Business',
      priority: i === 3 ? 'HIGH' : 'MEDIUM',
      description: 'Seeded opportunity for the Lumen Labs workspace.',
      createdById: owner.id,
    });
    deals.push(deal);
  }

  // Activities and tasks
  for (const [i, lead] of leads.entries()) {
    const ts = addDays(lead.createdAt, 3 + i);
    await prisma.activity.create({
      data: {
        organizationId: orgId,
        type: i % 2 === 0 ? 'CALL' : 'EMAIL',
        title: i % 2 === 0 ? `Discovery call with ${lead.firstName} ${lead.lastName}` : `Intro email to ${lead.firstName}`,
        leadId: lead.id,
        assignedToId: lead.ownerId,
        createdById: lead.ownerId,
        status: 'COMPLETED',
        priority: 'MEDIUM',
        startAt: ts > new Date() ? daysAgo(1) : ts,
        dueAt: ts > new Date() ? daysAgo(1) : ts,
        completedAt: ts > new Date() ? daysAgo(1) : new Date(ts.getTime() + 12 * 60_000),
        outcome: 'Positive conversation — follow-up scheduled.',
        durationMinutes: i % 2 === 0 ? 15 : null,
        direction: 'OUTBOUND',
        callResult: i % 2 === 0 ? 'Connected' : null,
        createdAt: ts > new Date() ? daysAgo(2) : ts,
      },
    });
  }
  await prisma.task.createMany({
    data: [
      { organizationId: orgId, title: 'Send pricing to Kestrel Optics', status: 'COMPLETED', priority: 'HIGH', dueDate: daysAgo(20), completedAt: daysAgo(21), assignedToId: rep.id, createdById: owner.id, dealId: deals[0].id, companyId: deals[0].companyId, contactId: deals[0].contactId, createdAt: daysAgo(26) },
      { organizationId: orgId, title: 'Prepare proposal for Aster Bio', status: 'IN_PROGRESS', priority: 'HIGH', dueDate: daysFromNow(2), assignedToId: rep.id, createdById: rep.id, dealId: deals[2].id, companyId: deals[2].companyId, contactId: deals[2].contactId, createdAt: daysAgo(3) },
      { organizationId: orgId, title: 'Follow up with Nordic Freight legal', status: 'NOT_STARTED', priority: 'URGENT', dueDate: daysFromNow(4), assignedToId: owner.id, createdById: owner.id, dealId: deals[3].id, companyId: deals[3].companyId, contactId: deals[3].contactId, createdAt: daysAgo(2) },
      { organizationId: orgId, title: 'Qualify Elbe Robotics inbound lead', status: 'NOT_STARTED', priority: 'HIGH', dueDate: daysFromNow(1), assignedToId: rep.id, createdById: owner.id, leadId: leads[2].id, createdAt: daysAgo(1) },
    ],
  });

  // One upcoming event
  const event = await prisma.calendarEvent.create({
    data: {
      organizationId: orgId,
      title: 'Proposal walkthrough — Nordic Freight',
      description: 'Walk through the multi-team deployment proposal.',
      type: 'MEETING',
      startAt: at(2, 11),
      endAt: new Date(at(2, 11).getTime() + 45 * 60_000),
      location: 'Google Meet',
      meetingUrl: 'https://meet.lumenlabs.test/nordic-freight',
      ownerId: rep.id,
      dealId: deals[3].id,
      companyId: deals[3].companyId,
      contactId: deals[3].contactId,
      createdAt: daysAgo(1),
    },
  });
  await prisma.eventAttendee.createMany({
    data: [
      { eventId: event.id, userId: rep.id, status: 'ACCEPTED' },
      { eventId: event.id, userId: owner.id, status: 'ACCEPTED' },
      { eventId: event.id, name: 'Daan de Vries', email: contacts[2].email, status: 'PENDING' },
    ],
  });

  // Quote for the open Aster Bio deal
  const quoteLines = [
    { product: products[1], quantity: 8, unitPrice: products[1].unitPrice, discountPercent: 5, taxRate: 0 },
    { product: products[2], quantity: 1, unitPrice: products[2].unitPrice, discountPercent: 0, taxRate: 0 },
  ];
  const totals = calculateQuoteTotals(quoteLines);
  await prisma.quote.create({
    data: {
      organizationId: orgId,
      quoteNumber: counter.next('quote'),
      title: 'Aster Bio — Business team plan',
      dealId: deals[2].id,
      contactId: deals[2].contactId,
      companyId: deals[2].companyId,
      ownerId: rep.id,
      status: 'SENT',
      currency: 'EUR',
      issueDate: daysAgo(4),
      validUntil: daysFromNow(26),
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxTotal: totals.taxTotal,
      grandTotal: totals.grandTotal,
      terms: 'Payment due within 30 days of invoice.',
      createdAt: daysAgo(4),
      items: {
        create: quoteLines.map((line, li) => ({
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

  await prisma.salesTarget.createMany({
    data: [
      { organizationId: orgId, userId: rep.id, period: periodFor(0), amount: 40_000 },
      { organizationId: orgId, userId: owner.id, period: periodFor(0), amount: 70_000 },
    ],
  });
  await prisma.savedReport.create({
    data: {
      organizationId: orgId,
      userId: owner.id,
      name: 'Lumen Labs — sales this year',
      reportType: 'sales',
      filters: JSON.stringify({ from: `${new Date().getFullYear()}-01-01`, to: daysFromNow(0).toISOString().slice(0, 10), userId: '', teamId: '', pipelineId: '' }),
    },
  });
  await prisma.notification.create({
    data: {
      organizationId: orgId,
      userId: rep.id,
      type: 'lead_assigned',
      title: `New lead assigned: ${leads[2].firstName} ${leads[2].lastName}`,
      body: `${leads[2].companyName} came in through a webinar with a €52k budget.`,
      link: `/leads/${leads[2].id}`,
      createdAt: daysAgo(1),
    },
  });
  await prisma.automation.create({
    data: {
      organizationId: orgId,
      name: 'Welcome new leads',
      description: 'Create a first-contact task whenever a lead is added.',
      triggerType: 'lead.created',
      conditions: JSON.stringify({ logic: 'AND', rules: [] }),
      actions: JSON.stringify([{ type: 'create_task', title: 'First contact: {{name}} ({{company}})', description: 'Reach out within one business day.', dueInDays: 1, priority: 'HIGH' }]),
      isActive: true,
      createdById: owner.id,
    },
  });
  await prisma.counter.createMany({
    data: Object.entries(counter.counts).map(([key, value]) => ({ organizationId: orgId, key, value })),
    skipDuplicates: true,
  });

  logLine(`Lumen Labs: ${companies.length} companies, ${contacts.length} contacts, ${leads.length} leads, ${deals.length} deals`);
}
