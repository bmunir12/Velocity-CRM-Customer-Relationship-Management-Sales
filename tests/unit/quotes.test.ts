import { describe, it, expect } from 'vitest';
import { calculateQuoteTotals, computeLineTotals, roundMoney } from '@/lib/quotes';

describe('roundMoney', () => {
  it('rounds to two decimal places without floating point drift', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(10.235)).toBe(10.24);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(1188 * 0.9)).toBe(1069.2);
  });
});

describe('computeLineTotals', () => {
  it('computes gross, discount, tax and line total for a simple line', () => {
    expect(computeLineTotals({ quantity: 10, unitPrice: 100 })).toEqual({
      gross: 1000,
      discountAmount: 0,
      taxableAmount: 1000,
      taxAmount: 0,
      lineTotal: 1000,
    });
  });

  it('applies the discount before tax', () => {
    const line = computeLineTotals({ quantity: 5, unitPrice: 200, discountPercent: 10, taxRate: 8.25 });
    expect(line.gross).toBe(1000);
    expect(line.discountAmount).toBe(100);
    expect(line.taxableAmount).toBe(900);
    expect(line.taxAmount).toBe(74.25);
    expect(line.lineTotal).toBe(974.25);
  });

  it('supports fractional quantities and rounds each component to cents', () => {
    const line = computeLineTotals({ quantity: 2.5, unitPrice: 19.99, discountPercent: 7.5, taxRate: 5 });
    expect(line.gross).toBe(49.98);
    expect(line.discountAmount).toBe(3.75);
    expect(line.taxableAmount).toBe(46.23);
    expect(line.taxAmount).toBe(2.31);
    expect(line.lineTotal).toBe(48.54);
  });

  it('clamps discount and tax percentages to 0–100', () => {
    const over = computeLineTotals({ quantity: 1, unitPrice: 100, discountPercent: 250, taxRate: 300 });
    expect(over.discountAmount).toBe(100);
    expect(over.taxableAmount).toBe(0);
    expect(over.taxAmount).toBe(0);
    expect(over.lineTotal).toBe(0);
    const negative = computeLineTotals({ quantity: 1, unitPrice: 100, discountPercent: -10, taxRate: -5 });
    expect(negative.lineTotal).toBe(100);
  });

  it('treats missing or invalid numbers safely', () => {
    expect(computeLineTotals({ quantity: Number.NaN, unitPrice: 50 }).lineTotal).toBe(0);
    expect(computeLineTotals({ quantity: 2, unitPrice: Number.POSITIVE_INFINITY }).lineTotal).toBe(0);
    expect(computeLineTotals({ quantity: 2, unitPrice: 50, discountPercent: null, taxRate: undefined }).lineTotal).toBe(100);
  });
});

describe('calculateQuoteTotals', () => {
  it('sums the rounded line values into the quote totals', () => {
    const totals = calculateQuoteTotals([
      { quantity: 18, unitPrice: 2388, discountPercent: 10 },
      { quantity: 1, unitPrice: 4500 },
      { quantity: 2, unitPrice: 6000, taxRate: 8.25 },
    ]);
    expect(totals.lines).toHaveLength(3);
    expect(totals.lines[0].lineTotal).toBe(38685.6);
    expect(totals.lines[1].lineTotal).toBe(4500);
    expect(totals.lines[2].lineTotal).toBe(12990);
    expect(totals.subtotal).toBe(59484);
    expect(totals.discountTotal).toBe(4298.4);
    expect(totals.taxTotal).toBe(990);
    expect(totals.grandTotal).toBe(56175.6);
    expect(totals.grandTotal).toBe(roundMoney(totals.lines.reduce((s, l) => s + l.lineTotal, 0)));
    expect(totals.subtotal - totals.discountTotal + totals.taxTotal).toBeCloseTo(totals.grandTotal, 2);
  });

  it('returns zero totals for an empty quote', () => {
    expect(calculateQuoteTotals([])).toEqual({ subtotal: 0, discountTotal: 0, taxTotal: 0, grandTotal: 0, lines: [] });
  });
});
