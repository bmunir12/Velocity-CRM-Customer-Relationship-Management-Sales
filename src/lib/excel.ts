import 'server-only';
import ExcelJS from 'exceljs';
import { matrixToObjects } from '@/lib/tabular';

export interface SheetSpec {
  name: string;
  columns: Array<{ key: string; label: string; width?: number }>;
  rows: Array<Record<string, unknown>>;
  /** Add a totals row summing numeric columns. */
  totals?: boolean;
}

const HEADER_FILL = 'FF10172A';
const HEADER_TEXT = 'FFFFFFFF';
const ACCENT = 'FF7657F6';

/** Build an .xlsx workbook with styled header rows, zebra striping and optional totals. */
export async function buildWorkbook(sheets: SheetSpec[], meta?: { title?: string; creator?: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta?.creator || 'Velocity CRM';
  wb.created = new Date();
  wb.title = meta?.title || 'Velocity CRM Export';
  for (const spec of sheets) {
    const ws = wb.addWorksheet(spec.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = spec.columns.map((c) => ({ header: c.label, key: c.key, width: c.width ?? Math.min(42, Math.max(14, c.label.length + 4)) }));
    const header = ws.getRow(1);
    header.height = 22;
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: HEADER_TEXT }, name: 'Calibri', size: 11 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });
    spec.rows.forEach((row, i) => {
      const added = ws.addRow(row);
      if (i % 2 === 1) {
        added.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F7FC' } };
        });
      }
    });
    if (spec.totals && spec.rows.length > 0) {
      const totalsRow: Record<string, unknown> = {};
      spec.columns.forEach((c, idx) => {
        if (idx === 0) totalsRow[c.key] = 'Total';
        else {
          const nums = spec.rows.map((r) => r[c.key]).filter((v): v is number => typeof v === 'number');
          if (nums.length === spec.rows.length) totalsRow[c.key] = Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100;
        }
      });
      const row = ws.addRow(totalsRow);
      row.font = { bold: true, color: { argb: 'FF10172A' } };
      row.eachCell((cell) => {
        cell.border = { top: { style: 'thin', color: { argb: ACCENT } } };
      });
    }
    const count = spec.columns.length;
    for (let i = 1; i <= count; i++) {
      const col = ws.getColumn(i);
      col.alignment = { vertical: 'middle' };
      col.eachCell?.((cell, rowNumber) => {
        if (rowNumber > 1 && typeof cell.value === 'number') cell.numFmt = '#,##0.00';
      });
    }
    // Light borders
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      row.eachCell((cell) => {
        cell.border = { ...(cell.border ?? {}), bottom: { style: 'hair', color: { argb: 'FFE5EAF2' } } };
        cell.alignment = { ...(cell.alignment ?? {}), vertical: 'middle' };
      });
    });
  }
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/** Parse the first worksheet of an uploaded .xlsx workbook into row objects keyed by header. */
export async function parseXlsx(buffer: Buffer): Promise<Array<Record<string, string>>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const matrix: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    matrix.push(values);
  });
  return matrixToObjects(matrix);
}
