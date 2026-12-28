import 'server-only';
import { NextResponse } from 'next/server';

/** Binary download response (PDF, XLSX, CSV, attachments). */
export function fileResponse(buffer: Buffer | Uint8Array, fileName: string, contentType: string, disposition: 'attachment' | 'inline' = 'attachment') {
  const safeName = fileName.replace(/["\r\n]/g, '');
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      'Content-Length': String(buffer.byteLength),
      'Cache-Control': 'no-store',
    },
  });
}

/** Pass through a service result that already contains `{ data, meta }`. */
export function listResponse<T>(result: { data: T[]; meta: Record<string, unknown> }) {
  return NextResponse.json(result, { status: 200 });
}
