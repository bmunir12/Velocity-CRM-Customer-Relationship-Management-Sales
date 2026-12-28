import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { testDatabaseUrl } from './env';

/**
 * Vitest global setup: apply migrations to the dedicated test database.
 * Requires PostgreSQL to be running (`npm run db:start` creates both databases).
 */
export default async function globalSetup(): Promise<void> {
  const url = testDatabaseUrl();
  const prismaCli = resolve(process.cwd(), 'node_modules/prisma/build/index.js');
  try {
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    });
  } catch (err) {
    const output = err instanceof Error && 'stderr' in err ? String((err as { stderr?: Buffer }).stderr ?? '') : '';
    throw new Error(
      `Could not prepare the test database (${url}). Is PostgreSQL running? Try "npm run db:start".\n${output.slice(-800)}`,
    );
  }
}
