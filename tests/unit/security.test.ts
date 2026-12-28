import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PASSWORD_POLICY,
  decryptSecret,
  encryptSecret,
  generateToken,
  hashPassword,
  hashToken,
  isCommonPassword,
  safeEqual,
  validatePasswordPolicy,
  verifyPassword,
} from '@/lib/security';

describe('password hashing (Argon2id)', () => {
  it('produces a salted hash that verifies only for the original password', async () => {
    const hash = await hashPassword('CorrectHorse1');
    expect(hash).not.toContain('CorrectHorse1');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'CorrectHorse1')).toBe(true);
    expect(await verifyPassword(hash, 'CorrectHorse2')).toBe(false);
  });

  it('salts every hash so identical passwords hash differently', async () => {
    const a = await hashPassword('SamePassword1');
    const b = await hashPassword('SamePassword1');
    expect(a).not.toBe(b);
    expect(await verifyPassword(b, 'SamePassword1')).toBe(true);
  });

  it('returns false (never throws) for malformed hashes', async () => {
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
    expect(await verifyPassword('', '')).toBe(false);
  });
});

describe('opaque tokens', () => {
  it('generates random hex tokens and hashes them deterministically', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toBe(hashToken(b));
    expect(hashToken(a)).not.toBe(a);
  });

  it('safeEqual compares without leaking length', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('secret encryption (AES-256-GCM)', () => {
  it('round-trips secrets and produces a random IV for every encryption', () => {
    const first = encryptSecret('smtp-password-123');
    const second = encryptSecret('smtp-password-123');
    expect(first).not.toBe(second);
    expect(first.startsWith('v1.')).toBe(true);
    expect(first).not.toContain('smtp-password-123');
    expect(decryptSecret(first)).toBe('smtp-password-123');
    expect(decryptSecret(second)).toBe('smtp-password-123');
  });

  it('returns an empty string for tampered or malformed payloads', () => {
    const payload = encryptSecret('top-secret');
    const parts = payload.split('.');
    parts[3] = `${parts[3].slice(0, -2)}AA`;
    expect(decryptSecret(parts.join('.'))).toBe('');
    expect(decryptSecret('v1.not-valid')).toBe('');
    expect(decryptSecret('random-plain-text')).toBe('');
    expect(decryptSecret('')).toBe('');
  });
});

describe('password policy', () => {
  it('applies the default policy (min 8 characters, at least one number)', () => {
    expect(DEFAULT_PASSWORD_POLICY).toEqual({ minLength: 8, requireNumber: true, requireMixedCase: false });
    expect(validatePasswordPolicy('short1')).toMatch(/at least 8/);
    expect(validatePasswordPolicy('abcdefgh')).toMatch(/at least one number/);
    expect(validatePasswordPolicy('abcdefg1')).toBeNull();
    expect(validatePasswordPolicy('Demo@12345')).toBeNull();
  });

  it('honours custom organization policies', () => {
    const strict = { minLength: 12, requireNumber: true, requireMixedCase: true };
    expect(validatePasswordPolicy('Abcdefghij1k', strict)).toBeNull();
    expect(validatePasswordPolicy('abcdefghij1k', strict)).toMatch(/uppercase and lowercase/);
    expect(validatePasswordPolicy('ABCDEFGHIJ1K', strict)).toMatch(/uppercase and lowercase/);
    expect(validatePasswordPolicy('Abcdef1', strict)).toMatch(/at least 12/);
    expect(validatePasswordPolicy('Abcdefghijkl', strict)).toMatch(/at least one number/);
  });

  it('rejects overlong passwords and non-string input', () => {
    expect(validatePasswordPolicy('a1'.repeat(65))).toMatch(/at most 128/);
    expect(validatePasswordPolicy(undefined as unknown as string)).toMatch(/at least 8/);
  });

  it('flags common weak passwords case-insensitively', () => {
    expect(isCommonPassword('password123')).toBe(true);
    expect(isCommonPassword('PassWord123')).toBe(true);
    expect(isCommonPassword('Velocity#2026')).toBe(false);
  });
});
