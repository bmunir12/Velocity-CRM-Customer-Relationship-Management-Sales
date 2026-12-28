#!/usr/bin/env node
/**
 * Starts the production Next.js server for Playwright end-to-end tests.
 *
 * Playwright's `webServer` runs this script (`node scripts/e2e-server.mjs`).
 * It loads the local `.env`, forces a production-like environment on an
 * isolated port and hands the Next.js binary the right arguments. Building is
 * intentionally NOT done here: Playwright's global setup runs `next build`
 * when the existing build is missing (or stale), keeping this process fast
 * and letting Playwright fail early with a clear message.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.E2E_PORT || 3100);
const host = process.env.E2E_HOST || '127.0.0.1';

// Read `.env` so the server gets the same secrets/database as the test runner
// (global setup seeds the same database).
function loadDotEnv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const dotenv = loadDotEnv(join(root, '.env'));
const nextBin = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');

if (!existsSync(nextBin)) {
  console.error('[e2e-server] Next.js binary not found. Run `npm install` first.');
  process.exit(1);
}
if (!existsSync(join(root, '.next', 'BUILD_ID'))) {
  console.error('[e2e-server] No production build found in .next. Run `npm run build` first.');
  process.exit(1);
}

const env = {
  ...dotenv,
  ...process.env,
  NODE_ENV: 'production',
  APP_URL: process.env.E2E_BASE_URL || `http://${host}:${port}`,
  // E2E runs must never attempt to deliver real email. With SMTP blank the app
  // exposes one-time links (verification, reset, invitations) in API responses
  // only when ALLOW_DEV_EMAIL_LINKS is on; the test environment opts in here.
  ALLOW_DEV_EMAIL_LINKS: 'true',
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASS: '',
  STORAGE_DRIVER: 'local',
  NEXT_TELEMETRY_DISABLED: '1',
  PORT: String(port),
};

const child = spawn(process.execPath, [nextBin, 'start', '-p', String(port), '-H', host], {
  cwd: root,
  env,
  stdio: 'inherit',
});

const stop = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('exit', () => stop('SIGTERM'));
child.on('exit', (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
