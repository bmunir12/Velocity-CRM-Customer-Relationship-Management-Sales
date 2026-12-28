/** Pure quotation math shared by the server, the PDF renderer and the client editor. */

export interface QuoteLineInput {
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  taxRate?: number | null;
}

export interface QuoteLineTotals {
  gross: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface QuoteTotals {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  lines: QuoteLineTotals[];
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  // Normalise binary floating point noise (e.g. 49.974999999999994 → 49.975) before rounding to cents.
  return Math.round(Number((value * 100).toPrecision(12))) / 100;
}

export function computeLineTotals(line: QuoteLineInput): QuoteLineTotals {
  const quantity = Number.isFinite(line.quantity) ? line.quantity : 0;
  const unitPrice = Number.isFinite(line.unitPrice) ? line.unitPrice : 0;
  const discountPercent = Math.min(100, Math.max(0, Number(line.discountPercent) || 0));
  const taxRate = Math.min(100, Math.max(0, Number(line.taxRate) || 0));
  const gross = quantity * unitPrice;
  const discountAmount = gross * (discountPercent / 100);
  const taxableAmount = gross - discountAmount;
  const taxAmount = taxableAmount * (taxRate / 100);
  const lineTotal = taxableAmount + taxAmount;
  return {
    gross: roundMoney(gross),
    discountAmount: roundMoney(discountAmount),
    taxableAmount: roundMoney(taxableAmount),
    taxAmount: roundMoney(taxAmount),
    lineTotal: roundMoney(lineTotal),
  };
}

export function calculateQuoteTotals(items: QuoteLineInput[]): QuoteTotals {
  const lines = items.map(computeLineTotals);
  const subtotal = roundMoney(lines.reduce((s, l) => s + l.gross, 0));
  const discountTotal = roundMoney(lines.reduce((s, l) => s + l.discountAmount, 0));
  const taxTotal = roundMoney(lines.reduce((s, l) => s + l.taxAmount, 0));
  const grandTotal = roundMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  return { subtotal, discountTotal, taxTotal, grandTotal, lines };
}
