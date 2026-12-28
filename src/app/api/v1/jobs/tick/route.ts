import { publicRoute, ApiError } from '@/lib/api';
import { runTick } from '@/lib/jobs';
import { hasPermission } from '@/lib/rbac';

/**
 * Run one worker cycle (scheduled scans + queued jobs). Callable by an
 * organization administrator from the UI or by an external scheduler that
 * sends `x-cron-secret: $CRON_SECRET`.
 */
export const POST = publicRoute(async (req, ctx) => {
  const secret = process.env.CRON_SECRET || process.env.JOBS_TICK_SECRET || '';
  const provided = req.headers.get('x-cron-secret') || '';
  const validSecret = Boolean(secret) && provided === secret;
  const validUser = Boolean(ctx && ctx.organizationId && hasPermission(ctx.permissions, 'settings.update'));
  if (!validSecret && !validUser) {
    throw new ApiError(403, 'You do not have permission to run the job scheduler.');
  }
  const summary = await runTick();
  return summary;
});
