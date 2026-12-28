import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Playwright transpiles this file to CommonJS, so the project root is the working directory.
const root = resolve(process.cwd());

/**
 * Global setup for the Playwright journey suite.
 *
 * 1. Re-seeds the development database so every run starts from the same
 *    deterministic demo workspace (Velocity Demo + Lumen Labs).
 * 2. Makes sure a production build exists (`next build`) for `next start`.
 *
 * The database must already be running (`npm run db:start`). The web server is
 * started by Playwright's `webServer` option via `scripts/e2e-server.mjs`.
 */
export default async function globalSetup() {
  // Sessions are wiped by the seed below, so cached browser sessions must go too.
  rmSync(join(root, 'e2e', '.auth'), { recursive: true, force: true });

  // Load .env ourselves (Playwright does not load Next.js env files).
  const envFile = join(root, '.env');
  const fileEnv: Record<string, string> = {};
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      fileEnv[key] = value;
    }
  }
  const env: NodeJS.ProcessEnv = {
    ...fileEnv,
    ...process.env,
    DATABASE_URL: process.env.E2E_DATABASE_URL || process.env.DATABASE_URL || fileEnv.DATABASE_URL,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    ALLOW_DEV_EMAIL_LINKS: 'true',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
  };

  console.log('[e2e] Seeding the demo workspace (deterministic reset)…');
  try {
    const out = execFileSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'prisma/seed.ts'], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 240_000,
    });
    const summary = out
      .split(/\r?\n/)
      .filter((l) => /seeded|done|summary|complete/i.test(l))
      .slice(-3)
      .join(' | ');
    console.log(`[e2e] Seed complete.${summary ? ` ${summary}` : ''}`);
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    console.error('[e2e] Database seed failed. Is PostgreSQL running? Try `npm run db:start`.\n', e.stdout || '', e.stderr || '', e.message || '');
    throw err;
  }

  // Build only when there is no build or when E2E_REBUILD=1 forces it.
  const buildId = join(root, '.next', 'BUILD_ID');
  if (process.env.E2E_REBUILD === '1' || !existsSync(buildId)) {
    console.log('[e2e] Building the production bundle (`next build`)…');
    execFileSync(process.execPath, [join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'build'], {
      cwd: root,
      env,
      stdio: 'inherit',
      timeout: 600_000,
    });
  }
}
