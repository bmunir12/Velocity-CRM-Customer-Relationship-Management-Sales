import type { Prisma } from '@prisma/client';
import { prisma } from '../../src/lib/prisma';
import { STAGE_COLORS } from '../../src/lib/constants';

// ---------------------------------------------------------------------------
// Deterministic RNG + date helpers
// ---------------------------------------------------------------------------

export function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rng = mulberry32(20261227);
export const rndInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
export const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];
export const chance = (p: number) => rng() < p;
export const round2 = (n: number) => Math.round(n * 100) / 100;

export const DAY = 86_400_000;
/** Frozen "now" for the whole seed run so timestamps stay consistent. */
export const now = new Date();
export const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);
export const daysFromNow = (n: number) => new Date(now.getTime() + n * DAY);

export function at(dayOffset: number, hour = 10, minute = 0) {
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export function periodFor(monthOffset: number) {
  const d = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(base: Date, days: number) {
  return new Date(base.getTime() + days * DAY);
}

export function phone() {
  return `+1 (${rndInt(201, 989)}) 555-${String(rndInt(100, 999)).padStart(4, '0')}`;
}

export function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

// ---------------------------------------------------------------------------
// Shared row types
// ---------------------------------------------------------------------------

export interface StageInfo {
  id: string;
  name: string;
  probability: number;
  isWon: boolean;
  isLost: boolean;
}

export interface PipelineInfo {
  id: string;
  name: string;
  stages: StageInfo[];
}

export interface UserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export interface DemoUsers {
  owner: UserRow;
  admin: UserRow;
  manager: UserRow;
  rep: UserRow;
  rep2: UserRow;
  viewer: UserRow;
}

export interface CompanyRow {
  id: string;
  name: string;
  ownerId: string;
  industry: string;
  city: string;
  state: string;
  country: string;
  annualRevenue: number;
  createdAt: Date;
  contactIds: string[];
}

export interface ContactRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  companyId: string;
  ownerId: string;
  jobTitle: string;
  createdAt: Date;
}

export interface LeadRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  companyName: string;
  jobTitle: string | null;
  industry: string | null;
  source: string | null;
  status: string;
  ownerId: string;
  teamId: string | null;
  createdAt: Date;
  estimatedBudget: number | null;
}

export interface DealRow {
  id: string;
  name: string;
  companyId: string | null;
  contactId: string | null;
  ownerId: string;
  value: number;
  outcome: 'open' | 'won' | 'lost';
  expectedCloseDate: Date | null;
  createdAt: Date;
  pipelineId: string;
}

export interface ProductRow {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  unitPrice: number;
}

export interface Counter {
  counts: Record<string, number>;
  next: (key: string, length?: number) => string;
}

export function makeCounter(): Counter {
  const counts: Record<string, number> = { lead: 0, contact: 0, company: 0, deal: 0, quote: 0 };
  const prefixes: Record<string, string> = { lead: 'LD', contact: 'CT', company: 'CO', deal: 'DL', quote: 'QT' };
  return {
    counts,
    next(key: string) {
      counts[key] = (counts[key] ?? 0) + 1;
      return `${prefixes[key]}-${String(counts[key]).padStart(4, '0')}`;
    },
  };
}

// ---------------------------------------------------------------------------
// Pipeline + deal factories (history rows included so analytics have real data)
// ---------------------------------------------------------------------------

export async function createPipeline(
  organizationId: string,
  name: string,
  description: string,
  isDefault: boolean,
  stages: Array<{ name: string; color: string; probability: number; isWon?: boolean; isLost?: boolean }>,
): Promise<PipelineInfo> {
  const row = await prisma.pipeline.create({
    data: {
      organizationId,
      name,
      description,
      isDefault,
      stages: {
        create: stages.map((s, i) => ({
          name: s.name,
          color: s.color,
          probability: s.probability,
          position: i,
          isWon: Boolean(s.isWon),
          isLost: Boolean(s.isLost),
        })),
      },
    },
    include: { stages: { orderBy: { position: 'asc' } } },
  });
  return {
    id: row.id,
    name: row.name,
    stages: row.stages.map((s) => ({ id: s.id, name: s.name, probability: s.probability, isWon: s.isWon, isLost: s.isLost })),
  };
}

