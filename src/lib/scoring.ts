import 'server-only';
import { prisma } from '@/lib/prisma';
import { round2 } from '@/lib/utils';

export interface ScoringRuleLike {
  id: string;
  name: string;
  field: string;
  operator: string;
  value: string | null;
  points: number;
  isActive?: boolean;
}

export interface LeadEngagement {
  emailEngagement: number; // emails actually sent (status SENT) to this lead
  interactions: number; // completed activities linked to the lead
  meetings: number; // completed meeting activities
  activityCount: number; // all activities linked to the lead
}

export interface ScoreFactor {
  ruleId: string;
  name: string;
  field: string;
  operator: string;
  value: string | null;
  points: number;
  matched: boolean;
}

export interface ScoreResult {
  score: number;
  rating: 'COLD' | 'WARM' | 'HOT';
  factors: ScoreFactor[];
}

export const SCORING_FIELDS: Array<{ value: string; label: string; numeric?: boolean }> = [
  { value: 'source', label: 'Lead Source' },
  { value: 'jobTitle', label: 'Job Title' },
  { value: 'industry', label: 'Industry' },
  { value: 'country', label: 'Country' },
  { value: 'companyName', label: 'Company Name' },
  { value: 'status', label: 'Status' },
  { value: 'estimatedBudget', label: 'Estimated Budget', numeric: true },
  { value: 'emailEngagement', label: 'Emails Sent (engagement)', numeric: true },
  { value: 'interactions', label: 'Completed Interactions', numeric: true },
  { value: 'meetings', label: 'Meetings Held', numeric: true },
  { value: 'activityCount', label: 'Total Activities', numeric: true },
];

export function getLeadFieldValue(lead: Record<string, unknown>, engagement: LeadEngagement, field: string): unknown {
  if (field in engagement) return engagement[field as keyof LeadEngagement];
  return lead[field];
}

/** Pure rule evaluation — exported for unit tests and reused by the server. */
export function evaluateScoringRule(rule: ScoringRuleLike, lead: Record<string, unknown>, engagement: LeadEngagement): boolean {
  const actual = getLeadFieldValue(lead, engagement, rule.field);
  const expected = (rule.value ?? '').trim();

  const actualStr = actual === null || actual === undefined ? '' : String(actual).trim();
  const isEmpty = actualStr === '';

  switch (rule.operator) {
    case 'equals':
      return !isEmpty && actualStr.toLowerCase() === expected.toLowerCase();
    case 'not_equals':
      return actualStr.toLowerCase() !== expected.toLowerCase();
    case 'contains':
      return !isEmpty && actualStr.toLowerCase().includes(expected.toLowerCase());
    case 'is_empty':
      return isEmpty;
    case 'not_empty':
      return !isEmpty;
    case 'greater_than': {
      if (isEmpty) return false;
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    case 'less_than': {
      if (isEmpty) return false;
      const a = Number(actual);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    default:
      return false;
  }
}

export function ratingForScore(score: number, warmThreshold: number, hotThreshold: number): 'COLD' | 'WARM' | 'HOT' {
  if (score >= hotThreshold) return 'HOT';
  if (score >= warmThreshold) return 'WARM';
  return 'COLD';
}

/**
 * Deterministic lead score: the sum of points from every active rule that
 * matches, clamped at zero. Engagement inputs come from real Email / Activity
 * rows — nothing is fabricated.
 */
export function computeLeadScore(
  lead: Record<string, unknown>,
  engagement: LeadEngagement,
  rules: ScoringRuleLike[],
  warmThreshold: number,
  hotThreshold: number,
): ScoreResult {
  const factors: ScoreFactor[] = rules
    .filter((r) => r.isActive !== false)
    .map((rule) => ({
      ruleId: rule.id,
      name: rule.name,
      field: rule.field,
      operator: rule.operator,
      value: rule.value,
      points: rule.points,
      matched: evaluateScoringRule(rule, lead, engagement),
    }));
  const raw = factors.filter((f) => f.matched).reduce((sum, f) => sum + f.points, 0);
  const score = Math.max(0, round2(raw));
  return { score, rating: ratingForScore(score, warmThreshold, hotThreshold), factors };
}

export async function getLeadEngagement(organizationId: string, leadId: string): Promise<LeadEngagement> {
  const [emailsSent, activities] = await Promise.all([
    prisma.email.count({ where: { organizationId, leadId, status: 'SENT' } }),
    prisma.activity.findMany({ where: { organizationId, leadId }, select: { type: true, status: true } }),
  ]);
  const completed = activities.filter((a) => a.status === 'COMPLETED');
  return {
    emailEngagement: emailsSent,
    interactions: completed.length,
    meetings: completed.filter((a) => a.type === 'MEETING').length,
    activityCount: activities.length,
  };
}

/** Recompute and persist a lead's score & rating. Returns the computed factors for display. */
export async function recomputeLeadScore(organizationId: string, leadId: string): Promise<ScoreResult | null> {
  const [lead, rules, org] = await Promise.all([
    prisma.lead.findFirst({ where: { id: leadId, organizationId } }),
    prisma.leadScoringRule.findMany({ where: { organizationId, isActive: true } }),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { scoringWarmThreshold: true, scoringHotThreshold: true } }),
  ]);
  if (!lead || !org) return null;
  const engagement = await getLeadEngagement(organizationId, leadId);
  const result = computeLeadScore(lead as unknown as Record<string, unknown>, engagement, rules, org.scoringWarmThreshold, org.scoringHotThreshold);
  if (lead.score !== result.score || lead.rating !== result.rating) {
    await prisma.lead.update({ where: { id: leadId }, data: { score: result.score, rating: result.rating } });
  }
  return result;
}

export async function recomputeAllLeadScores(organizationId: string): Promise<number> {
  const leads = await prisma.lead.findMany({ where: { organizationId, deletedAt: null }, select: { id: true } });
  for (const lead of leads) {
    await recomputeLeadScore(organizationId, lead.id);
  }
  return leads.length;
}

export const DEFAULT_SCORING_RULES = [
  { name: 'Referral source', field: 'source', operator: 'equals', value: 'Referral', points: 25 },
  { name: 'Website enquiry', field: 'source', operator: 'equals', value: 'Website', points: 15 },
  { name: 'Decision maker title', field: 'jobTitle', operator: 'contains', value: 'Director', points: 15 },
  { name: 'C-level title', field: 'jobTitle', operator: 'contains', value: 'Chief', points: 25 },
  { name: 'Manager title', field: 'jobTitle', operator: 'contains', value: 'Manager', points: 10 },
  { name: 'Technology industry', field: 'industry', operator: 'equals', value: 'Technology', points: 10 },
  { name: 'Software & SaaS industry', field: 'industry', operator: 'equals', value: 'Software & SaaS', points: 10 },
  { name: 'Budget above 10,000', field: 'estimatedBudget', operator: 'greater_than', value: '10000', points: 20 },
  { name: 'Budget above 50,000', field: 'estimatedBudget', operator: 'greater_than', value: '50000', points: 25 },
  { name: 'Engaged over email', field: 'emailEngagement', operator: 'greater_than', value: '0', points: 10 },
  { name: 'Completed interactions', field: 'interactions', operator: 'greater_than', value: '1', points: 10 },
  { name: 'Meeting held', field: 'meetings', operator: 'greater_than', value: '0', points: 20 },
];
