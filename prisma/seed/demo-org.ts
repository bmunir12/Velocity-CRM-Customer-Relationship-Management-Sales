import { prisma } from '../../src/lib/prisma';
import { setupOrganization } from '../../src/lib/org-setup';
import { COMPANY_SIZES, DEAL_TYPES, INDUSTRIES, LEAD_SOURCES, PRIORITIES } from '../../src/lib/constants';
import {
  DAY,
  addDays,
  chance,
  createDeal,
  createEnterprisePipeline,
  daysAgo,
  daysFromNow,
  logLine,
  logSection,
  makeCounter,
  pick,
  rndInt,
  slugify,
  phone,
  type CompanyRow,
  type ContactRow,
  type Counter,
  type DealRow,
  type DemoUsers,
  type LeadRow,
  type PipelineInfo,
  type ProductRow,
  type UserRow,
} from './helpers';
import { seedDemoEngagement } from './demo-engagement';

export interface DemoData {
  orgId: string;
  users: DemoUsers;
  teams: { enterpriseId: string; smbId: string };
  pipelines: { main: PipelineInfo; enterprise: PipelineInfo };
  companies: CompanyRow[];
  contacts: ContactRow[];
  leads: LeadRow[];
  deals: DealRow[];
  wonDeals: DealRow[];
  lostDeals: DealRow[];
  openDeals: DealRow[];
  products: ProductRow[];
  counter: Counter;
}

const COMPANY_DEFS = [
  { name: 'Northwind Analytics', industry: 'Technology', size: '201-500', city: 'Seattle', state: 'WA', country: 'United States', revenue: 48_000_000 },
  { name: 'Brightline Health', industry: 'Healthcare', size: '501-1000', city: 'Boston', state: 'MA', country: 'United States', revenue: 126_000_000 },
  { name: 'Atlas Manufacturing', industry: 'Manufacturing', size: '1001-5000', city: 'Chicago', state: 'IL', country: 'United States', revenue: 310_000_000 },
  { name: 'Lumen Retail Group', industry: 'Retail & E-commerce', size: '201-500', city: 'New York', state: 'NY', country: 'United States', revenue: 72_000_000 },
  { name: 'Crestpoint Capital', industry: 'Financial Services', size: '51-200', city: 'New York', state: 'NY', country: 'United States', revenue: 38_000_000 },
  { name: 'Orbit Software', industry: 'Software & SaaS', size: '51-200', city: 'Austin', state: 'TX', country: 'United States', revenue: 21_000_000 },
  { name: 'Vertex Logistics', industry: 'Logistics', size: '501-1000', city: 'Atlanta', state: 'GA', country: 'United States', revenue: 88_000_000 },
  { name: 'Halcyon Energy', industry: 'Energy', size: '1001-5000', city: 'Houston', state: 'TX', country: 'United States', revenue: 420_000_000 },
  { name: 'Meridian Education', industry: 'Education', size: '201-500', city: 'Denver', state: 'CO', country: 'United States', revenue: 19_500_000 },
  { name: 'Juniper Hospitality', industry: 'Hospitality', size: '51-200', city: 'Miami', state: 'FL', country: 'United States', revenue: 14_000_000 },
  { name: 'Cobalt Telecom', industry: 'Telecommunications', size: '501-1000', city: 'Dallas', state: 'TX', country: 'United States', revenue: 154_000_000 },
  { name: 'Redwood Realty', industry: 'Real Estate', size: '11-50', city: 'Portland', state: 'OR', country: 'United States', revenue: 6_800_000 },
  { name: 'Summit Consulting', industry: 'Professional Services', size: '51-200', city: 'Minneapolis', state: 'MN', country: 'United States', revenue: 17_000_000 },
  { name: 'Pulse Media', industry: 'Media & Entertainment', size: '51-200', city: 'Los Angeles', state: 'CA', country: 'United States', revenue: 23_000_000 },
  { name: 'Quantum FinTech', industry: 'Financial Services', size: '11-50', city: 'London', state: 'England', country: 'United Kingdom', revenue: 4_200_000 },
  { name: 'Helix Biotech', industry: 'Healthcare', size: '51-200', city: 'San Diego', state: 'CA', country: 'United States', revenue: 27_000_000 },
  { name: 'Ironclad Systems', industry: 'Technology', size: '201-500', city: 'Austin', state: 'TX', country: 'United States', revenue: 56_000_000 },
  { name: 'Bluewave Commerce', industry: 'Retail & E-commerce', size: '11-50', city: 'Toronto', state: 'Ontario', country: 'Canada', revenue: 3_100_000 },
];

