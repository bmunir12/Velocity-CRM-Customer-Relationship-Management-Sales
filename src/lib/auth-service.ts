import 'server-only';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { SESSION_COOKIE, createSession, sessionCookieOptions, toSessionUser, type SessionUser } from '@/lib/auth';
import { generateToken, hashToken, encryptSecret, decryptSecret, validatePasswordPolicy, type PasswordPolicy } from '@/lib/security';
import { TOTP, Secret } from 'otpauth';
import { ApiError } from '@/lib/api';
import { sendSystemEmail, wrapEmailHtml, escapeHtml } from '@/lib/mailer';

export const TOTP_ISSUER = 'Velocity CRM';

const HOUR = 60 * 60 * 1000;

export function passwordPolicyFromOrg(org: { passwordMinLength: number; passwordRequireNumber: boolean; passwordRequireMixedCase: boolean }): PasswordPolicy {
  return { minLength: org.passwordMinLength, requireNumber: org.passwordRequireNumber, requireMixedCase: org.passwordRequireMixedCase };
}

export function assertPasswordPolicy(password: string, policy: PasswordPolicy = { minLength: 8, requireNumber: true, requireMixedCase: false }) {
  const msg = validatePasswordPolicy(password, policy);
  if (msg) throw new ApiError(422, msg, { password: msg });
}

/** Create a DB session and set the httpOnly session cookie. */
export async function startSession(
  userId: string,
  activeOrganizationId: string | null,
  opts: { ip?: string | null; userAgent?: string | null; rememberMe?: boolean; durationHours?: number } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const hours = opts.rememberMe ? 30 * 24 : Math.max(1, Math.min(720, opts.durationHours ?? 168));
  const expiresAt = new Date(Date.now() + hours * HOUR);
  const { token } = await createSession(userId, activeOrganizationId, {
    ip: opts.ip ?? null,
    userAgent: opts.userAgent ?? null,
    expiresAt,
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return { token, expiresAt };
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.set(SESSION_COOKIE, '', { ...sessionCookieOptions(new Date(0)) });
}

export async function getSessionTokenFromCookies(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

/** Primary (oldest active) membership with role + organization for a user. */
export async function primaryMembership(userId: string) {
  return prisma.organizationMember.findFirst({
    where: { userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    include: { organization: true, role: true },
  });
}

export async function listUserOrganizations(userId: string) {
  const memberships = await prisma.organizationMember.findMany({
    where: { userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    include: {
      organization: { select: { id: true, name: true, slug: true, logoUrl: true, currency: true, timezone: true, isDemo: true } },
      role: { select: { id: true, name: true } },
    },
  });
  // Flat shape so the client can render/switch workspaces directly (matches OrganizationSummary).
  return memberships.map((m) => ({
    id: m.organization.id,
    name: m.organization.name,
    slug: m.organization.slug,
    logoUrl: m.organization.logoUrl,
    currency: m.organization.currency,
    timezone: m.organization.timezone,
    isDemo: m.organization.isDemo,
    roleName: m.role.name,
    roleId: m.role.id,
    title: m.title,
    joinedAt: m.createdAt,
  }));
}

// ---------------------------------------------------------------------------
// TOTP
// ---------------------------------------------------------------------------

export function generateTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

export function totpFor(email: string, base32Secret: string): TOTP {
  return new TOTP({
    issuer: TOTP_ISSUER,
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(base32Secret),
  });
}

export function buildTotpUri(email: string, base32Secret: string): string {
  return totpFor(email, base32Secret).toString();
}

export function verifyTotp(email: string, base32Secret: string, token: string): boolean {
  const cleaned = token.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;
  try {
    return totpFor(email, base32Secret).validate({ token: cleaned, window: 1 }) !== null;
  } catch {
    return false;
  }
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = generateToken(5).toUpperCase(); // 10 hex chars
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code: string): string {
  return hashToken(`recovery:${normalizeRecoveryCode(code)}`);
}

export async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  const hash = hashRecoveryCode(code);
  const row = await prisma.twoFactorRecoveryCode.findFirst({ where: { userId, codeHash: hash, usedAt: null } });
  if (!row) return false;
  const updated = await prisma.twoFactorRecoveryCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  return updated.count > 0;
}

export function encryptTotpSecret(secret: string): string {
  return encryptSecret(`totp:${secret}`);
}

export function decryptTotpSecret(payload: string | null): string | null {
  if (!payload) return null;
  const plain = decryptSecret(payload);
  if (!plain.startsWith('totp:')) return null;
  return plain.slice(5);
}

// ---------------------------------------------------------------------------
// One-time tokens (email verification, password reset, 2FA challenge)
// ---------------------------------------------------------------------------

export async function issueEmailVerificationToken(userId: string): Promise<string> {
  const token = generateToken(32);
  await prisma.emailVerificationToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 24 * HOUR) } });
  return token;
}

