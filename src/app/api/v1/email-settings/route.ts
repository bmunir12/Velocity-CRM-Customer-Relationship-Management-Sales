import { protectedRoute, readJson } from '@/lib/api';
import { smtpConfigSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { encryptSecret } from '@/lib/security';
import { resolveSmtpConfig } from '@/lib/mailer';
import { writeAudit, actorFromCtx } from '@/lib/audit';

function serializeConfig(cfg: {
  id: string; host: string; port: number; secure: boolean; username: string; fromName: string; fromEmail: string; isEnabled: boolean;
  lastTestedAt: Date | null; lastTestStatus: string | null; lastTestMessage: string | null; updatedAt: Date; passwordEncrypted: string;
} | null) {
  if (!cfg) return null;
  return {
    id: cfg.id, host: cfg.host, port: cfg.port, secure: cfg.secure, username: cfg.username,
    fromName: cfg.fromName, fromEmail: cfg.fromEmail, isEnabled: cfg.isEnabled,
    hasPassword: Boolean(cfg.passwordEncrypted), lastTestedAt: cfg.lastTestedAt, lastTestStatus: cfg.lastTestStatus, lastTestMessage: cfg.lastTestMessage, updatedAt: cfg.updatedAt,
  };
}

export const GET = protectedRoute(
  async (_req, ctx) => {
    const cfg = await prisma.smtpConfig.findUnique({ where: { organizationId: ctx.organizationId } });
    const effective = await resolveSmtpConfig(ctx.organizationId);
    return {
      config: serializeConfig(cfg),
      status: {
        configured: Boolean(effective),
        source: effective?.source ?? null,
        fromName: effective?.fromName ?? null,
        fromEmail: effective?.fromEmail ?? null,
        host: effective?.host ?? null,
      },
    };
  },
  { permission: ['settings.view', 'communications.manage'], anyPermission: ['settings.view', 'communications.manage'] },
);

export const PUT = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, smtpConfigSchema);
    const existing = await prisma.smtpConfig.findUnique({ where: { organizationId: ctx.organizationId } });
    let passwordEncrypted: string;
    if (input.password) passwordEncrypted = encryptSecret(input.password);
    else if (existing?.passwordEncrypted) passwordEncrypted = existing.passwordEncrypted;
    else passwordEncrypted = '';
    const data = {
      host: input.host.trim(), port: input.port, secure: input.secure ?? input.port === 465, username: input.username.trim(),
      passwordEncrypted, fromName: input.fromName.trim(), fromEmail: input.fromEmail.toLowerCase(), isEnabled: input.isEnabled ?? true,
    };
    const cfg = await prisma.smtpConfig.upsert({
      where: { organizationId: ctx.organizationId },
      update: { ...data, lastTestedAt: null, lastTestStatus: null, lastTestMessage: null },
      create: { organizationId: ctx.organizationId, ...data },
    });
    await writeAudit(actorFromCtx(ctx), {
      action: existing ? 'update' : 'create', module: 'email_settings', recordId: cfg.id, recordLabel: `${cfg.host}:${cfg.port}`,
      after: { host: cfg.host, port: cfg.port, secure: cfg.secure, username: cfg.username, fromEmail: cfg.fromEmail, isEnabled: cfg.isEnabled, passwordChanged: Boolean(input.password) },
    });
    return { config: serializeConfig(cfg), passwordUpdated: Boolean(input.password) };
  },
  { permission: ['settings.update', 'communications.manage'], anyPermission: ['settings.update', 'communications.manage'] },
);

export const DELETE = protectedRoute(
  async (_req, ctx) => {
    const existing = await prisma.smtpConfig.findUnique({ where: { organizationId: ctx.organizationId } });
    if (existing) {
      await prisma.smtpConfig.delete({ where: { id: existing.id } });
      await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'email_settings', recordId: existing.id, recordLabel: existing.host });
    }
    return { removed: Boolean(existing) };
  },
  { permission: ['settings.update', 'communications.manage'], anyPermission: ['settings.update', 'communications.manage'] },
);