const CONTACT_FIRST = [
  'Ava', 'Liam', 'Sophia', 'Noah', 'Mia', 'Ethan', 'Isabella', 'Lucas', 'Amelia', 'Mason',
  'Harper', 'Logan', 'Evelyn', 'James', 'Abigail', 'Benjamin', 'Emily', 'Jacob', 'Ella', 'Michael',
  'Scarlett', 'Daniel', 'Grace', 'Henry', 'Chloe', 'Jackson', 'Lily', 'Sebastian', 'Zoe', 'Owen',
  'Nora', 'Caleb',
];
const CONTACT_LAST = [
  'Carter', 'Nguyen', 'Patel', 'Brooks', 'Rivera', 'Kim', 'Foster', 'Hughes', 'Reyes', 'Bennett',
  'Sullivan', 'Price', 'Ward', 'Coleman', 'Hayes', 'Simmons', 'Bryant', 'Russell', 'Griffin', 'Diaz',
  'Myers', 'Ford', 'Hamilton', 'Graham', 'Wallace', 'West', 'Cole', 'Owens', 'Reynolds', 'Fisher',
  'Ellis', 'Marshall',
];
const JOB_TITLES = [
  'CEO', 'CTO', 'VP of Sales', 'Director of Operations', 'Head of Marketing', 'IT Manager', 'Procurement Manager',
  'Founder', 'Operations Manager', 'Director of Finance', 'Marketing Manager', 'VP of Engineering',
  'Head of Customer Success', 'Sales Director', 'Chief Operating Officer', 'Product Manager',
];

const LEAD_FIRST = [
  'Grace', 'Owen', 'Maya', 'Felix', 'Chloe', 'Adrian', 'Natalie', 'Marcus', 'Leah', 'Victor',
  'Stella', 'Eli', 'Naomi', 'Caleb', 'Ruby', 'Theo', 'Ivy', 'Miles', 'Clara', 'Jonah',
  'Alice', 'Dylan', 'Sadie', 'Max', 'Lydia', 'Isaac', 'Fiona', 'Wesley', 'Tessa', 'Gavin',
  'Helen', 'Cameron', 'Jade', 'Nathan', 'Brooke', 'Xavier', 'Megan', 'Trevor', 'Elise', 'Cole',
];
const LEAD_LAST = [
  'Howard', 'Baxter', 'Sinclair', 'Moreno', 'Whitfield', 'Kaur', 'Dawson', 'Lambert', 'Crosby', 'Mendez',
  'Holloway', 'Porter', 'Frazier', 'Blake', 'Sutton', 'Novak', 'Chambers', 'Duffy', 'McKenzie', 'Rowe',
  'Stevenson', 'Barrera', 'Keller', 'Pittman', 'Vance', 'Horton', 'Livingston', 'Burch', 'Ramsey', 'Cannon',
  'Winters', 'Ashford', 'Mercer', 'Dalton', 'Pruitt', 'Sawyer', 'Nolan', 'Kirby', 'Voss', 'Hendricks',
];
const LEAD_COMPANIES = [
  'Brightpath Labs', 'Cascade Software', 'Tidewater Consulting', 'Summit Health Partners', 'Ironwood Manufacturing',
  'Pinnacle Retail', 'Blue Harbor Finance', 'Orchid Biotech', 'Silverline Logistics', 'Copperleaf Energy',
  'Draftly', 'Nimbus Education', 'Hearthstone Realty', 'Lakeside Hospitality', 'Frontier Telecom',
  'Kestrel Analytics', 'Juniper & Co', 'Atlas Media', 'Lighthouse Legal', 'Redwood Ventures',
  'Quarry Digital', 'Sable FinTech', 'Mosaic Group', 'Beacon Insurance', 'Cobalt Cloud',
  'TerraNova Foods', 'Velocity Sports', 'Granite Construction', 'Marlin Marine', 'Aurora Travel',
  'Evergreen Solar', 'Sterling Staffing', 'Compass HR', 'Vivid Games', 'Arrow Freight',
  'Hazel Cosmetics', 'Timberline Outdoor', 'Nova Robotics', 'Zephyr Airlines', 'Prism Security',
];

