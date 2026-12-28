import 'server-only';
import { createHash, createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';

// ---------------------------------------------------------------------------
// Password hashing — Argon2id
// ---------------------------------------------------------------------------

const ARGON_OPTIONS = {
  algorithm: 2, // Argon2id (const enum member in @node-rs/argon2)
  memoryCost: 19456, // 19 MiB (OWASP minimum recommendation)
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return argonHash(password, ARGON_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argonVerify(hash, password);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Opaque tokens (sessions, resets, verification, invitations, 2FA challenges)
// ---------------------------------------------------------------------------

export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// ---------------------------------------------------------------------------
// Symmetric encryption for secrets at rest (SMTP passwords, TOTP secrets)
// AES-256-GCM with a key derived from APP_SECRET.
// ---------------------------------------------------------------------------

function encryptionKey(): Buffer {
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('APP_SECRET environment variable must be set (at least 16 characters).');
  }
  return scryptSync(secret, 'velocity-crm-secret-v1', 32);
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptSecret(payload: string): string {
  if (!payload || !payload.startsWith('v1.')) return '';
  const [, ivB64, tagB64, dataB64] = payload.split('.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// Password policy
// ---------------------------------------------------------------------------

export interface PasswordPolicy {
  minLength: number;
  requireNumber: boolean;
  requireMixedCase: boolean;
}

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 8,
  requireNumber: true,
  requireMixedCase: false,
};

export function validatePasswordPolicy(password: string, policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY): string | null {
  if (typeof password !== 'string' || password.length < policy.minLength) {
    return `Password must be at least ${policy.minLength} characters long.`;
  }
  if (password.length > 128) return 'Password must be at most 128 characters long.';
  if (policy.requireNumber && !/\d/.test(password)) return 'Password must include at least one number.';
  if (policy.requireMixedCase && !(/[a-z]/.test(password) && /[A-Z]/.test(password))) {
    return 'Password must include both uppercase and lowercase letters.';
  }
  return null;
}

export const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  'qwerty123',
  'letmein1',
  'welcome1',
  'admin123',
  'iloveyou',
]);

export function isCommonPassword(password: string): boolean {
  return COMMON_WEAK_PASSWORDS.has(password.toLowerCase());
}