export async function issuePasswordResetToken(userId: string): Promise<string> {
  const token = generateToken(32);
  await prisma.passwordResetToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60 * 60 * 1000) } });
  return token;
}

export async function issueTwoFactorChallenge(userId: string): Promise<string> {
  const token = generateToken(32);
  await prisma.twoFactorChallenge.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 10 * 60 * 1000) } });
  return token;
}

export function appUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

/**
 * Whether one-time links (verification, reset, invitation) may be returned in
 * API responses when no email was actually delivered. Enabled outside
 * production so local setups without SMTP remain usable; never enabled in
 * production unless explicitly opted in with ALLOW_DEV_EMAIL_LINKS=true.
 */
export function shouldExposeDevLinks(): boolean {
  if (process.env.ALLOW_DEV_EMAIL_LINKS === 'true') return true;
  if (process.env.ALLOW_DEV_EMAIL_LINKS === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

/**
 * Create a real verification token and attempt delivery. When no SMTP provider
 * is configured (or delivery fails) the caller receives the real link so the
 * flow stays usable — the response always reports whether an email actually went out.
 */
export async function sendVerificationEmail(user: { id: string; email: string; firstName: string }, organizationId?: string | null) {
  const token = await issueEmailVerificationToken(user.id);
  const url = `${appUrl()}/verify-email?token=${token}`;
  const result = await sendSystemEmail(
    {
      to: user.email,
      subject: 'Verify your email address — Velocity CRM',
      html: wrapEmailHtml(
        'Verify your email address',
        `<p>Hi ${escapeHtml(user.firstName)},</p><p>Thanks for creating your Velocity CRM account. Confirm this email address to finish setting up your profile.</p><p><a href="${escapeHtml(url)}" style="display:inline-block;background:#7657F6;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;">Verify email</a></p><p style="font-size:12px;color:#64748B;">This link expires in 24 hours. If you did not create this account you can ignore this email.</p>`,
        appUrl(),
      ),
    },
    { organizationId },
  );
  return { delivered: result.delivered, skipped: Boolean(result.skipped), error: result.error ?? null, url: result.delivered || !shouldExposeDevLinks() ? null : url };
}

export async function sendPasswordResetEmail(user: { id: string; email: string; firstName: string }, organizationId?: string | null) {
  const token = await issuePasswordResetToken(user.id);
  const url = `${appUrl()}/reset-password?token=${token}`;
  const result = await sendSystemEmail(
    {
      to: user.email,
      subject: 'Reset your Velocity CRM password',
      html: wrapEmailHtml(
        'Reset your password',
        `<p>Hi ${escapeHtml(user.firstName)},</p><p>We received a request to reset your Velocity CRM password. Choose a new password using the button below.</p><p><a href="${escapeHtml(url)}" style="display:inline-block;background:#7657F6;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;">Reset password</a></p><p style="font-size:12px;color:#64748B;">This link expires in 1 hour. If you did not request a reset, no action is needed.</p>`,
        appUrl(),
      ),
    },
    { organizationId },
  );
  return { delivered: result.delivered, skipped: Boolean(result.skipped), error: result.error ?? null, url: result.delivered || !shouldExposeDevLinks() ? null : url };
}

export function publicUser(user: { id: string; email: string; firstName: string; lastName: string; avatarUrl: string | null; twoFactorEnabled: boolean; emailVerifiedAt: Date | null }): SessionUser & { twoFactorEnabled: boolean } {
  return toSessionUser(user as never);
}

/** Login lockout policy from the user's first organization (falls back to platform defaults). */
export async function lockoutPolicyFor(userId: string): Promise<{ maxLoginAttempts: number; lockoutMinutes: number }> {
  const membership = await prisma.organizationMember.findFirst({
    where: { userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    include: { organization: { select: { maxLoginAttempts: true, lockoutMinutes: true } } },
  });
  return {
    maxLoginAttempts: membership?.organization.maxLoginAttempts ?? 5,
    lockoutMinutes: membership?.organization.lockoutMinutes ?? 15,
  };
}
