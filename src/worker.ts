/**
 * Standalone background worker entry point.
 *   npx tsx src/worker.ts            → run one tick and exit
 *   npx tsx src/worker.ts --loop     → tick every WORKER_INTERVAL_MS (default 60s)
 *
 * In environments that only run the web process (e.g. serverless), configure a
 * scheduler to POST /api/v1/jobs/tick with the CRON_SECRET instead.
 */
import { runTick } from '@/lib/jobs';
import { prisma } from '@/lib/prisma';

const intervalMs = Number(process.env.WORKER_INTERVAL_MS || 60_000);
const loop = process.argv.includes('--loop');

async function once() {
  const summary = await runTick();
  // Structured single-line log for log collectors.
  process.stdout.write(
    JSON.stringify({
      level: 'info',
      scope: 'worker',
      at: summary.at,
      enqueued: summary.enqueued,
      processed: summary.jobs.processed,
      succeeded: summary.jobs.succeeded,
      failed: summary.jobs.failed,
      scans: summary.scans,
    }) + '\n',
  );
}

async function main() {
  if (!loop) {
    await once();
    await prisma.$disconnect();
    return;
  }
  let stopping = false;
  const stop = async () => {
    stopping = true;
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  while (!stopping) {
    try {
      await once();
    } catch (err) {
      process.stderr.write(JSON.stringify({ level: 'error', scope: 'worker', message: err instanceof Error ? err.message : String(err) }) + '\n');
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

main().catch(async (err) => {
  process.stderr.write(JSON.stringify({ level: 'error', scope: 'worker', message: err instanceof Error ? err.message : String(err) }) + '\n');
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
