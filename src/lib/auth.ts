import 'server-only';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import type { Organization, OrganizationMember, Role, User } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { generateToken, hashToken } from '@/lib/security';
import { ALL_PERMISSION_IDS } from '@/lib/constants';

export const SESSION_COOKIE = 'vc_session';

export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  phone: string | null;
  jobTitle: string | null;
  timezone: string;
  locale: string;
  isSuperAdmin: boolean;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  createdAt: Date;
}

export interface MembershipInfo {
  id: string;
  roleId: string;
  roleName: string;
  status: string;
  title: string | null;
}

export interface AuthContext {
  user: SessionUser;
  sessionId: string;
  organization: Organization | null;
  organizationId: string;
  membership: MembershipInfo | null;
  permissions: Set<string>;
  ip: string | null;
}

export function toSessionUser(user: User): SessionUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    avatarUrl: user.avatarUrl,
    phone: user.phone,
    jobTitle: user.jobTitle,
    timezone: user.timezone,
    locale: user.locale,
    isSuperAdmin: user.isSuperAdmin,
    emailVerified: Boolean(user.emailVerifiedAt),
    twoFactorEnabled: user.twoFactorEnabled,
    createdAt: user.createdAt,
  };
}

export function getClientIp(req: Request): string | null {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || null;
}

export function getUserAgent(req: Request): string | null {
  return req.headers.get('user-agent')?.slice(0, 500) || null;
}

export async function createSession(
  userId: string,
  activeOrganizationId: string | null,
  opts: { ip?: string | null; userAgent?: string | null; expiresAt?: Date } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken(32);
  const expiresAt = opts.expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      activeOrganizationId,
      ipAddress: opts.ip ?? null,
      userAgent: opts.userAgent ?? null,
      expiresAt,
    },
  });
  return { token, expiresAt };
}

export function shouldUseSecureCookies(): boolean {
  return (process.env.APP_URL || '').startsWith('https://');
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookies(),
    path: '/',
    expires: expiresAt,
  };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export interface ResolvedSession {
  sessionId: string;
  userId: string;
  activeOrganizationId: string | null;
  user: User;
}

export async function resolveSessionToken(token: string | undefined | null): Promise<ResolvedSession | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.expiresAt.getTime() < Date.now()) return null;
  if (!session.user) return null;
  return {
    sessionId: session.id,
    userId: session.userId,
    activeOrganizationId: session.activeOrganizationId,
    user: session.user,
  };
}

/**
 * Build a full AuthContext from a resolved session: loads membership, active
 * organization and the effective permission set. Falls back to the user's first
 * active membership when the session has no active organization.
 */
export async function buildAuthContext(resolved: ResolvedSession, ip: string | null = null): Promise<AuthContext | null> {
  const { user } = resolved;

  let membership = resolved.activeOrganizationId
    ? await prisma.organizationMember.findUnique({
        where: { organizationId_userId: { organizationId: resolved.activeOrganizationId, userId: user.id } },
        include: { role: { include: { permissions: { select: { permissionId: true } } } }, organization: true },
      })
    : null;

  if (membership && membership.status !== 'ACTIVE') membership = null;

  if (!membership) {
    // Pick the first active membership and persist it as the active organization.
    membership = await prisma.organizationMember.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      include: { role: { include: { permissions: { select: { permissionId: true } } } }, organization: true },
    });
    if (membership) {
      await prisma.session.update({ where: { id: resolved.sessionId }, data: { activeOrganizationId: membership.organizationId } }).catch(() => {});
    }
  }

  const permissions = new Set<string>();
  if (user.isSuperAdmin) {
    for (const p of ALL_PERMISSION_IDS) permissions.add(p);
  }
  if (membership) {
    for (const rp of membership.role.permissions) permissions.add(rp.permissionId);
  }

  return {
    user: toSessionUser(user),
    sessionId: resolved.sessionId,
    organization: membership ? membership.organization : null,
    organizationId: membership ? membership.organizationId : '',
    membership: membership
      ? {
          id: membership.id,
          roleId: membership.roleId,
          roleName: membership.role.name,
          status: membership.status,
          title: membership.title,
        }
      : null,
    permissions,
    ip,
  };
}

/** Read the session from an incoming API request. */
export async function getAuthContextFromRequest(req: NextRequest | Request): Promise<AuthContext | null> {
  const cookieHeader = req.headers.get('cookie') || '';
  const match = cookieHeader.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  const token = match ? decodeURIComponent(match.slice(SESSION_COOKIE.length + 1)) : null;
  const resolved = await resolveSessionToken(token);
  if (!resolved) return null;
  return buildAuthContext(resolved, getClientIp(req));
}

/** Server Component helper: current auth context from the cookie store. */
export async function getAuthContext(): Promise<AuthContext | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const resolved = await resolveSessionToken(token);
  if (!resolved) return null;
  return buildAuthContext(resolved);
}

export async function requireAuthContext(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error('UNAUTHENTICATED');
  return ctx;
}

export type { Organization, OrganizationMember, Role, User };
