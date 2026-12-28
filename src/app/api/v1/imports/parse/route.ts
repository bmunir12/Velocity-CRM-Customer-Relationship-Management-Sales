import { protectedRoute, ApiError } from '@/lib/api';
import { parseXlsx } from '@/lib/excel';
import { parseCsv, csvToObjects } from '@/lib/tabular';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

/**
 * Parse an uploaded data file (CSV or XLSX) into rows for the import wizard.
 * CSV can be parsed on the client too; XLSX needs the server parser.
 */
export const POST = protectedRoute(
  async (req, ctx) => {
    if (!ctx.permissions.has('leads.import') && !ctx.permissions.has('contacts.import') && !ctx.permissions.has('companies.import') && !ctx.permissions.has('deals.import') && !ctx.permissions.has('products.import')) {
      throw new ApiError(403, 'You do not have permission to import data.');
    }
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new ApiError(400, 'Upload must be sent as multipart form data.');
    }
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(422, 'Choose a CSV or XLSX file to import.');
    if (file.size === 0) throw new ApiError(422, 'The uploaded file is empty.');
    if (file.size > MAX_FILE_BYTES) throw new ApiError(422, 'The file is too large. Imports are limited to 5 MB (2,000 rows).');
    const name = file.name.toLowerCase();
    let rows: Array<Record<string, string>>;
    if (name.endsWith('.xlsx')) {
      const buffer = Buffer.from(await file.arrayBuffer());
      try {
        rows = await parseXlsx(buffer);
      } catch {
        throw new ApiError(422, 'We could not read that spreadsheet. Make sure it is a valid .xlsx file.');
      }
    } else if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')) {
      const text = (await file.text()).replace(/^\uFEFF/, '');
      const delimiter = name.endsWith('.tsv') ? '\t' : ',';
      const matrix = parseCsv(delimiter === '\t' ? text.replace(/\t/g, ',') : text);
      rows = csvToObjects(matrix);
    } else {
      throw new ApiError(422, 'Unsupported file type. Upload a .csv or .xlsx file.');
    }
    rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''));
    if (rows.length === 0) throw new ApiError(422, 'No data rows were found in the file.');
    if (rows.length > 2000) throw new ApiError(422, `This file has ${rows.length.toLocaleString()} rows. Imports are limited to 2,000 rows per file — split it into smaller files.`);
    const headers = Object.keys(rows[0] ?? {});
    return { headers, rows, rowCount: rows.length };
  },
);
