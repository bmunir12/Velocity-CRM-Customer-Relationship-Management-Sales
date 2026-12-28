import { describe, it, expect } from 'vitest';
import {
  computeLeadScore,
  evaluateScoringRule,
  getLeadFieldValue,
  ratingForScore,
  DEFAULT_SCORING_RULES,
  type LeadEngagement,
  type ScoringRuleLike,
} from '@/lib/scoring';

const engagement = (overrides: Partial<LeadEngagement> = {}): LeadEngagement => ({
  emailEngagement: 0,
  interactions: 0,
  meetings: 0,
  activityCount: 0,
  ...overrides,
});

const rule = (overrides: Partial<ScoringRuleLike>): ScoringRuleLike => ({
  id: 'r1',
  name: 'Rule',
  field: 'source',
  operator: 'equals',
  value: 'Referral',
  points: 10,
  isActive: true,
  ...overrides,
});

describe('evaluateScoringRule', () => {
  const lead = {
    source: 'Referral',
    jobTitle: 'VP of Engineering',
    industry: 'Technology',
    estimatedBudget: 45000,
    companyName: '',
  };

  it('matches equals case-insensitively and trims both sides', () => {
    expect(evaluateScoringRule(rule({ value: '  referral ' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ value: 'Website' }), lead, engagement())).toBe(false);
  });

  it('never treats an empty field as equal to an empty expected value', () => {
    expect(evaluateScoringRule(rule({ field: 'companyName', value: '' }), lead, engagement())).toBe(false);
    expect(evaluateScoringRule(rule({ field: 'missing', value: '' }), lead, engagement())).toBe(false);
  });

  it('supports not_equals, contains, is_empty and not_empty', () => {
    expect(evaluateScoringRule(rule({ value: 'Website', operator: 'not_equals' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'companyName', operator: 'not_equals', value: 'Acme' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'jobTitle', operator: 'contains', value: 'engineer' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'companyName', operator: 'contains', value: 'a' }), lead, engagement())).toBe(false);
    expect(evaluateScoringRule(rule({ field: 'companyName', operator: 'is_empty' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'source', operator: 'is_empty' }), lead, engagement())).toBe(false);
    expect(evaluateScoringRule(rule({ field: 'source', operator: 'not_empty' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'missing', operator: 'not_empty' }), lead, engagement())).toBe(false);
  });

  it('compares numbers for greater_than and less_than', () => {
    expect(evaluateScoringRule(rule({ field: 'estimatedBudget', operator: 'greater_than', value: '10000' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'estimatedBudget', operator: 'greater_than', value: '45000' }), lead, engagement())).toBe(false);
    expect(evaluateScoringRule(rule({ field: 'estimatedBudget', operator: 'less_than', value: '50000' }), lead, engagement())).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'estimatedBudget', operator: 'less_than', value: '45000' }), lead, engagement())).toBe(false);
  });

  it('does not coerce null or empty numeric fields to zero', () => {
    const noBudget = { ...lead, estimatedBudget: null };
    expect(evaluateScoringRule(rule({ field: 'estimatedBudget', operator: 'less_than', value: '1000' }), noBudget, engagement())).toBe(false);
    expect(evaluateScoringRule(rule({ field: 'estimatedBudget', operator: 'greater_than', value: '-1' }), noBudget, engagement())).toBe(false);
    expect(evaluateScoringRule(rule({ field: 'estimatedBudget', operator: 'greater_than', value: 'not-a-number' }), lead, engagement())).toBe(false);
  });

  it('reads engagement metrics from the engagement object', () => {
    const eng = engagement({ emailEngagement: 3, interactions: 4, meetings: 1, activityCount: 6 });
    expect(evaluateScoringRule(rule({ field: 'emailEngagement', operator: 'greater_than', value: '0' }), lead, eng)).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'interactions', operator: 'greater_than', value: '1' }), lead, eng)).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'meetings', operator: 'greater_than', value: '0' }), lead, eng)).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'activityCount', operator: 'greater_than', value: '5' }), lead, eng)).toBe(true);
    expect(evaluateScoringRule(rule({ field: 'meetings', operator: 'greater_than', value: '0' }), lead, engagement())).toBe(false);
  });

  it('returns false for unknown operators', () => {
    expect(evaluateScoringRule(rule({ operator: 'regex' }), lead, engagement())).toBe(false);
  });

  it('getLeadFieldValue prefers engagement inputs over lead columns', () => {
    const eng = engagement({ meetings: 2 });
    expect(getLeadFieldValue({ meetings: 99, source: 'Referral' }, eng, 'meetings')).toBe(2);
    expect(getLeadFieldValue({ meetings: 99, source: 'Referral' }, eng, 'source')).toBe('Referral');
  });
});

