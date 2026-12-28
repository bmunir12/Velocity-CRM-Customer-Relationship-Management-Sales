/** CSV / table helpers shared by imports, exports and the UI. Client-safe. */

export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'object' ? (value instanceof Date ? value.toISOString() : JSON.stringify(value)) : String(value);
  // Guard against spreadsheet formula injection in exported files.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(columns: Array<{ key: string; label: string }>, rows: Array<Record<string, unknown>>): string {
  const header = columns.map((c) => csvEscape(c.label)).join(',');
  const lines = rows.map((row) => columns.map((c) => csvEscape(row[c.key])).join(','));
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`;
}

/** RFC-4180 tolerant CSV parser (handles quotes, embedded commas/newlines and a BOM). */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

/** Convert a CSV matrix into row objects keyed by the header names. */
export function csvToObjects(matrix: string[][]): Array<Record<string, string>> {
  if (matrix.length === 0) return [];
  const headers = matrix[0].map((h) => h.trim());
  return matrix.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = (cells[i] ?? '').trim();
    });
    return obj;
  });
}

export function matrixToObjects(matrix: unknown[][]): Array<Record<string, string>> {
  if (matrix.length === 0) return [];
  const headers = matrix[0].map((h) => String(h ?? '').trim());
  const out: Array<Record<string, string>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r];
    if (!cells || cells.every((c) => c === null || c === undefined || String(c).trim() === '')) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (!h) return;
      const v = cells[i];
      if (v instanceof Date) obj[h] = v.toISOString().slice(0, 10);
      else obj[h] = v === null || v === undefined ? '' : String(v).trim();
    });
    out.push(obj);
  }
  return out;
}

export function parseDateLoose(value: string | null | undefined): Date | null {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  // Excel serial numbers
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const serial = Number(v);
    const ms = Math.round((serial - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseNumberLoose(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).replace(/[^0-9.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function fileToBase64(buffer: Buffer | Uint8Array): string {
  return Buffer.from(buffer).toString('base64');
}
