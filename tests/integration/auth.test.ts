import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, invoke, makeRequest, resetTestDatabase, TEST_PASSWORD, type TestOrg, type TestUser } from '../helpers/db';
import { prisma } from '@/lib/prisma';
import {
  buildAuthContext,
  createSession,
  getAuthContextFromRequest,
  resolveSessionToken,
  revokeSessionByToken,
} from '@/lib/auth';
import { hashToken, verifyPassword } from '@/lib/security';
import {
  buildTotpUri,
  consumeRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  issueEmailVerificationToken,
  issuePasswordResetToken,
  issueTwoFactorChallenge,
  lockoutPolicyFor,
  totpFor,
  verifyTotp,
} from '@/lib/auth-service';
import { POST as verifyEmailRoute } from '@/app/api/v1/auth/verify-email/route';
import { POST as resetPasswordRoute } from '@/app/api/v1/auth/reset-password/route';
import { GET as meRoute } from '@/app/api/v1/auth/me/route';

describe('sessions', () => {
  let org: TestOrg;
  let user: TestUser;

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    user = await addMember(org.id, 'Sales Manager', org.roleIds, 'manager@acme.test', { firstName: 'Maya', lastName: 'Manager' });
  });

  it('stores only a hash of the session token and resolves it back to the user', async () => {
    const { token } = await createSession(user.id, org.id, { userAgent: 'vitest' });
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const row = await prisma.session.findUnique({ where: { tokenHash: hashToken(token) } });
    expect(row).not.toBeNull();
    expect(row!.tokenHash).not.toBe(token);

    const resolved = await resolveSessionToken(token);
    expect(resolved).not.toBeNull();
    expect(resolved!.userId).toBe(user.id);
    expect(resolved!.activeOrganizationId).toBe(org.id);

    const ctx = await buildAuthContext(resolved!);
    expect(ctx).not.toBeNull();
    expect(ctx!.organizationId).toBe(org.id);
    expect(ctx!.organization?.slug).toBe('acme');
    expect(ctx!.membership?.roleName).toBe('Sales Manager');
    expect(ctx!.permissions.has('leads.view')).toBe(true);
    expect(ctx!.permissions.has('leads.manage_all')).toBe(true);
    expect(ctx!.user.emailVerified).toBe(true);
  });

  it('rejects unknown, revoked and expired session tokens', async () => {
    expect(await resolveSessionToken('not-a-real-token')).toBeNull();
    expect(await resolveSessionToken('')).toBeNull();
    expect(await resolveSessionToken(null)).toBeNull();

    const { token } = await createSession(user.id, org.id);
    expect(await resolveSessionToken(token)).not.toBeNull();
    await revokeSessionByToken(token);
    expect(await resolveSessionToken(token)).toBeNull();

    const expired = await createSession(user.id, org.id, { expiresAt: new Date(Date.now() - 60_000) });
    expect(await resolveSessionToken(expired.token)).toBeNull();
  });

  it('resolves the auth context from the request cookie and falls back to the first membership', async () => {
    const cookie = await cookieFor(user.id, null);
    const req = makeRequest('GET', '/api/v1/auth/me', { cookie });
    const ctx = await getAuthContextFromRequest(req);
    expect(ctx).not.toBeNull();
    expect(ctx!.organizationId).toBe(org.id);
    expect(ctx!.membership?.roleName).toBe('Sales Manager');

    const anonymous = await getAuthContextFromRequest(makeRequest('GET', '/api/v1/auth/me'));
    expect(anonymous).toBeNull();
  });

  it('returns the current session profile from /auth/me and 401 without a session', async () => {
    const cookie = await cookieFor(user.id, org.id);
    const res = await invoke(meRoute, 'GET', '/api/v1/auth/me', { cookie });
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe('manager@acme.test');
    expect(res.body.data.organization.id).toBe(org.id);
    expect(res.body.data.membership.roleName).toBe('Sales Manager');

    const denied = await invoke(meRoute, 'GET', '/api/v1/auth/me');
    expect(denied.status).toBe(401);
  });
});

