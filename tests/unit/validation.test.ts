import { describe, it, expect } from 'vitest';
import {
  automationSchema,
  bulkActionSchema,
  convertLeadSchema,
  customFieldSchema,
  dealSchema,
  importRequestSchema,
  leadSchema,
  lookupSchema,
  quoteSchema,
  registerSchema,
  stageChangeSchema,
  tagSchema,
  taskSchema,
} from '@/lib/validation';

describe('leadSchema', () => {
  it('accepts a minimal lead and normalises empty optional fields to null', () => {
    const parsed = leadSchema.parse({ firstName: '  Ada ', lastName: 'Lovelace', email: '', phone: '   ', estimatedBudget: '' });
    expect(parsed.firstName).toBe('Ada');
    expect(parsed.email).toBeNull();
    expect(parsed.phone).toBeNull();
    expect(parsed.estimatedBudget).toBeNull();
  });

  it('coerces numeric strings for estimatedBudget', () => {
    expect(leadSchema.parse({ firstName: 'A', lastName: 'B', estimatedBudget: '25000' }).estimatedBudget).toBe(25000);
  });

  it('reports field-level errors for missing names and invalid email', () => {
    const result = leadSchema.safeParse({ firstName: '   ', lastName: '', email: 'not-an-email' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message]));
      expect(fields.firstName).toMatch(/required/i);
      expect(fields.lastName).toMatch(/required/i);
      expect(fields.email).toMatch(/valid email/i);
    }
  });
});

describe('registerSchema', () => {
  const base = { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', organizationName: 'Analytical Engines', password: 'Velocity#2026' };

  it('accepts a valid registration', () => {
    expect(registerSchema.safeParse(base).success).toBe(true);
  });

  it('enforces the password policy (min 8 chars and a number)', () => {
    expect(registerSchema.safeParse({ ...base, password: 'short1' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: 'no-digits-here' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: 'a'.repeat(129) + '1' }).success).toBe(false);
  });

  it('requires an organization name and a 3-letter currency when provided', () => {
    expect(registerSchema.safeParse({ ...base, organizationName: '' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, currency: 'US' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, currency: 'USD' }).success).toBe(true);
  });
});

describe('dealSchema and stageChangeSchema', () => {
  it('defaults value to zero and validates value bounds on stage changes', () => {
    expect(dealSchema.parse({ name: 'Acme renewal' }).value).toBe(0);
    expect(dealSchema.safeParse({ name: 'Acme renewal', value: -5 }).success).toBe(false);
    expect(dealSchema.safeParse({ name: '', value: 10 }).success).toBe(false);
  });

  it('requires a stage id on stage changes and allows a negative value adjustment only as a number', () => {
    expect(stageChangeSchema.safeParse({ stageId: 'stage-1', value: 12000 }).success).toBe(true);
    expect(stageChangeSchema.safeParse({ stageId: 'stage-1', value: 'abc' }).success).toBe(false);
    expect(stageChangeSchema.safeParse({ note: 'missing stage' }).success).toBe(false);
  });
});

describe('quoteSchema', () => {
  it('requires at least one line item and enforces numeric bounds', () => {
    const item = { name: 'CRM seat', quantity: 2, unitPrice: 100 };
    expect(quoteSchema.safeParse({ title: 'Q1 proposal', items: [item] }).success).toBe(true);
    expect(quoteSchema.safeParse({ title: 'Q1 proposal', items: [] }).success).toBe(false);
    expect(quoteSchema.safeParse({ title: 'Q1 proposal', items: [{ ...item, discountPercent: 150 }] }).success).toBe(false);
    expect(quoteSchema.safeParse({ title: 'Q1 proposal', items: [{ ...item, quantity: 0 }] }).success).toBe(false);
  });
});

describe('automationSchema', () => {
  const action = { type: 'create_task', title: 'Follow up', dueInDays: 2 };

  it('accepts an automation with a trigger, no conditions and one action', () => {
    const parsed = automationSchema.parse({ name: 'Follow up', triggerType: 'lead.created', actions: [action] });
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.conditions).toBeUndefined();
    // When conditions are supplied the logic defaults to AND.
    expect(automationSchema.parse({ name: 'C', triggerType: 'lead.created', conditions: { rules: [] }, actions: [action] }).conditions?.logic).toBe('AND');
  });

  it('rejects unknown action types and empty action lists', () => {
    expect(automationSchema.safeParse({ name: 'X', triggerType: 'lead.created', actions: [] }).success).toBe(false);
    expect(automationSchema.safeParse({ name: 'X', triggerType: 'lead.created', actions: [{ type: 'launch_rocket' }] }).success).toBe(false);
  });

  it('coerces condition values to strings and enforces the supported operators', () => {
    const parsed = automationSchema.parse({
      name: 'Big deals',
      triggerType: 'deal.created',
      conditions: { logic: 'OR', rules: [{ field: 'value', operator: 'greater_than', value: 50000 }] },
      actions: [action],
    });
    expect(parsed.conditions?.rules[0].value).toBe('50000');
    const bad = automationSchema.safeParse({
      name: 'Bad',
      triggerType: 'deal.created',
      conditions: { logic: 'AND', rules: [{ field: 'value', operator: 'roughly', value: '1' }] },
      actions: [action],
    });
    expect(bad.success).toBe(false);
  });
});