/** The second, slightly shorter pipeline used for larger enterprise deals. */
export async function createEnterprisePipeline(organizationId: string): Promise<PipelineInfo> {
  return createPipeline(organizationId, 'Enterprise Deals', 'High-touch sales cycle for strategic and enterprise accounts.', false, [
    { name: 'Discovery', color: STAGE_COLORS.qualified, probability: 20 },
    { name: 'Technical Evaluation', color: STAGE_COLORS.meeting_scheduled, probability: 40 },
    { name: 'Business Case', color: STAGE_COLORS.proposal_sent, probability: 60 },
    { name: 'Negotiation', color: STAGE_COLORS.negotiation, probability: 85 },
    { name: 'Closed Won', color: STAGE_COLORS.won, probability: 100, isWon: true },
    { name: 'Closed Lost', color: STAGE_COLORS.lost, probability: 0, isLost: true },
  ]);
}

export interface CreateDealOptions {
  organizationId: string;
  dealNumber: string;
  name: string;
  pipeline: PipelineInfo;
  /** Stage indexes in order of travel; the last index is the current stage. */
  path: number[];
  value: number;
  currency: string;
  ownerId: string;
  createdAt: Date;
  expectedCloseDate: Date | null;
  outcome: 'open' | 'won' | 'lost';
  closedAt?: Date | null;
  companyId?: string | null;
  contactId?: string | null;
  leadId?: string | null;
  lostReason?: string | null;
  source?: string | null;
  type?: string | null;
  priority?: string;
  description?: string | null;
  createdById?: string | null;
  changedById?: string | null;
}

export async function createDeal(opts: CreateDealOptions): Promise<DealRow> {
  const targetIndex = opts.path[opts.path.length - 1];
  const stage = opts.pipeline.stages[targetIndex];
  const closedAt = opts.outcome === 'open' ? null : (opts.closedAt ?? new Date());
  const end = closedAt ?? now;

  const deal = await prisma.deal.create({
    data: {
      organizationId: opts.organizationId,
      dealNumber: opts.dealNumber,
      name: opts.name,
      pipelineId: opts.pipeline.id,
      stageId: stage.id,
      value: opts.value,
      currency: opts.currency,
      probability: stage.probability,
      expectedCloseDate: opts.expectedCloseDate,
      source: opts.source ?? null,
      type: opts.type ?? null,
      priority: opts.priority ?? 'MEDIUM',
      description: opts.description ?? null,
      ownerId: opts.ownerId,
      companyId: opts.companyId ?? null,
      contactId: opts.contactId ?? null,
      leadId: opts.leadId ?? null,
      wonAt: opts.outcome === 'won' ? closedAt : null,
      lostAt: opts.outcome === 'lost' ? closedAt : null,
      lostReason: opts.outcome === 'lost' ? (opts.lostReason ?? 'No response') : null,
      createdById: opts.createdById ?? opts.ownerId,
      createdAt: opts.createdAt,
    },
  });

  const startMs = opts.createdAt.getTime();
  const endMs = Math.max(end.getTime(), startMs + 60 * 60 * 1000);
  const history: Prisma.DealStageHistoryUncheckedCreateInput[] = [];
  let previous: StageInfo | null = null;
  opts.path.forEach((stageIndex, k) => {
    const next = opts.pipeline.stages[stageIndex];
    const ts =
      opts.path.length === 1
        ? new Date(startMs + 60 * 1000)
        : new Date(startMs + ((endMs - startMs) * (k + 1)) / opts.path.length);
    history.push({
      dealId: deal.id,
      fromStageId: previous?.id ?? null,
      toStageId: next.id,
      fromProbability: previous?.probability ?? null,
      toProbability: next.probability,
      changedById: opts.changedById ?? opts.ownerId,
      note: k === 0 ? 'Deal created' : `Moved to ${next.name}`,
      createdAt: ts > now ? now : ts,
    });
    previous = next;
  });
  await prisma.dealStageHistory.createMany({ data: history });

  return {
    id: deal.id,
    name: deal.name,
    companyId: deal.companyId,
    contactId: deal.contactId,
    ownerId: deal.ownerId ?? opts.ownerId,
    value: deal.value,
    outcome: opts.outcome,
    expectedCloseDate: deal.expectedCloseDate,
    createdAt: opts.createdAt,
    pipelineId: opts.pipeline.id,
  };
}

export function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

export function logSection(title: string) {
  console.log(`\n▸ ${title}`);
}

export function logLine(message: string) {
  console.log(`  ${message}`);
}
