import { describe, it, expect } from 'vitest';
import { matchConditionRule, matchConditions, mergeTemplate, plainTextToHtml, type AutomationConditions } from '@/lib/automation';

type RuleOperator = AutomationConditions['rules'][number]['operator'];

const rule = (field: string, operator: string, value: string) => ({ field, operator: operator as RuleOperator, value });

describe('matchConditionRule', () => {
  const record = {
    status: 'Qualified',
    source: 'Website',
    companyName: 'Acme Corp',
    estimatedBudget: 25000,
    priority: 'HIGH',
    email: '',
    expectedCloseDate: new Date('2026-06-15T00:00:00.000Z'),
  };

  it('evaluates string operators case-insensitively', () => {
    expect(matchConditionRule(rule('status', 'equals', 'qualified'), record)).toBe(true);
    expect(matchConditionRule(rule('status', 'equals', 'New'), record)).toBe(false);
    expect(matchConditionRule(rule('status', 'not_equals', 'New'), record)).toBe(true);
    expect(matchConditionRule(rule('companyName', 'contains', 'acme'), record)).toBe(true);
    expect(matchConditionRule(rule('companyName', 'contains', 'Globex'), record)).toBe(false);
  });

  it('treats missing, null and blank values as empty', () => {
    expect(matchConditionRule(rule('email', 'is_empty', ''), record)).toBe(true);
    expect(matchConditionRule(rule('missingField', 'is_empty', ''), record)).toBe(true);
    expect(matchConditionRule(rule('companyName', 'is_empty', ''), record)).toBe(false);
    expect(matchConditionRule(rule('missingField', 'equals', ''), record)).toBe(false);
    expect(matchConditionRule(rule('email', 'equals', ''), record)).toBe(false);
    expect(matchConditionRule(rule('companyName', 'not_empty', ''), record)).toBe(true);
    expect(matchConditionRule(rule('email', 'not_empty', ''), record)).toBe(false);
  });

  it('compares numbers', () => {
    expect(matchConditionRule(rule('estimatedBudget', 'greater_than', '20000'), record)).toBe(true);
    expect(matchConditionRule(rule('estimatedBudget', 'greater_than', '25000'), record)).toBe(false);
    expect(matchConditionRule(rule('estimatedBudget', 'less_than', '30000'), record)).toBe(true);
    expect(matchConditionRule(rule('estimatedBudget', 'less_than', 'abc'), record)).toBe(false);
    expect(matchConditionRule(rule('email', 'greater_than', '0'), record)).toBe(false);
  });

  it('compares dates for date_before and date_after', () => {
    expect(matchConditionRule(rule('expectedCloseDate', 'date_before', '2026-07-01'), record)).toBe(true);
    expect(matchConditionRule(rule('expectedCloseDate', 'date_before', '2026-06-01'), record)).toBe(false);
    expect(matchConditionRule(rule('expectedCloseDate', 'date_after', '2026-06-01'), record)).toBe(true);
    expect(matchConditionRule(rule('expectedCloseDate', 'date_after', '2026-07-01'), record)).toBe(false);
    expect(matchConditionRule(rule('missingField', 'date_after', '2026-01-01'), record)).toBe(false);
    expect(matchConditionRule(rule('expectedCloseDate', 'date_after', 'not-a-date'), record)).toBe(false);
  });

  it('returns false for unknown operators', () => {
    expect(matchConditionRule(rule('status', 'matches_regex', '.*'), record)).toBe(false);
  });
});

describe('matchConditions', () => {
  const record = { status: 'Qualified', estimatedBudget: 25000, source: 'Website' };

  it('passes when there are no conditions', () => {
    expect(matchConditions(null, record)).toBe(true);
    expect(matchConditions(undefined, record)).toBe(true);
    expect(matchConditions({ logic: 'AND', rules: [] }, record)).toBe(true);
  });

  it('requires every rule for AND', () => {
    const conditions = {
      logic: 'AND' as const,
      rules: [rule('status', 'equals', 'Qualified'), rule('estimatedBudget', 'greater_than', '10000')],
    };
    expect(matchConditions(conditions, record)).toBe(true);
    expect(matchConditions({ ...conditions, rules: [...conditions.rules, rule('source', 'equals', 'Referral')] }, record)).toBe(false);
  });

  it('requires any rule for OR', () => {
    const conditions = {
      logic: 'OR' as const,
      rules: [rule('status', 'equals', 'New'), rule('source', 'equals', 'Website')],
    };
    expect(matchConditions(conditions, record)).toBe(true);
    expect(matchConditions({ ...conditions, rules: [rule('status', 'equals', 'New'), rule('source', 'equals', 'Referral')] }, record)).toBe(false);
  });
});

describe('mergeTemplate', () => {
  it('replaces known placeholders and tolerates whitespace inside the braces', () => {
    expect(mergeTemplate('Hi {{firstName}} from {{ company }}!', { firstName: 'Ada', company: 'Acme' })).toBe('Hi Ada from Acme!');
    expect(mergeTemplate('{{name}} — {{name}}', { name: 'Repeat' })).toBe('Repeat — Repeat');
  });

  it('replaces unknown placeholders with an empty string', () => {
    expect(mergeTemplate('Hello {{missing}}!', {})).toBe('Hello !');
    expect(mergeTemplate('', { a: 'b' })).toBe('');
    expect(mergeTemplate(undefined as unknown as string, { a: 'b' })).toBe('');
  });
});

describe('plainTextToHtml', () => {
  it('escapes HTML and converts newlines to line breaks', () => {
    const html = plainTextToHtml('<b>Hi</b> & "welcome"\nSecond line');
    expect(html).toContain('&lt;b&gt;Hi&lt;/b&gt; &amp; &quot;welcome&quot;');
    expect(html).toContain('<br />Second line');
    expect(html).not.toContain('<b>');
  });
});