describe('smaller schemas', () => {
  it('customFieldSchema validates keys, types and dropdown options', () => {
    expect(customFieldSchema.safeParse({ module: 'LEAD', name: 'budget_tier', label: 'Budget tier', fieldType: 'DROPDOWN', options: ['A', 'B'] }).success).toBe(true);
    expect(customFieldSchema.safeParse({ module: 'LEAD', name: 'Budget Tier', label: 'Budget tier', fieldType: 'TEXT' }).success).toBe(false);
    expect(customFieldSchema.safeParse({ module: 'LEAD', name: '1st', label: 'Bad', fieldType: 'TEXT' }).success).toBe(false);
    expect(customFieldSchema.safeParse({ module: 'LEAD', name: 'tier', label: '', fieldType: 'DROPDOWN', options: ['A'] }).success).toBe(false);
    expect(customFieldSchema.safeParse({ module: 'UNKNOWN', name: 'tier', label: 'Tier', fieldType: 'TEXT' }).success).toBe(false);
  });

  it('tagSchema and lookupSchema validate colour hex codes', () => {
    expect(tagSchema.safeParse({ name: 'Priority', color: '#7657F6' }).success).toBe(true);
    expect(tagSchema.safeParse({ name: 'Priority', color: 'violet' }).success).toBe(false);
    expect(lookupSchema.safeParse({ type: 'LEAD_SOURCE', name: 'Podcast', color: '#22D3EE' }).success).toBe(true);
    expect(lookupSchema.safeParse({ type: 'LEAD_SOURCE', name: '   ' }).success).toBe(false);
    expect(lookupSchema.safeParse({ type: 'LEAD_SOURCE', name: 'Podcast', color: '#XYZ' }).success).toBe(false);
  });

  it('bulkActionSchema requires ids and a valid action', () => {
    expect(bulkActionSchema.safeParse({ ids: ['a'], action: 'delete' }).success).toBe(true);
    expect(bulkActionSchema.safeParse({ ids: [], action: 'delete' }).success).toBe(false);
    expect(bulkActionSchema.safeParse({ ids: ['a'], action: 'archive' }).success).toBe(false);
  });

  it('convertLeadSchema accepts an empty payload and optional deal fields', () => {
    expect(convertLeadSchema.parse({})).toEqual({});
    const parsed = convertLeadSchema.parse({ createDeal: true, dealName: 'New deal', dealValue: '15000', expectedCloseDate: '2026-06-30' });
    expect(parsed.dealValue).toBe(15000);
    expect(parsed.expectedCloseDate).toBeInstanceOf(Date);
  });

  it('importRequestSchema validates module, mode and row limits', () => {
    expect(importRequestSchema.safeParse({ module: 'leads', mode: 'validate', rows: [{ a: '1' }] }).success).toBe(true);
    expect(importRequestSchema.safeParse({ module: 'leads', mode: 'dry-run', rows: [] }).success).toBe(false);
    expect(importRequestSchema.safeParse({ module: 'unknown', mode: 'commit', rows: [] }).success).toBe(false);
    expect(importRequestSchema.safeParse({ module: 'leads', mode: 'commit', rows: [], duplicateStrategy: 'overwrite' }).success).toBe(false);
  });

  it('taskSchema supports recurrence fields', () => {
    const parsed = taskSchema.parse({ title: 'Weekly pipeline review', status: 'IN_PROGRESS', priority: 'HIGH', dueDate: '2026-04-01', recurrence: 'WEEKLY' });
    expect(parsed.recurrence).toBe('WEEKLY');
    expect(parsed.dueDate).toBeInstanceOf(Date);
    expect(taskSchema.safeParse({ title: 'Bad recurrence', recurrence: 'HOURLY' }).success).toBe(false);
  });
});
