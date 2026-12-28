import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import { Prisma } from '@prisma/client';
import { getAuthContextFromRequest, type AuthContext } from '@/lib/auth';
import { hasPermission } from '@/lib/rbac';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  status: number;
  details?: unknown;
  code?: string;
  constructor(status: number, message: string, details?: unknown, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

export function badRequest(message = 'Invalid request.') {
  return new ApiError(400, message);
}
export function unauthorized(message = 'You must sign in to continue.') {
  return new ApiError(401, message);
}
export function forbidden(message = 'You do not have permission to perform this action.') {
  return new ApiError(403, message);
}
export function notFound(message = 'Record not found.') {
  return new ApiError(404, message);
}
export function conflict(message = 'The request conflicts with the current state of the record.') {
  return new ApiError(409, message);
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export function jsonOk<T>(data: T, status = 200, meta?: Record<string, unknown>): NextResponse {
  return NextResponse.json(meta ? { data, meta } : { data }, { status });
}

export function jsonCreated<T>(data: T, meta?: Record<string, unknown>): NextResponse {
  return jsonOk(data, 201, meta);
}

export function jsonList<T>(data: T[], meta: Record<string, unknown>): NextResponse {
  return NextResponse.json({ data, meta }, { status: 200 });
}

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { message: err.message, ...(err.details ? { errors: err.details } : {}), ...(err.code ? { code: err.code } : {}) },
      { status: err.status },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json({ message: 'Please correct the highlighted fields.', errors: flattenZod(err) }, { status: 422 });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? (err.meta?.target as string[]).join(', ') : 'record';
      return NextResponse.json(
        { message: `A record with this ${target.replace(/_/g, ' ')} already exists.`, code: 'DUPLICATE' },
        { status: 409 },
      );
    }
    if (err.code === 'P2025') {
      return NextResponse.json({ message: 'Record not found.' }, { status: 404 });
    }
    if (err.code === 'P2003') {
      return NextResponse.json({ message: 'This record is still referenced by other records.' }, { status: 409 });
    }
  }
  // Unexpected error — structured server log, generic client message.
  console.error(
    JSON.stringify({
      level: 'error',
      scope: 'api',
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack?.split('\n').slice(0, 6).join('\n') : undefined,
      at: new Date().toISOString(),
    }),
  );
  return NextResponse.json({ message: 'Something went wrong on our side. Please try again.' }, { status: 500 });
}

export function flattenZod(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_form';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Request parsing
// ---------------------------------------------------------------------------

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest('Request body must be valid JSON.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(422, 'Please correct the highlighted fields.', flattenZod(parsed.error));
  }
  return parsed.data;
}

export function queryParam(req: Request | NextRequest, name: string): string | null {
  const url = new URL(req.url);
  const v = url.searchParams.get(name);
  return v === null || v === '' ? null : v;
}

export function queryParams(req: Request | NextRequest, name: string): string[] {
  const url = new URL(req.url);
  return url.searchParams.getAll(name).filter(Boolean);
}

export interface ListParams {
  page: number;
  pageSize: number;
  skip: number;
  search: string | null;
  sortBy: string | null;
  sortDir: 'asc' | 'desc';
}

export function parseListParams(req: Request | NextRequest | URL, opts: { defaultPageSize?: number; maxPageSize?: number } = {}): ListParams {
  const url = req instanceof URL ? req : new URL(req.url);
  const maxPageSize = opts.maxPageSize ?? 100;
  const page = Math.max(1, Number(url.searchParams.get('page') || 1) || 1);
  const pageSizeRaw = Number(url.searchParams.get('pageSize') || opts.defaultPageSize || 20) || 20;
  const pageSize = Math.min(maxPageSize, Math.max(1, Math.floor(pageSizeRaw)));
  const search = (url.searchParams.get('q') || '').trim() || null;
  const sortBy = (url.searchParams.get('sortBy') || '').trim() || null;
  const sortDir = url.searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc';
  return { page, pageSize, skip: (page - 1) * pageSize, search, sortBy, sortDir };
}

