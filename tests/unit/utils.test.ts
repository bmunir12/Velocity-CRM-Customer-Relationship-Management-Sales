import { describe, it, expect } from 'vitest';
import {
  addDays,
  cn,
  daysBetween,
  formatCompact,
  formatCurrency,
  formatNumber,
  formatPercent,
  fullName,
  initials,
  isoDate,
  ordinal,
  parseJson,
  pluralize,
  readableTextColor,
  round2,
  safeNumber,
  slugify,
  startOfWeekMonday,
  titleCase,
  toDate,
  toDateInput,
  toDateTimeLocal,
  truncate,
} from '@/lib/utils';

describe('cn', () => {
  it('merges conditional classes and resolves Tailwind conflicts (last wins)', () => {
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
    expect(cn('text-fg', false && 'hidden', undefined, ['font-semibold'])).toBe('text-fg font-semibold');
    expect(cn('bg-surface', null, { 'border-border': true, hidden: false })).toBe('bg-surface border-border');
  });
});

describe('numbers & currency', () => {
  it('safeNumber falls back for empty or non-numeric input', () => {
    expect(safeNumber('12.5')).toBe(12.5);
    expect(safeNumber('')).toBe(0);
    expect(safeNumber(null, 7)).toBe(7);
    expect(safeNumber('abc', -1)).toBe(-1);
    expect(safeNumber(Number.NaN, 3)).toBe(3);
  });

  it('round2 rounds to cents', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(-1.005)).toBe(-1);
  });

  it('formatCurrency renders USD amounts and handles missing values', () => {
    expect(formatCurrency(1234.5, 'USD')).toBe('$1,234.50');
    expect(formatCurrency(0, 'USD')).toBe('$0.00');
    expect(formatCurrency(null)).toBe('—');
    expect(formatCurrency(undefined)).toBe('—');
    expect(formatCurrency(Number.NaN)).toBe('—');
  });

  it('formatCurrency supports compact notation and other currencies', () => {
    expect(formatCurrency(1234567, 'USD', true)).toBe('$1.2M');
    expect(formatCurrency(12500, 'EUR', true)).toBe('€12.5K');
    expect(formatCurrency(999.5, 'GBP')).toBe('£999.50');
  });

  it('formatNumber, formatCompact and formatPercent', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(12.345, 2)).toBe('12.35');
    expect(formatNumber(null)).toBe('—');
    expect(formatCompact(15000)).toBe('15K');
    expect(formatCompact(null)).toBe('—');
    expect(formatPercent(12.345)).toBe('12.3%');
    expect(formatPercent(12.345, 2)).toBe('12.35%');
    expect(formatPercent(Number.NaN)).toBe('—');
  });
});

describe('text helpers', () => {
  it('initials and fullName', () => {
    expect(initials('ada', 'lovelace')).toBe('AL');
    expect(initials(' ada ', '')).toBe('A');
    expect(initials('', '')).toBe('?');
    expect(initials(null, undefined)).toBe('?');
    expect(fullName('Ada', 'Lovelace')).toBe('Ada Lovelace');
    expect(fullName('Ada')).toBe('Ada');
    expect(fullName('', '')).toBe('Unnamed');
  });

  it('slugify normalises accents, punctuation and length', () => {
    expect(slugify('Acme, Inc. & Co.')).toBe('acme-inc-co');
    expect(slugify('  Café Déjà Vu  ')).toBe('cafe-deja-vu');
    expect(slugify('---')).toBe('');
    expect(slugify('a'.repeat(80))).toHaveLength(48);
  });

  it('titleCase converts snake_case, kebab-case and lowerCamel-ish words', () => {
    expect(titleCase('NOT_STARTED')).toBe('NOT STARTED');
    expect(titleCase('meeting_scheduled')).toBe('Meeting Scheduled');
    expect(titleCase('follow-up')).toBe('Follow Up');
  });

  it('truncate keeps short strings and adds an ellipsis to long ones', () => {
    expect(truncate('hello', 10)).toBe('hello');
    expect(truncate('hello world', 8)).toBe('hello w…');
    expect(truncate('hello world', 8)).toHaveLength(8);
  });

  it('ordinal handles teens and suffix cycles', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th',
    ]);
  });

  it('pluralize formats counts with singular/plural nouns', () => {
    expect(pluralize(1, 'deal')).toBe('1 deal');
    expect(pluralize(3, 'deal')).toBe('3 deals');
    expect(pluralize(0, 'company', 'companies')).toBe('0 companies');
    expect(pluralize(1234, 'lead')).toBe('1,234 leads');
  });
});

describe('json & colour helpers', () => {
  it('parseJson returns parsed values or the fallback', () => {
    expect(parseJson<{ a: number }>('{"a":1}', { a: 0 })).toEqual({ a: 1 });
    expect(parseJson('not json', { a: 0 })).toEqual({ a: 0 });
    expect(parseJson('', [1])).toEqual([1]);
    expect(parseJson(null, 'x')).toBe('x');
  });

  it('readableTextColor picks dark text on light backgrounds and white on dark ones', () => {
    expect(readableTextColor('#FFFFFF')).toBe('#10172A');
    expect(readableTextColor('#A7F3D0')).toBe('#10172A');
    expect(readableTextColor('#10172A')).toBe('#ffffff');
    expect(readableTextColor('#7657F6')).toBe('#ffffff');
    expect(readableTextColor('not-a-colour')).toBe('#ffffff');
  });
});

describe('dates', () => {
  it('toDate accepts valid dates and rejects invalid input', () => {
    expect(toDate('2026-01-15T00:00:00.000Z')?.toISOString()).toBe('2026-01-15T00:00:00.000Z');
    const d = new Date(2026, 0, 15);
    expect(toDate(d)).toBe(d);
    expect(toDate('')).toBeNull();
    expect(toDate('garbage')).toBeNull();
    expect(toDate(null)).toBeNull();
  });

  it('input helpers format local dates for date and datetime-local fields', () => {
    const d = new Date(2026, 2, 5, 9, 7);
    expect(toDateInput(d)).toBe('2026-03-05');
    expect(toDateTimeLocal(d)).toBe('2026-03-05T09:07');
    expect(toDateInput(null)).toBe('');
    expect(toDateTimeLocal('invalid')).toBe('');
    expect(isoDate(d)).toBe('2026-03-05');
  });

  it('addDays does not mutate its input and handles month boundaries', () => {
    const base = new Date(2026, 0, 30, 12, 0);
    const next = addDays(base, 3);
    expect(next.getDate()).toBe(2);
    expect(next.getMonth()).toBe(1);
    expect(base.getDate()).toBe(30);
  });

  it('daysBetween counts whole days', () => {
    expect(daysBetween(new Date('2026-01-01T00:00:00Z'), new Date('2026-01-11T00:00:00Z'))).toBe(10);
    expect(daysBetween(new Date('2026-01-11T00:00:00Z'), new Date('2026-01-01T00:00:00Z'))).toBe(-10);
  });

  it('startOfWeekMonday returns the Monday at local midnight', () => {
    const wednesday = new Date(2026, 3, 8, 15, 30);
    const monday = startOfWeekMonday(wednesday);
    expect(monday.getDay()).toBe(1);
    expect(monday.getDate()).toBe(6);
    expect(monday.getHours()).toBe(0);
    expect(monday.getMinutes()).toBe(0);
    const sunday = new Date(2026, 3, 12, 23, 59);
    expect(startOfWeekMonday(sunday).getDate()).toBe(6);
  });
});