const PRODUCT_DEFS = [
  { sku: 'VEL-CRM-PRO', name: 'CRM Professional — Annual Seat', category: 'Software', type: 'PRODUCT', unitPrice: 1188, costPrice: 180, description: 'Full sales CRM for growing teams: leads, deals, tasks, reports and email integration.' },
  { sku: 'VEL-CRM-ENT', name: 'CRM Enterprise — Annual Seat', category: 'Software', type: 'PRODUCT', unitPrice: 2388, costPrice: 320, description: 'Enterprise edition with advanced automation, custom roles, audit logs and priority support.' },
  { sku: 'VEL-IMP-01', name: 'Onboarding & Implementation', category: 'Services', type: 'SERVICE', unitPrice: 4500, costPrice: 1800, description: 'Guided data migration, pipeline configuration and team onboarding led by an implementation specialist.' },
  { sku: 'VEL-ANL-01', name: 'Advanced Analytics Add-on', category: 'Add-ons', type: 'PRODUCT', unitPrice: 3600, costPrice: 400, description: 'Custom dashboards, saved reports and scheduled email exports.' },
  { sku: 'VEL-AUT-01', name: 'Workflow Automation Pack', category: 'Add-ons', type: 'PRODUCT', unitPrice: 2400, costPrice: 300, description: 'Unlimited automation rules with execution history, retries and loop protection.' },
  { sku: 'VEL-EML-01', name: 'Email Deliverability Pack', category: 'Add-ons', type: 'PRODUCT', unitPrice: 960, costPrice: 120, description: 'Dedicated SMTP setup, sender verification and email tracking.' },
  { sku: 'VEL-SUP-01', name: 'Premium Support — Annual', category: 'Support', type: 'SERVICE', unitPrice: 6000, costPrice: 2400, description: '24/5 support with a 2-hour response SLA and a named success manager.' },
  { sku: 'VEL-TRN-01', name: 'Sales Enablement Training', category: 'Services', type: 'SERVICE', unitPrice: 2500, costPrice: 900, description: 'Two live training sessions plus playbooks to help reps get the most from Velocity CRM.' },
];

const DEAL_NAME_TEMPLATES: Array<(c: string) => string> = [
  (c) => `${c} — CRM Enterprise rollout`,
  (c) => `${c} — Annual licence renewal`,
  (c) => `${c} — Advanced Analytics add-on`,
  (c) => `${c} — Onboarding & implementation`,
  (c) => `${c} — Workflow automation expansion`,
  (c) => `${c} — Premium support upgrade`,
  (c) => `${c} — Sales enablement package`,
  (c) => `${c} — Multi-region deployment`,
];

const LOST_REASONS = ['Price too high', 'Went with competitor', 'No budget', 'No response', 'Bad timing', 'Missing features', 'Other'];

function leadStatusFor(i: number): string {
  if (i <= 5) return 'Converted';
  if (i <= 8) return 'Lost';
  if (i <= 11) return 'Unqualified';
  if (i <= 16) return 'Qualified';
  if (i <= 23) return 'Working';
  if (i <= 30) return 'Contacted';
  return 'New';
}

