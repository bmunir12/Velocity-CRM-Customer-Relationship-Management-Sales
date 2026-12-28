import 'dotenv/config';
import { prisma } from '../src/lib/prisma';
import { ensurePermissions } from '../src/lib/org-setup';
import { hashPassword } from '../src/lib/security';
import { seedDemoOrg } from './seed/demo-org';
import { seedLumenOrg } from './seed/lumen-org';
import { logLine, logSection, type UserRow } from './seed/helpers';

const DEMO_PASSWORD = 'Demo@12345';
const DEMO_DOMAIN = '@velocitycrm.test';
const LUMEN_DOMAIN = '@lumenlabs.test';

const DEMO_EMAILS = [
  'owner@velocitycrm.test',
  'admin@velocitycrm.test',
  'manager@velocitycrm.test',
  'rep@velocitycrm.test',
  'rep2@velocitycrm.test',
  'viewer@velocitycrm.test',
  'owner@lumenlabs.test',
  'rep@lumenlabs.test',
];

async function createUser(
  email: string,
  firstName: string,
  lastName: string,
  jobTitle: string,
  passwordHash: string,
  timezone = 'America/Los_Angeles',
  locale = 'en-US',
): Promise<UserRow> {
  const row = await prisma.user.create({
    data: {
      email,
      passwordHash,
      firstName,
      lastName,
      jobTitle,
      emailVerifiedAt: new Date(),
      timezone,
      locale,
    },
  });
  return { id: row.id, email: row.email, firstName: row.firstName, lastName: row.lastName };
}

async function main() {
  console.log('Velocity CRM — database seed');
  console.log(`Database: ${(process.env.DATABASE_URL ?? '').replace(/:[^:@/]+@/, ':****@')}`);

  // 1. Remove any previous seed data (organizations cascade to all tenant records).
  logSection('Cleaning previous demo data');
  const deletedOrgs = await prisma.organization.deleteMany({ where: { slug: { in: ['velocity-demo', 'lumen-labs'] } } });
  const deletedUsers = await prisma.user.deleteMany({ where: { email: { in: DEMO_EMAILS } } });
  logLine(`Removed ${deletedOrgs.count} organization(s) and ${deletedUsers.count} user(s)`);

  await ensurePermissions();

  // 2. Users — every demo account shares the same password.
  logSection('Creating users');
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const owner = await createUser(`owner${DEMO_DOMAIN}`, 'Olivia', 'Bennett', 'Head of Revenue', passwordHash);
  const admin = await createUser(`admin${DEMO_DOMAIN}`, 'Marcus', 'Chen', 'CRM Administrator', passwordHash);
  const manager = await createUser(`manager${DEMO_DOMAIN}`, 'Priya', 'Sharma', 'Sales Manager', passwordHash);
  const rep = await createUser(`rep${DEMO_DOMAIN}`, 'Diego', 'Ramirez', 'Senior Account Executive', passwordHash);
  const rep2 = await createUser(`rep2${DEMO_DOMAIN}`, 'Sofia', 'Rossi', 'Account Executive', passwordHash);
  const viewer = await createUser(`viewer${DEMO_DOMAIN}`, 'Hannah', 'Lee', 'Finance Analyst', passwordHash);
  const lumenOwner = await createUser(`owner${LUMEN_DOMAIN}`, 'Amara', 'Okafor', 'Managing Director', passwordHash, 'Europe/London', 'en-GB');
  const lumenRep = await createUser(`rep${LUMEN_DOMAIN}`, 'Lucas', 'Meyer', 'Account Executive', passwordHash, 'Europe/London', 'en-GB');
  logLine(`Created ${8} users (password for all demo accounts: ${DEMO_PASSWORD})`);

  // 3. Tenant A — Velocity Demo (rich data across every module).
  await seedDemoOrg({ owner, admin, manager, rep, rep2, viewer });

  // 4. Tenant B — Lumen Labs (small, isolated workspace).
  await seedLumenOrg(lumenOwner, lumenRep);

  // 5. Summary
  logSection('Seed complete');
  const [users, orgs, leads, contacts, companies, deals, quotes, activities, tasks, events, automations, executions, notifications] = await Promise.all([
    prisma.user.count(),
    prisma.organization.count(),
    prisma.lead.count(),
    prisma.contact.count(),
    prisma.company.count(),
    prisma.deal.count(),
    prisma.quote.count(),
    prisma.activity.count(),
    prisma.task.count(),
    prisma.calendarEvent.count(),
    prisma.automation.count(),
    prisma.automationExecution.count(),
    prisma.notification.count(),
  ]);
  logLine(`Totals — users ${users}, organizations ${orgs}, leads ${leads}, contacts ${contacts}, companies ${companies}, deals ${deals}, quotes ${quotes}`);
  logLine(`          activities ${activities}, tasks ${tasks}, events ${events}, automations ${automations}, executions ${executions}, notifications ${notifications}`);
  console.log('\nDemo accounts (workspace "Velocity Demo"):');
  for (const [role, email] of [
    ['Organization Owner', `owner${DEMO_DOMAIN}`],
    ['Administrator', `admin${DEMO_DOMAIN}`],
    ['Sales Manager', `manager${DEMO_DOMAIN}`],
    ['Sales Representative', `rep${DEMO_DOMAIN}`],
    ['Sales Representative', `rep2${DEMO_DOMAIN}`],
    ['Viewer', `viewer${DEMO_DOMAIN}`],
  ] as const) {
    console.log(`  ${role.padEnd(22)} ${email}  /  ${DEMO_PASSWORD}`);
  }
  console.log('\nSecond workspace "Lumen Labs" (EUR, isolated):');
  for (const [role, email] of [
    ['Organization Owner', `owner${LUMEN_DOMAIN}`],
    ['Sales Representative', `rep${LUMEN_DOMAIN}`],
  ] as const) {
    console.log(`  ${role.padEnd(22)} ${email}  /  ${DEMO_PASSWORD}`);
  }
}

main()
  .catch((err) => {
    console.error('\nSeed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