export function parseDateParam(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// Route wrappers
// ---------------------------------------------------------------------------

type Handler<P> = (req: NextRequest, ctx: AuthContext, params: P) => Promise<Response | unknown>;
type PublicHandler<P> = (req: NextRequest, ctx: AuthContext | null, params: P) => Promise<Response | unknown>;

interface RouteOptions {
  permission?: string | string[];
  /** Set to false to allow users without an organization (e.g. onboarding). Defaults to true. */
  requireOrg?: boolean;
  /** Any one of these permissions is sufficient (default: all required). */
  anyPermission?: string[];
}

function isMutating(req: Request): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
}

/** Basic same-origin check for state-changing requests (defence-in-depth alongside SameSite cookies). */
function assertSameOrigin(req: Request) {
  if (!isMutating(req)) return;
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'same-site' && site !== 'none') {
    throw forbidden('Cross-site request blocked.');
  }
  const origin = req.headers.get('origin');
  if (!origin) return;
  try {
    const originHost = new URL(origin).host;
    const reqHost = req.headers.get('x-forwarded-host') || req.headers.get('host') || new URL(req.url).host;
    const appHost = process.env.APP_URL ? new URL(process.env.APP_URL).host : null;
    if (originHost !== reqHost && originHost !== appHost) {
      throw forbidden('Cross-site request blocked.');
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
  }
}

function checkPermissions(ctx: AuthContext, options: RouteOptions) {
  if (options.permission) {
    const required = Array.isArray(options.permission) ? options.permission : [options.permission];
    for (const p of required) {
      if (!hasPermission(ctx.permissions, p)) throw forbidden(`Missing permission: ${p}`);
    }
  }
  if (options.anyPermission && options.anyPermission.length > 0) {
    for (const p of options.anyPermission) {
      if (hasPermission(ctx.permissions, p)) return;
    }
    throw forbidden('You do not have permission to access this module.');
  }
}

/**
 * Wrap a handler that requires authentication (and, by default, an active organization).
 */
export function protectedRoute<P = Record<string, string>>(handler: Handler<P>, options: RouteOptions = {}) {
  return async (req: NextRequest, routeCtx?: { params?: Promise<P> }): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const ctx = await getAuthContextFromRequest(req);
      if (!ctx) throw unauthorized();
      if (options.requireOrg !== false && (!ctx.organization || !ctx.membership)) {
        throw new ApiError(403, 'You do not have an active organization. Create one or accept an invitation first.', undefined, 'NO_ORGANIZATION');
      }
      checkPermissions(ctx, options);
      const params = (routeCtx?.params ? await routeCtx.params : {}) as P;
      const result = await handler(req, ctx, params);
      if (result instanceof Response) return result;
      return jsonOk(result ?? null);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Wrap a public handler (sign in, register, forgot password…). ctx is null when unauthenticated. */
export function publicRoute<P = Record<string, string>>(handler: PublicHandler<P>) {
  return async (req: NextRequest, routeCtx?: { params?: Promise<P> }): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const ctx = await getAuthContextFromRequest(req).catch(() => null);
      const params = (routeCtx?.params ? await routeCtx.params : {}) as P;
      const result = await handler(req, ctx, params);
      if (result instanceof Response) return result;
      return jsonOk(result ?? null);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Guard used by service functions (not routes) to assert permissions. */
export function assertPermission(ctx: AuthContext, ...permissions: string[]) {
  for (const p of permissions) {
    if (!hasPermission(ctx.permissions, p)) throw forbidden(`Missing permission: ${p}`);
  }
}

export function assertOrg(ctx: AuthContext): string {
  if (!ctx.organizationId) throw new ApiError(403, 'No active organization.');
  return ctx.organizationId;
}
