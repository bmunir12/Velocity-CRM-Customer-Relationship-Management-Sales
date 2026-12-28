import 'server-only';
import type { NextRequest } from 'next/server';
import { readJson, ApiError } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { importRequestSchema } from '@/lib/validation';
import { validateImport, commitImport, type ImportModule } from '@/lib/imports';
import { exportModuleData, type ExportModule } from '@/lib/exports';
import { fileResponse } from '@/lib/route';

/** Shared import endpoint logic: mode=validate previews rows, mode=commit imports them. */
export async function handleImport(req: NextRequest, ctx: AuthContext, module: ImportModule) {
  const input = await readJson(req, importRequestSchema);
  if (input.module !== module) throw new ApiError(422, 'The uploaded module does not match this endpoint.');
  const mapping = Object.fromEntries(Object.entries(input.mapping ?? {}).filter(([, v]) => Boolean(v)));
  if (input.mode === 'validate') {
    const result = await validateImport(ctx, module, input.rows, mapping);
    const { _valid: _v, _duplicateRows: _d, ...safe } = result;
    void _v; void _d;
    return safe;
  }
  const strategy = input.duplicateStrategy ?? 'skip';
  return commitImport(ctx, module, input.rows, mapping, strategy);
}

/** Shared module export endpoint (CSV / XLSX). */
export async function handleExport(req: NextRequest, ctx: AuthContext, module: ExportModule, format: 'csv' | 'xlsx') {
  const result = await exportModuleData(ctx, module, format, new URL(req.url));
  return fileResponse(result.buffer, result.fileName, result.contentType);
}
