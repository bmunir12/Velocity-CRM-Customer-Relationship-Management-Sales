'use client';

export class ApiClientError extends Error {
  status: number;
  errors?: Record<string, string>;
  code?: string;
  constructor(status: number, message: string, errors?: Record<string, string>, code?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.errors = errors;
    this.code = code;
  }
}

type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
}

export function buildQuery(query?: Record<string, QueryValue>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

/** Low-level fetch returning the parsed JSON envelope (`{ data, meta }`). */
export async function apiEnvelope<T, M = Record<string, unknown>>(
  path: string,
  opts: RequestOptions = {},
): Promise<{ data: T; meta: M }> {
  const url = `/api/v1${path}${buildQuery(opts.query)}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (opts.formData) {
    body = opts.formData;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      credentials: 'same-origin',
      signal: opts.signal,
      cache: 'no-store',
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiClientError(0, 'Unable to reach the server. Check your connection and try again.');
  }
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) throw new ApiClientError(res.status, `Request failed (${res.status}).`);
    return { data: undefined as T, meta: {} as M };
  }
  let payload: { data?: T; meta?: M; message?: string; errors?: Record<string, unknown>; code?: string } = {};
  try {
    payload = await res.json();
  } catch {
    if (!res.ok) throw new ApiClientError(res.status, `Request failed (${res.status}).`);
  }
  if (!res.ok) {
    const errors: Record<string, string> | undefined = payload.errors
      ? Object.fromEntries(Object.entries(payload.errors).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : String(v)]))
      : undefined;
    throw new ApiClientError(res.status, payload.message || `Request failed (${res.status}).`, errors, payload.code);
  }
  return { data: payload.data as T, meta: (payload.meta ?? {}) as M };
}

/** Perform an API request and return only the `data` payload. */
export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await apiEnvelope<T>(path, opts);
  return res.data;
}

export interface ListMeta {
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

export async function apiList<T>(path: string, opts: RequestOptions = {}): Promise<{ data: T[]; meta: ListMeta }> {
  const res = await apiEnvelope<T[], ListMeta>(path, opts);
  return { data: Array.isArray(res.data) ? res.data : [], meta: res.meta ?? {} };
}

/** Resolve the URL for a file response (exports, PDF downloads, attachments). */
export function fileUrl(path: string, query?: Record<string, QueryValue>): string {
  return `/api/v1${path}${buildQuery(query)}`;
}

/** Trigger a browser download for an authenticated GET endpoint. */
export async function downloadFile(path: string, query?: Record<string, QueryValue>, fallbackName = 'download'): Promise<void> {
  const res = await fetch(fileUrl(path, query), { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) {
    let message = `Download failed (${res.status}).`;
    try {
      const j = await res.json();
      if (j?.message) message = j.message;
    } catch {
      /* ignore */
    }
    throw new ApiClientError(res.status, message);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const fileName = match ? decodeURIComponent(match[1]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Open a file (e.g. PDF) in a new tab using an authenticated request. */
export async function openFile(path: string, query?: Record<string, QueryValue>): Promise<void> {
  const win = window.open('', '_blank');
  try {
    const res = await fetch(fileUrl(path, query), { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) {
      win?.close();
      let message = `Unable to open file (${res.status}).`;
      try {
        const j = await res.json();
        if (j?.message) message = j.message;
      } catch {
        /* ignore */
      }
      throw new ApiClientError(res.status, message);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (win) win.location.href = url;
    else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    win?.close();
    throw err;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}
