import { protectedRoute, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/security';
import { resolveSmtpConfig, testSmtpConfig } from '@/lib/mailer';
import { writeAudit, actorFromCtx } from '@/lib/audit';

/** Verify the saved SMTP configuration with a real connection check (or the environment fallback). */
export const POST = protectedRoute(
  async (_req, ctx) => {
    const cfg = await prisma.smtpConfig.findUnique({ where: { organizationId: ctx.organizationId } });
    if (!cfg) {
      const effective = await resolveSmtpConfig(ctx.organizationId);
      if (!effective) throw new ApiError(422, 'No SMTP configuration is saved yet. Save your SMTP settings first.');
      const result = await testSmtpConfig(effective);
      return { ok: result.ok, message: result.message, testedAt: new Date().toISOString(), source: effective.source };
    }
    const password = decryptSecret(cfg.passwordEncrypted);
    if (!password) throw new ApiError(422, 'The saved SMTP password could not be read. Re-enter the password and save again.');
    const result = await testSmtpConfig({
      host: cfg.host, port: cfg.port, secure: cfg.secure, username: cfg.username, password,
      fromName: cfg.fromName, fromEmail: cfg.fromEmail, source: 'organization',
    });
    await prisma.smtpConfig.update({
      where: { id: cfg.id },
      data: { lastTestedAt: new Date(), lastTestStatus: result.ok ? 'SUCCESS' : 'FAILED', lastTestMessage: result.message.slice(0, 500) },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'test', module: 'email_settings', recordId: cfg.id, recordLabel: `${cfg.host}:${cfg.port}`, after: { ok: result.ok, message: result.message } });
    return { ok: result.ok, message: result.message, testedAt: new Date().toISOString(), source: 'organization' };
  },
  { permission: ['settings.update', 'communications.manage'], anyPermission: ['settings.update', 'communications.manage'] },
);