describe('ratingForScore', () => {
  it('classifies scores against the inclusive thresholds', () => {
    expect(ratingForScore(0, 35, 65)).toBe('COLD');
    expect(ratingForScore(34.99, 35, 65)).toBe('COLD');
    expect(ratingForScore(35, 35, 65)).toBe('WARM');
    expect(ratingForScore(64.99, 35, 65)).toBe('WARM');
    expect(ratingForScore(65, 35, 65)).toBe('HOT');
    expect(ratingForScore(100, 35, 65)).toBe('HOT');
  });
});

describe('computeLeadScore', () => {
  it('sums points from matching active rules and reports every factor', () => {
    const rules: ScoringRuleLike[] = [
      rule({ id: 'a', points: 25, field: 'source', operator: 'equals', value: 'Referral' }),
      rule({ id: 'b', points: 20, field: 'estimatedBudget', operator: 'greater_than', value: '10000' }),
      rule({ id: 'c', points: 10, field: 'industry', operator: 'equals', value: 'Healthcare' }),
    ];
    const result = computeLeadScore({ source: 'Referral', estimatedBudget: 30000, industry: 'Technology' }, engagement(), rules, 35, 65);
    expect(result.score).toBe(45);
    expect(result.rating).toBe('WARM');
    expect(result.factors).toHaveLength(3);
    expect(result.factors.map((f) => [f.ruleId, f.matched])).toEqual([
      ['a', true],
      ['b', true],
      ['c', false],
    ]);
  });

  it('ignores inactive rules completely', () => {
    const rules: ScoringRuleLike[] = [
      rule({ id: 'a', points: 25 }),
      rule({ id: 'b', points: 50, isActive: false }),
    ];
    const result = computeLeadScore({ source: 'Referral' }, engagement(), rules, 35, 65);
    expect(result.score).toBe(25);
    expect(result.factors.map((f) => f.ruleId)).toEqual(['a']);
  });

  it('clamps negative totals at zero', () => {
    const rules: ScoringRuleLike[] = [rule({ id: 'neg', points: -40 })];
    expect(computeLeadScore({ source: 'Referral' }, engagement(), rules, 35, 65).score).toBe(0);
  });

  it('returns a COLD rating with zero score when no rules match', () => {
    const result = computeLeadScore({ source: 'Cold Call' }, engagement(), [rule({})], 35, 65);
    expect(result).toEqual({ score: 0, rating: 'COLD', factors: [expect.objectContaining({ matched: false })] });
  });

  it('scores the default rule set end-to-end for a hot lead', () => {
    const rules = DEFAULT_SCORING_RULES.map((r, i) => ({ ...r, id: `default-${i}`, isActive: true }));
    const hot = computeLeadScore(
      { source: 'Referral', jobTitle: 'Chief Revenue Officer', industry: 'Software & SaaS', estimatedBudget: 80000 },
      engagement({ emailEngagement: 2, interactions: 3, meetings: 1 }),
      rules,
      35,
      65,
    );
    // 25 (referral) + 25 (chief) + 10 (software) + 20 (>10k) + 25 (>50k) + 10 (email) + 10 (interactions) + 20 (meeting) = 145
    expect(hot.score).toBe(145);
    expect(hot.rating).toBe('HOT');

    const cold = computeLeadScore({ source: 'Cold Call', jobTitle: 'Intern', industry: 'Other', estimatedBudget: null }, engagement(), rules, 35, 65);
    expect(cold.score).toBe(0);
    expect(cold.rating).toBe('COLD');
  });
});
