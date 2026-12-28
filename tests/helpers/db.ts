import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensurePermissions, setupOrganization, type OrgSetupResult } from '@/lib/org-setup';
import { createSession } from '@/lib/auth';
import { hashPassword } from '@/lib/security';

export const TEST_PASSWORD = 'Test@12345';

let cachedHash: string | null = null;
async function testPasswordHash(): Promise<string> {
  if (!cachedHash) cachedHash = await hashPassword(TEST_PASSWORD);
  return cachedHash;
}

/** Truncate every application table (keeps `_prisma_migrations`) and re-seed the permission catalog. */
export async function resetTestDatabase(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length > 0) {
    const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  }
  await ensurePermissions();
}

export interface TestOrg extends OrgSetupResult {
  id: string;
  name: string;
  slug: string;
}

export async function createTestOrg(name: string, slug: string, currency = 'USD'): Promise<TestOrg> {
  const org = await prisma.organization.create({
    data: {
      name,
      slug,
      currency,
      timezone: 'America/Los_Angeles',
      scoringWarmThreshold: 35,
      scoringHotThreshold: 65,
    },
  });
  const setup = await prisma.$transaction((tx) => setupOrganization(tx, org.id), { timeout: 60_000 });
  return { id: org.id, name, slug, ...setup };
}

export interface TestUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export async function addMember(
  orgId: string,
  roleName: string,
  roleIds: Record<string, string>,
  email: string,
  names: { firstName?: string; lastName?: string; title?: string } = {},
): Promise<TestUser> {
  const roleId = roleIds[roleName];
  if (!roleId) throw new Error(`Unknown role: ${roleName}`);
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await testPasswordHash(),
      firstName: names.firstName ?? 'Test',
      lastName: names.lastName ?? 'User',
      jobTitle: names.title ?? 'Team Member',
      emailVerifiedAt: new Date(),
    },
  });
  await prisma.organizationMember.create({
    data: { organizationId: orgId, userId: user.id, roleId, title: names.title ?? 'Team Member', status: 'ACTIVE' },
  });
  return { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName };
}

/** Create a DB session for the user and return a Cookie header value. */
export async function cookieFor(userId: string, organizationId: string | null): Promise<string> {
  const { token } = await createSession(userId, organizationId, { userAgent: 'vitest' });
  return `vc_session=${token}`;
}

export type RouteHandler<P = Record<string, string>> = (
  req: NextRequest,
  ctx?: { params?: Promise<P> },
) => Promise<Response> | Response;

export interface RequestOptions {
  cookie?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export function makeRequest(method: string, path: string, opts: RequestOptions = {}): NextRequest {
  const headers: Record<string, string> = { host: 'localhost:3000', ...(opts.headers ?? {}) };
  if (opts.cookie) headers.cookie = opts.cookie;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const url = path.startsWith('http') ? path : `http://localhost:3000${path}`;
  return new NextRequest(url, { method, headers, body });
}

export interface InvokeResult<T = any> {
  status: number;
  body: T;
  headers: Headers;
  text: string;
}

export async function invoke<T = any>(
  handler: RouteHandler<any>,
  method: string,
  path: string,
  opts: RequestOptions & { params?: Record<string, string> } = {},
): Promise<InvokeResult<T>> {
  const req = makeRequest(method, path, opts);
  const res = await handler(req, opts.params ? { params: Promise.resolve(opts.params) } : undefined);
  const text = await res.text();
  let body: any = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, body, headers: res.headers, text };
}

/** Extract the data payload from a `{ data }` envelope. */
export function dataOf<T = any>(result: InvokeResult<{ data: T }>): T {
  return result.body?.data as T;
}