export async function seedDemoOrg(users: DemoUsers): Promise<void> {
  logSection('Demo organization — people, pipelines, catalog & CRM records');
  const counter = makeCounter();

  const org = await prisma.organization.create({
    data: {
      name: 'Velocity Demo',
      slug: 'velocity-demo',
      isDemo: true,
      email: 'hello@velocitycrm.test',
      phone: '+1 (415) 555-0100',
      website: 'https://velocitycrm.test',
      industry: 'Software & SaaS',
      addressLine1: '100 Market Street',
      addressLine2: 'Suite 1200',
      city: 'San Francisco',
      state: 'CA',
      country: 'United States',
      postalCode: '94105',
      currency: 'USD',
      timezone: 'America/Los_Angeles',
      dateFormat: 'MMM d, yyyy',
      fiscalYearStart: 1,
      scoringWarmThreshold: 35,
      scoringHotThreshold: 65,
    },
  });
  const orgId = org.id;
  const setup = await prisma.$transaction((tx) => setupOrganization(tx, orgId), { timeout: 60_000 });

  // --- Memberships ---------------------------------------------------------
  const memberships: Array<{ user: UserRow; role: string; title: string }> = [
    { user: users.owner, role: 'Organization Owner', title: 'Head of Revenue' },
    { user: users.admin, role: 'Administrator', title: 'CRM Administrator' },
    { user: users.manager, role: 'Sales Manager', title: 'Sales Manager' },
    { user: users.rep, role: 'Sales Representative', title: 'Senior Account Executive' },
    { user: users.rep2, role: 'Sales Representative', title: 'Account Executive' },
    { user: users.viewer, role: 'Viewer', title: 'Finance Analyst' },
  ];
  for (const m of memberships) {
    await prisma.organizationMember.create({
      data: { organizationId: orgId, userId: m.user.id, roleId: setup.roleIds[m.role], title: m.title, status: 'ACTIVE' },
    });
  }

  // --- Teams ---------------------------------------------------------------
  const enterpriseTeam = await prisma.team.create({
    data: {
      organizationId: orgId,
      name: 'Enterprise Sales',
      description: 'Owns strategic accounts with six-figure expansion potential.',
      managerId: users.manager.id,
      members: { create: [{ userId: users.manager.id }, { userId: users.rep.id }] },
    },
  });
  const smbTeam = await prisma.team.create({
    data: {
      organizationId: orgId,
      name: 'SMB Sales',
      description: 'Fast-moving new business team focused on growing companies.',
      managerId: users.manager.id,
      members: { create: [{ userId: users.manager.id }, { userId: users.rep2.id }] },
    },
  });

  // --- Pipelines -----------------------------------------------------------
  const mainPipeline: PipelineInfo = { id: setup.pipelineId, name: 'Sales Pipeline', stages: setup.stages };
  const enterprisePipeline = await createEnterprisePipeline(orgId);

  // --- Products ------------------------------------------------------------
  const products: ProductRow[] = [];
  for (const p of PRODUCT_DEFS) {
    const row = await prisma.product.create({
      data: {
        organizationId: orgId,
        name: p.name,
        sku: p.sku,
        description: p.description,
        category: p.category,
        type: p.type,
        unitPrice: p.unitPrice,
        costPrice: p.costPrice,
        currency: 'USD',
        taxRate: 0,
        status: 'ACTIVE',
        createdAt: daysAgo(340),
      },
    });
    products.push({ id: row.id, sku: row.sku, name: row.name, description: row.description, unitPrice: row.unitPrice });
  }
  logLine(`Products: ${products.length}`);

  // --- Companies -----------------------------------------------------------
  const companies: CompanyRow[] = [];
  for (const [ci, def] of COMPANY_DEFS.entries()) {
    const ownerId = [users.owner.id, users.manager.id, users.rep.id, users.rep2.id][ci % 4];
    const createdAt = daysAgo(335 - ci * 13);
    const slug = slugify(def.name);
    const row = await prisma.company.create({
      data: {
        organizationId: orgId,
        companyNumber: counter.next('company'),
        name: def.name,
        website: `https://${slug}.example`,
        industry: def.industry,
        size: def.size,
        annualRevenue: def.revenue,
        phone: phone(),
        email: `hello@${slug}.example`,
        address: `${rndInt(100, 990)} ${pick(['Market St', 'Main St', 'Oak Ave', 'Cedar Blvd', 'Park Ave'])}`,
        city: def.city,
        state: def.state,
        country: def.country,
        ownerId,
        description: `${def.name} is a ${def.size}-employee ${def.industry.toLowerCase()} company headquartered in ${def.city}.`,
        createdById: ownerId,
        createdAt,
      },
    });
    companies.push({
      id: row.id,
      name: row.name,
      ownerId,
      industry: def.industry,
      city: def.city,
      state: def.state,
      country: def.country,
      annualRevenue: def.revenue,
      createdAt,
      contactIds: [],
    });
  }

  // --- Contacts ------------------------------------------------------------
  const contacts: ContactRow[] = [];
  for (let i = 0; i < 30; i++) {
    const company = companies[i % companies.length];
    const firstName = CONTACT_FIRST[i];
    const lastName = CONTACT_LAST[i];
    const slug = slugify(company.name);
    const createdAt = addDays(company.createdAt, rndInt(1, 12));
    const row = await prisma.contact.create({
      data: {
        organizationId: orgId,
        contactNumber: counter.next('contact'),
        firstName,
        lastName,
        email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}@${slug}.example`,
        phone: phone(),
        mobile: chance(0.6) ? phone() : null,
        jobTitle: pick(JOB_TITLES),
        department: pick(['Sales', 'Operations', 'Finance', 'IT', 'Marketing', 'Executive']),
        companyId: company.id,
        ownerId: company.ownerId,
        city: company.city,
        state: company.state,
        country: company.country,
        linkedin: `https://www.linkedin.com/in/${firstName.toLowerCase()}-${lastName.toLowerCase()}`,
        createdById: company.ownerId,
        createdAt,
      },
    });
    contacts.push({ id: row.id, firstName, lastName, email: row.email ?? '', companyId: company.id, ownerId: company.ownerId, jobTitle: row.jobTitle ?? '', createdAt });
    company.contactIds.push(row.id);
  }
  logLine(`Companies: ${companies.length}, contacts: ${contacts.length}`);

  // --- Leads ---------------------------------------------------------------
  const leads: LeadRow[] = [];
  const enterpriseOwnerPool = [users.rep.id, users.rep.id, users.manager.id, users.owner.id];
  for (let i = 0; i < 40; i++) {
    const status = leadStatusFor(i);
    const firstName = LEAD_FIRST[i];
    const lastName = LEAD_LAST[i];
    const companyName = LEAD_COMPANIES[i];
    const industry = pick(INDUSTRIES);
    const createdAt = daysAgo(Math.max(2, Math.round(96 - i * 2.3) + rndInt(0, 3)));
    const seniorStatus = status === 'Qualified' || status === 'Converted';
    const estimatedBudget = i % 5 === 0 ? null : seniorStatus ? rndInt(32, 92) * 1000 : rndInt(8, 48) * 1000;
    const enterprise = estimatedBudget === null ? chance(0.5) : estimatedBudget >= 25_000;
    const ownerId = enterprise ? pick(enterpriseOwnerPool) : pick([users.rep2.id, users.rep2.id, users.rep.id, users.manager.id]);
    const teamId = enterprise ? enterpriseTeam.id : smbTeam.id;
    const expectedPurchaseDate =
      status === 'Lost' || status === 'Unqualified' || status === 'Converted' ? null : daysFromNow(rndInt(7, 75));
    const slug = slugify(companyName);
    const row = await prisma.lead.create({
      data: {
        organizationId: orgId,
        leadNumber: counter.next('lead'),
        firstName,
        lastName,
        email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}@${slug}.example`,
        phone: phone(),
        mobile: chance(0.4) ? phone() : null,
        companyName,
        jobTitle: pick(JOB_TITLES),
        website: `https://${slug}.example`,
        address: `${rndInt(10, 980)} ${pick(['Market St', 'Main St', 'Oak Ave', 'Cedar Blvd', 'Park Ave'])}`,
        city: pick(['Seattle', 'Austin', 'Chicago', 'Boston', 'Denver', 'Atlanta', 'New York', 'San Diego', 'Miami', 'Portland']),
        state: pick(['WA', 'TX', 'IL', 'MA', 'CO', 'GA', 'NY', 'CA', 'FL', 'OR']),
        country: 'United States',
        industry,
        source: pick(LEAD_SOURCES),
        status,
        estimatedBudget,
        expectedPurchaseDate,
        description: `Evaluating a ${pick(['CRM', 'sales automation', 'customer engagement', 'revenue intelligence'])} platform for a ${rndInt(15, 250)}-person revenue team. ${pick([
          'Currently using spreadsheets and a legacy contact manager.',
          'Outgrowing their current tool and wants better pipeline visibility.',
          'Actively comparing three vendors this quarter.',
          'Referred by an existing customer and wants a guided demo.',
          'Needs better forecasting and lead scoring before next fiscal year.',
        ])}`,
        ownerId,
        teamId,
        createdById: pick([users.admin.id, users.manager.id, users.rep.id, users.rep2.id]),
        createdAt,
      },
    });
    leads.push({
      id: row.id,
      firstName,
      lastName,
      email: row.email,
      phone: row.phone,
      companyName,
      jobTitle: row.jobTitle,
      industry,
      source: row.source,
      status,
      ownerId,
      teamId,
      createdAt,
      estimatedBudget,
    });
  }
  logLine(`Leads: ${leads.length}`);

  // --- Deals: won, lost and open across 12 months -------------------------
  const baseCompanyCount = companies.length;
  const deals: DealRow[] = [];
  const wonDeals: DealRow[] = [];
  const lostDeals: DealRow[] = [];
  const openDeals: DealRow[] = [];

  const wonPlan: Array<{ d: number; ent: boolean }> = [
    { d: 345, ent: false }, { d: 320, ent: true }, { d: 290, ent: false }, { d: 265, ent: false }, { d: 250, ent: false },
    { d: 220, ent: false }, { d: 195, ent: false }, { d: 170, ent: false }, { d: 150, ent: true }, { d: 120, ent: false },
    { d: 100, ent: false }, { d: 80, ent: false }, { d: 55, ent: false }, { d: 35, ent: true }, { d: 15, ent: false }, { d: 3, ent: false },
  ];
  const mainWonPaths: number[][] = [[0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 4, 6], [0, 2, 3, 5, 6], [0, 1, 3, 4, 6], [0, 2, 4, 5, 6]];
  const entWonPaths: number[][] = [[0, 1, 2, 4], [0, 1, 3, 4], [0, 2, 3, 4]];

  const entDealOwners = [users.rep.id, users.manager.id, users.rep.id, users.owner.id];
  const smbDealOwners = [users.rep2.id, users.rep.id, users.rep2.id, users.rep.id, users.manager.id];

  for (const [i, plan] of wonPlan.entries()) {
    const company = companies[(i * 5 + 1) % baseCompanyCount];
    const closedAt = daysAgo(plan.d);
    const createdAt = addDays(closedAt, -rndInt(32, 72));
    const ownerId = plan.ent ? entDealOwners[i % entDealOwners.length] : smbDealOwners[i % smbDealOwners.length];
    const pipeline = plan.ent ? enterprisePipeline : mainPipeline;
    const path = plan.ent ? entWonPaths[i % entWonPaths.length] : mainWonPaths[i % mainWonPaths.length];
    const value = plan.ent ? rndInt(52, 96) * 1000 : rndInt(11, 44) * 1000;
    const deal = await createDeal({
      organizationId: orgId,
      dealNumber: counter.next('deal'),
      name: DEAL_NAME_TEMPLATES[(i + company.name.length) % DEAL_NAME_TEMPLATES.length](company.name),
      pipeline,
      path,
      value,
      currency: 'USD',
      ownerId,
      createdAt,
      expectedCloseDate: closedAt,
      outcome: 'won',
      closedAt,
      companyId: company.id,
      contactId: company.contactIds[0] ?? null,
      source: pick(LEAD_SOURCES),
      type: plan.ent ? 'New Business' : pick(DEAL_TYPES),
      priority: pick(PRIORITIES as unknown as string[]),
      description: `Won after a ${Math.round((closedAt.getTime() - createdAt.getTime()) / DAY)}-day sales cycle.`,
      changedById: ownerId,
    });
    wonDeals.push(deal);
    deals.push(deal);
  }

  const lostPlan: Array<{ d: number; ent: boolean }> = [
    { d: 310, ent: false }, { d: 240, ent: false }, { d: 190, ent: true }, { d: 130, ent: false },
    { d: 95, ent: false }, { d: 60, ent: true }, { d: 25, ent: false }, { d: 8, ent: true },
  ];
  const mainLostPaths: number[][] = [[0, 1, 3, 7], [0, 2, 4, 7], [0, 1, 2, 5, 7], [0, 2, 7]];
  const entLostPaths: number[][] = [[0, 1, 5], [0, 2, 3, 5], [1, 2, 5]];

  for (const [i, plan] of lostPlan.entries()) {
    const company = companies[(i * 7 + 3) % baseCompanyCount];
    const closedAt = daysAgo(plan.d);
    const createdAt = addDays(closedAt, -rndInt(25, 60));
    const ownerId = plan.ent ? entDealOwners[(i + 1) % entDealOwners.length] : smbDealOwners[(i + 2) % smbDealOwners.length];
    const pipeline = plan.ent ? enterprisePipeline : mainPipeline;
    const path = plan.ent ? entLostPaths[i % entLostPaths.length] : mainLostPaths[i % mainLostPaths.length];
    const value = plan.ent ? rndInt(35, 70) * 1000 : rndInt(8, 38) * 1000;
    const deal = await createDeal({
      organizationId: orgId,
      dealNumber: counter.next('deal'),
      name: DEAL_NAME_TEMPLATES[(i + 3 + company.name.length) % DEAL_NAME_TEMPLATES.length](company.name),
      pipeline,
      path,
      value,
      currency: 'USD',
      ownerId,
      createdAt,
      expectedCloseDate: closedAt,
      outcome: 'lost',
      closedAt,
      companyId: company.id,
      contactId: company.contactIds[0] ?? null,
      lostReason: LOST_REASONS[i % LOST_REASONS.length],
      source: pick(LEAD_SOURCES),
      type: pick(DEAL_TYPES),
      priority: 'MEDIUM',
      description: `Closed lost — ${LOST_REASONS[i % LOST_REASONS.length].toLowerCase()}.`,
      changedById: ownerId,
    });
    lostDeals.push(deal);
    deals.push(deal);
  }

  const openMainTargets = [0, 1, 1, 2, 2, 3, 4, 5];
  for (const [i, target] of openMainTargets.entries()) {
    const company = companies[(i * 2 + 5) % baseCompanyCount];
    const ownerId = smbDealOwners[(i + 1) % smbDealOwners.length];
    const createdAt = daysAgo(rndInt(15, 65));
    const deal = await createDeal({
      organizationId: orgId,
      dealNumber: counter.next('deal'),
      name: DEAL_NAME_TEMPLATES[(i + company.name.length) % DEAL_NAME_TEMPLATES.length](company.name),
      pipeline: mainPipeline,
      path: Array.from({ length: target + 1 }, (_, k) => k),
      value: rndInt(9, 58) * 1000,
      currency: 'USD',
      ownerId,
      createdAt,
      expectedCloseDate: daysFromNow(target >= 4 ? rndInt(5, 20) : rndInt(21, 80)),
      outcome: 'open',
      companyId: company.id,
      contactId: company.contactIds[0] ?? null,
      source: pick(LEAD_SOURCES),
      type: pick(DEAL_TYPES),
      priority: pick(PRIORITIES as unknown as string[]),
      description: ['Actively working the opportunity with a clear next step booked.', 'Awaiting internal stakeholder alignment on budget.', 'Proposal shared — negotiating terms and rollout plan.'][i % 3],
      changedById: ownerId,
    });
    openDeals.push(deal);
    deals.push(deal);
  }

  const openEntTargets = [0, 1, 2, 3];
  for (const [i, target] of openEntTargets.entries()) {
    const company = companies[[0, 1, 7, 10][i] % baseCompanyCount];
    const ownerId = entDealOwners[i % entDealOwners.length];
    const createdAt = daysAgo(rndInt(20, 70));
    const deal = await createDeal({
      organizationId: orgId,
      dealNumber: counter.next('deal'),
      name: DEAL_NAME_TEMPLATES[(i + 1 + company.name.length) % DEAL_NAME_TEMPLATES.length](company.name),
      pipeline: enterprisePipeline,
      path: Array.from({ length: target + 1 }, (_, k) => k),
      value: rndInt(48, 110) * 1000,
      currency: 'USD',
      ownerId,
      createdAt,
      expectedCloseDate: daysFromNow(target >= 3 ? rndInt(6, 18) : rndInt(25, 90)),
      outcome: 'open',
      companyId: company.id,
      contactId: company.contactIds[0] ?? null,
      source: pick(LEAD_SOURCES),
      type: 'New Business',
      priority: pick(['HIGH', 'URGENT', 'MEDIUM']),
      description: 'Strategic enterprise opportunity with a multi-stakeholder buying committee.',
      changedById: ownerId,
    });
    openDeals.push(deal);
    deals.push(deal);
  }

  // --- Convert two leads into real contacts, companies and deals ----------
  for (const [ci, lead] of leads.slice(0, 2).entries()) {
    const compCreatedAt = addDays(lead.createdAt, 10);
    const compSlug = slugify(lead.companyName);
    const comp = await prisma.company.create({
      data: {
        organizationId: orgId,
        companyNumber: counter.next('company'),
        name: lead.companyName,
        website: `https://${compSlug}.example`,
        industry: lead.industry,
        size: pick(COMPANY_SIZES),
        annualRevenue: rndInt(5, 45) * 1_000_000,
        phone: phone(),
        email: `hello@${compSlug}.example`,
        city: pick(['Seattle', 'Austin', 'Chicago', 'Boston', 'Denver']),
        state: pick(['WA', 'TX', 'IL', 'MA', 'CO']),
        country: 'United States',
        ownerId: lead.ownerId,
        description: `Converted from lead ${lead.firstName} ${lead.lastName}.`,
        createdById: users.manager.id,
        createdAt: compCreatedAt,
      },
    });
    const companyRow: CompanyRow = {
      id: comp.id,
      name: comp.name,
      ownerId: lead.ownerId,
      industry: lead.industry ?? 'Other',
      city: comp.city ?? '',
      state: comp.state ?? '',
      country: comp.country ?? '',
      annualRevenue: comp.annualRevenue ?? 0,
      createdAt: compCreatedAt,
      contactIds: [],
    };
    companies.push(companyRow);

    const contact = await prisma.contact.create({
      data: {
        organizationId: orgId,
        contactNumber: counter.next('contact'),
        firstName: lead.firstName,
        lastName: lead.lastName,
        email: lead.email,
        phone: lead.phone,
        jobTitle: lead.jobTitle,
        companyId: comp.id,
        ownerId: lead.ownerId,
        city: comp.city,
        state: comp.state,
        country: comp.country,
        description: `Converted from lead.`,
        createdById: users.manager.id,
        createdAt: addDays(compCreatedAt, 1),
      },
    });
    companyRow.contactIds.push(contact.id);
    contacts.push({ id: contact.id, firstName: lead.firstName, lastName: lead.lastName, email: contact.email ?? '', companyId: comp.id, ownerId: lead.ownerId, jobTitle: contact.jobTitle ?? '', createdAt: contact.createdAt });

    const open = ci === 1;
    const createdAt = open ? daysAgo(38) : daysAgo(74);
    const deal = await createDeal({
      organizationId: orgId,
      dealNumber: counter.next('deal'),
      name: DEAL_NAME_TEMPLATES[ci](lead.companyName),
      pipeline: mainPipeline,
      path: open ? [0, 1, 2, 3, 4] : [0, 1, 3, 4, 5, 6],
      value: Math.round((lead.estimatedBudget ?? 32_000) * 1.4),
      currency: 'USD',
      ownerId: lead.ownerId,
      createdAt,
      expectedCloseDate: open ? daysFromNow(18) : daysAgo(30),
      outcome: open ? 'open' : 'won',
      closedAt: open ? null : daysAgo(30),
      companyId: comp.id,
      contactId: contact.id,
      leadId: lead.id,
      source: lead.source,
      type: 'New Business',
      priority: 'HIGH',
      description: `Created when lead ${lead.firstName} ${lead.lastName} was converted.`,
      createdById: users.manager.id,
      changedById: lead.ownerId,
    });
    deals.push(deal);
    if (open) openDeals.push(deal);
    else wonDeals.push(deal);

    await prisma.lead.update({
      where: { id: lead.id },
      data: {
        convertedContactId: contact.id,
        convertedCompanyId: comp.id,
        convertedDealId: deal.id,
        convertedAt: addDays(createdAt, 1),
        convertedById: users.manager.id,
      },
    });
  }
  logLine(`Deals: ${deals.length} (${wonDeals.length} won, ${lostDeals.length} lost, ${openDeals.length} open)`);

  const data: DemoData = {
    orgId,
    users,
    teams: { enterpriseId: enterpriseTeam.id, smbId: smbTeam.id },
    pipelines: { main: mainPipeline, enterprise: enterprisePipeline },
    companies,
    contacts,
    leads,
    deals,
    wonDeals,
    lostDeals,
    openDeals,
    products,
    counter,
  };

  await seedDemoEngagement(data);
}