describe('credentials and one-time tokens', () => {
  let org: TestOrg;
  let user: TestUser;

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    user = await addMember(org.id, 'Sales Representative', org.roleIds, 'rep@acme.test');
  });

  it('stores Argon2id password hashes that verify against the original password', async () => {
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(row.passwordHash, TEST_PASSWORD)).toBe(true);
    expect(await verifyPassword(row.passwordHash, 'WrongPassword1')).toBe(false);
  });

  it('issues single-use email verification tokens that verify the email', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: null } });
    const token = await issueEmailVerificationToken(user.id);
    const stored = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(token) } });
    expect(stored).not.toBeNull();
    expect(stored!.usedAt).toBeNull();

    const res = await invoke(verifyEmailRoute, 'POST', '/api/v1/auth/verify-email', { body: { token } });
    expect(res.status).toBe(200);
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.emailVerifiedAt).not.toBeNull();

    const replay = await invoke(verifyEmailRoute, 'POST', '/api/v1/auth/verify-email', { body: { token } });
    expect(replay.status).toBeGreaterThanOrEqual(400);
    expect(replay.status).toBeLessThan(500);
  });

  it('issues password reset tokens and resets the password exactly once', async () => {
    const token = await issuePasswordResetToken(user.id);
    expect(await prisma.passwordResetToken.count({ where: { userId: user.id, usedAt: null } })).toBe(1);

    const res = await invoke(resetPasswordRoute, 'POST', '/api/v1/auth/reset-password', {
      body: { token, password: 'BrandNewPass9' },
    });
    expect(res.status).toBe(200);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await verifyPassword(row.passwordHash, 'BrandNewPass9')).toBe(true);
    expect(await verifyPassword(row.passwordHash, TEST_PASSWORD)).toBe(false);

    const replay = await invoke(resetPasswordRoute, 'POST', '/api/v1/auth/reset-password', {
      body: { token, password: 'AnotherPass99' },
    });
    expect(replay.status).toBeGreaterThanOrEqual(400);
    expect(replay.status).toBeLessThan(500);
  });

  it('creates hashed 2FA login challenges that expire', async () => {
    const token = await issueTwoFactorChallenge(user.id);
    const row = await prisma.twoFactorChallenge.findUnique({ where: { tokenHash: hashToken(token) } });
    expect(row).not.toBeNull();
    expect(row!.userId).toBe(user.id);
    expect(row!.usedAt).toBeNull();
    expect(row!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('reads the lockout policy from the organization with safe defaults', async () => {
    const policy = await lockoutPolicyFor(user.id);
    expect(policy).toEqual({
      maxLoginAttempts: org.id ? (await prisma.organization.findUniqueOrThrow({ where: { id: org.id } })).maxLoginAttempts : 5,
      lockoutMinutes: (await prisma.organization.findUniqueOrThrow({ where: { id: org.id } })).lockoutMinutes,
    });
    expect(policy.maxLoginAttempts).toBeGreaterThan(0);
    expect(policy.lockoutMinutes).toBeGreaterThan(0);
    expect(await lockoutPolicyFor('no-such-user')).toEqual({ maxLoginAttempts: 5, lockoutMinutes: 15 });
  });
});

describe('two-factor authentication (TOTP + recovery codes)', () => {
  let org: TestOrg;
  let user: TestUser;

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    user = await addMember(org.id, 'Organization Owner', org.roleIds, 'owner@acme.test');
  });

  it('generates a base32 secret, an otpauth URI and verifies the current code only', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    const uri = buildTotpUri(user.email, secret);
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain('Velocity');
    const token = totpFor(user.email, secret).generate();
    expect(token).toHaveLength(6);
    expect(verifyTotp(user.email, secret, token)).toBe(true);
    expect(verifyTotp(user.email, secret, ` ${token.slice(0, 3)} ${token.slice(3)} `)).toBe(true);
    const wrong = token === '000000' ? '111111' : '000000';
    expect(verifyTotp(user.email, secret, wrong)).toBe(false);
    expect(verifyTotp(user.email, secret, 'abcdef')).toBe(false);
    expect(verifyTotp(user.email, generateTotpSecret(), token)).toBe(false);
  });

  it('encrypts the TOTP secret at rest and round-trips it', () => {
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret);
    expect(encrypted.startsWith('v1.')).toBe(true);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted)).toBe(secret);
    expect(decryptTotpSecret(null)).toBeNull();
    expect(decryptTotpSecret('garbage')).toBeNull();
  });

  it('consumes each recovery code once, ignoring case and dashes', async () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-F]{5}-[0-9A-F]{5}$/);
      await prisma.twoFactorRecoveryCode.create({ data: { userId: user.id, codeHash: hashRecoveryCode(code) } });
    }

    const first = codes[0];
    const sloppy = ` ${first.toLowerCase().replace('-', ' ')} `;
    expect(await consumeRecoveryCode(user.id, sloppy)).toBe(true);
    expect(await consumeRecoveryCode(user.id, first)).toBe(false);
    expect(await consumeRecoveryCode(user.id, 'AAAAA-BBBBB')).toBe(false);

    const remaining = await prisma.twoFactorRecoveryCode.count({ where: { userId: user.id, usedAt: null } });
    expect(remaining).toBe(9);

    // Codes are scoped per user.
    const other = await addMember(org.id, 'Sales Representative', org.roleIds, 'other@acme.test');
    expect(await consumeRecoveryCode(other.id, codes[1])).toBe(false);
    expect(await consumeRecoveryCode(user.id, codes[1])).toBe(true);
  });
});
