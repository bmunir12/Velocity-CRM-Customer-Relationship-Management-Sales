import 'server-only';
import PDFDocument from 'pdfkit';

// Midnight Pulse colours used across PDF documents
const NAVY = '#10172A';
const VIOLET = '#7657F6';
const INDIGO = '#5145CD';
const SLATE = '#334155';
const MUTED = '#64748B';
const BORDER = '#E5EAF2';
const SOFT = '#F5F7FC';

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function color(doc: PDFKit.PDFDocument, hex: string) {
  doc.fillColor(hex);
}

export interface QuotePdfInput {
  quoteNumber: string;
  title: string;
  status: string;
  currency: string;
  issueDate: Date;
  validUntil: Date | null;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  terms: string | null;
  notes: string | null;
  organization: { name: string; email?: string | null; phone?: string | null; website?: string | null; addressLine1?: string | null; city?: string | null; state?: string | null; country?: string | null; postalCode?: string | null };
  customer: { name: string; company?: string | null; email?: string | null; phone?: string | null; address?: string | null };
  items: Array<{ name: string; description?: string | null; quantity: number; unitPrice: number; discountPercent: number; taxRate: number; lineTotal: number }>;
}

function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function fmtDate(d: Date | null): string {
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d);
}

function collect(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

/** Render a polished quotation PDF using real stored line items and totals. */
export function generateQuotePdf(q: QuotePdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Quotation ${q.quoteNumber}`, Author: q.organization.name, Creator: 'Velocity CRM' } });
  const done = collect(doc);
  const pageWidth = doc.page.width - 96;

  // Header band
  doc.rect(0, 0, doc.page.width, 118).fill(NAVY);
  doc.rect(0, 112, doc.page.width, 6).fill(VIOLET);
  color(doc, '#FFFFFF');
  doc.font('Helvetica-Bold').fontSize(22).text(q.organization.name, 48, 40, { width: 320, lineBreak: false, ellipsis: true });
  color(doc, '#C7D2FE');
  doc.font('Helvetica').fontSize(9).text('QUOTATION', 48, 70, { characterSpacing: 2 });
  doc.font('Helvetica-Bold').fontSize(18).text(q.quoteNumber, 360, 42, { width: pageWidth - 312, align: 'right' });
  color(doc, '#E2E8F0');
  doc.font('Helvetica').fontSize(9).text(`Issued ${fmtDate(q.issueDate)}  ·  Valid until ${fmtDate(q.validUntil)}  ·  ${q.status}`, 300, 70, { width: pageWidth - 252, align: 'right' });

  // From / To
  let y = 150;
  color(doc, MUTED);
  doc.font('Helvetica-Bold').fontSize(8).text('FROM', 48, y, { characterSpacing: 1 });
  doc.text('BILL TO', 320, y, { characterSpacing: 1 });
  y += 16;
  color(doc, NAVY);
  doc.font('Helvetica-Bold').fontSize(11).text(q.organization.name, 48, y, { width: 250, ellipsis: true });
  const orgLines = [q.organization.addressLine1, [q.organization.city, q.organization.state, q.organization.postalCode].filter(Boolean).join(', '), q.organization.country, q.organization.email, q.organization.phone, q.organization.website].filter(Boolean) as string[];
  color(doc, SLATE);
  doc.font('Helvetica').fontSize(9);
  let oy = y + 16;
  for (const line of orgLines) {
    doc.text(line, 48, oy, { width: 250 });
    oy += 13;
  }
  doc.font('Helvetica-Bold').fontSize(11).text(q.customer.name, 320, y, { width: 230, ellipsis: true });
  const custLines = [q.customer.company, q.customer.email, q.customer.phone, q.customer.address].filter(Boolean) as string[];
  doc.font('Helvetica').fontSize(9);
  let cy = y + 16;
  for (const line of custLines) {
    doc.text(line, 320, cy, { width: 230 });
    cy += 13;
  }

  y = Math.max(oy, cy) + 22;

  // Title
  color(doc, NAVY);
  doc.font('Helvetica-Bold').fontSize(15).text(q.title, 48, y, { width: pageWidth });
  y += 28;

  // Items table
  const cols = { idx: 48, desc: 72, qty: 330, price: 380, disc: 435, tax: 478, total: 520 };
  const right = 547;
  doc.rect(48, y, pageWidth, 24).fill(SOFT);
  color(doc, MUTED);
  doc.font('Helvetica-Bold').fontSize(8);
  doc.text('#', cols.idx, y + 8, { width: 20 });
  doc.text('DESCRIPTION', cols.desc, y + 8, { width: 250 });
  doc.text('QTY', cols.qty, y + 8, { width: 44, align: 'right' });
  doc.text('UNIT PRICE', cols.price, y + 8, { width: 50, align: 'right' });
  doc.text('DISC', cols.disc, y + 8, { width: 38, align: 'right' });
  doc.text('TAX', cols.tax, y + 8, { width: 36, align: 'right' });
  doc.text('TOTAL', cols.total, y + 8, { width: right - cols.total, align: 'right' });
  y += 32;

  q.items.forEach((item) => {
    const descLines = doc.font('Helvetica').fontSize(9).heightOfString(item.name, { width: 245 });
    let rowH = descLines;
    if (item.description) rowH += doc.font('Helvetica').fontSize(8).heightOfString(item.description, { width: 245 }) + 3;
    if (y + rowH + 16 > doc.page.height - 80) {
      doc.addPage();
      y = 60;
    }
    color(doc, NAVY);
    doc.font('Helvetica-Bold').fontSize(9).text(item.name, cols.desc, y, { width: 245 });
    let ty = y + descLines + 2;
    if (item.description) {
      color(doc, MUTED);
      doc.font('Helvetica').fontSize(8).text(item.description, cols.desc, ty, { width: 245 });
      ty += doc.heightOfString(item.description, { width: 245 }) + 2;
    }
    color(doc, SLATE);
    doc.font('Helvetica').fontSize(9);
    const top = y;
    doc.text(String(item.quantity), cols.qty, top, { width: 44, align: 'right' });
    doc.text(money(item.unitPrice, q.currency), cols.price, top, { width: 50, align: 'right' });
    doc.text(`${item.discountPercent}%`, cols.disc, top, { width: 38, align: 'right' });
    doc.text(`${item.taxRate}%`, cols.tax, top, { width: 36, align: 'right' });
    color(doc, NAVY);
    doc.font('Helvetica-Bold').text(money(item.lineTotal, q.currency), cols.total, top, { width: right - cols.total, align: 'right' });
    y = Math.max(ty, top + 12) + 8;
    doc.moveTo(48, y - 4).lineTo(547, y - 4).lineWidth(0.5).strokeColor(BORDER).stroke();
  });

  // Totals block
  y += 10;
  if (y > doc.page.height - 190) {
    doc.addPage();
    y = 60;
  }
  const totalsX = 350;
  const labelW = 100;
  const valueW = 97;
  const rows: Array<[string, string, boolean]> = [
    ['Subtotal', money(q.subtotal, q.currency), false],
    ['Discount', `-${money(q.discountTotal, q.currency)}`, false],
    ['Tax', money(q.taxTotal, q.currency), false],
  ];
  color(doc, SLATE);
  doc.font('Helvetica').fontSize(9);
  for (const [label, value] of rows) {
    doc.text(label, totalsX, y, { width: labelW });
    doc.text(value, totalsX + labelW, y, { width: valueW, align: 'right' });
    y += 16;
  }
  doc.roundedRect(totalsX - 10, y + 2, labelW + valueW + 20, 32, 6).fill(VIOLET);
  color(doc, '#FFFFFF');
  doc.font('Helvetica-Bold').fontSize(10).text('Total', totalsX, y + 12, { width: labelW });
  doc.fontSize(12).text(money(q.grandTotal, q.currency), totalsX + labelW, y + 11, { width: valueW, align: 'right' });
  y += 50;

  // Terms & notes
  const blocks: Array<[string, string | null]> = [['Terms & Conditions', q.terms], ['Notes', q.notes]];
  for (const [label, body] of blocks) {
    if (!body) continue;
    if (y > doc.page.height - 110) {
      doc.addPage();
      y = 60;
    }
    color(doc, NAVY);
    doc.font('Helvetica-Bold').fontSize(9).text(label, 48, y);
    y += 14;
    color(doc, SLATE);
    doc.font('Helvetica').fontSize(8.5).text(body, 48, y, { width: 300 });
    y += doc.heightOfString(body, { width: 300 }) + 14;
  }

  // Footer
  const footerY = doc.page.height - 44;
  doc.moveTo(48, footerY - 8).lineTo(547, footerY - 8).lineWidth(0.5).strokeColor(BORDER).stroke();
  color(doc, MUTED);
  doc.font('Helvetica').fontSize(8).text(`${q.organization.name} · Quotation ${q.quoteNumber}`, 48, footerY, { width: 300, lineBreak: false });
  doc.text('Generated by Velocity CRM', 350, footerY, { width: 197, align: 'right', lineBreak: false });

  doc.end();
  return done;
}

export interface ReportPdfInput {
  title: string;
  organizationName: string;
  periodLabel: string;
  generatedAt: Date;
  summary: Array<{ label: string; value: string }>;
  sections: Array<{ title: string; columns: string[]; rows: string[][]; note?: string }>;
}

/** Render a report PDF with KPI summary cards and tabular sections. */
export function generateReportPdf(input: ReportPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: input.title, Author: input.organizationName, Creator: 'Velocity CRM' } });
  const done = collect(doc);
  const pageWidth = doc.page.width - 96;

  doc.rect(0, 0, doc.page.width, 104).fill(NAVY);
  doc.rect(0, 98, doc.page.width, 6).fill(VIOLET);
  color(doc, '#FFFFFF');
  doc.font('Helvetica-Bold').fontSize(20).text(input.title, 48, 34, { width: pageWidth });
  color(doc, '#C7D2FE');
  doc.font('Helvetica').fontSize(9).text(`${input.organizationName}  ·  ${input.periodLabel}  ·  Generated ${fmtDate(input.generatedAt)}`, 48, 66, { width: pageWidth });

  let y = 128;
  // Summary cards
  const perRow = Math.min(4, Math.max(1, input.summary.length));
  const cardW = (pageWidth - (perRow - 1) * 10) / perRow;
  const cardH = 56;
  input.summary.forEach((s, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    if (row > 0 && col === 0) y += cardH + 10;
    if (y + cardH > doc.page.height - 70) {
      doc.addPage();
      y = 60;
    }
    const x = 48 + col * (cardW + 10);
    doc.roundedRect(x, y, cardW, cardH, 8).fill(SOFT);
    color(doc, MUTED);
    doc.font('Helvetica').fontSize(7.5).text(s.label.toUpperCase(), x + 10, y + 10, { width: cardW - 20, characterSpacing: 0.6, ellipsis: true });
    color(doc, NAVY);
    doc.font('Helvetica-Bold').fontSize(14).text(s.value, x + 10, y + 26, { width: cardW - 20, ellipsis: true });
  });
  y += cardH + 26;

  for (const section of input.sections) {
    if (y + 70 > doc.page.height - 60) {
      doc.addPage();
      y = 60;
    }
    color(doc, NAVY);
    doc.font('Helvetica-Bold').fontSize(12).text(section.title, 48, y, { width: pageWidth });
    y += 20;
    if (section.note) {
      color(doc, MUTED);
      doc.font('Helvetica').fontSize(8).text(section.note, 48, y, { width: pageWidth });
      y += 14;
    }
    const weights = section.columns.map((_, i) => (i === 0 ? 2.2 : 1));
    const totalW = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / totalW) * pageWidth);
    const drawHeader = () => {
      doc.rect(48, y, pageWidth, 22).fill('#EEF2FF');
      color(doc, INDIGO);
      doc.font('Helvetica-Bold').fontSize(8);
      let x = 54;
      section.columns.forEach((c, i) => {
        doc.text(c.toUpperCase(), x, y + 7, { width: widths[i] - 8, align: i === 0 ? 'left' : 'right', lineBreak: false, ellipsis: true });
        x += widths[i];
      });
      y += 26;
    };
    drawHeader();
    if (section.rows.length === 0) {
      color(doc, MUTED);
      doc.font('Helvetica-Oblique').fontSize(9).text('No data for the selected period.', 54, y);
      y += 24;
      continue;
    }
    const maxRows = 80;
    const rows = section.rows.slice(0, maxRows);
    for (const row of rows) {
      if (y + 20 > doc.page.height - 56) {
        doc.addPage();
        y = 60;
        drawHeader();
      }
      color(doc, SLATE);
      doc.font('Helvetica').fontSize(8.5);
      let x = 54;
      row.forEach((cell, i) => {
        doc.text(String(cell ?? ''), x, y, { width: widths[i] - 8, align: i === 0 ? 'left' : 'right', lineBreak: false, ellipsis: true });
        x += widths[i];
      });
      y += 17;
      doc.moveTo(48, y - 4).lineTo(48 + pageWidth, y - 4).lineWidth(0.4).strokeColor(BORDER).stroke();
    }
    if (section.rows.length > maxRows) {
      color(doc, MUTED);
      doc.font('Helvetica-Oblique').fontSize(8).text(`Showing the first ${maxRows} of ${section.rows.length} rows. Export to XLSX/CSV for the complete dataset.`, 48, y + 2);
      y += 18;
    }
    y += 16;
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const footerY = doc.page.height - 36;
    doc.moveTo(48, footerY - 8).lineTo(547, footerY - 8).lineWidth(0.5).strokeColor(BORDER).stroke();
    color(doc, MUTED);
    doc.font('Helvetica').fontSize(7.5).text(`Velocity CRM · ${input.title}`, 48, footerY, { width: 300, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, 400, footerY, { width: 147, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

export { hexToRgb, color as pdfColor };
