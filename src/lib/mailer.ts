import 'server-only';
import nodemailer, { type Transporter } from 'nodemailer';
import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/security';

export interface MailMessage {
  to: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  html: string;
  text?: string | null;
}

export interface TransportConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  fromEmail: string;
  source: 'organization' | 'environment';
}

export interface DeliveryResult {
  delivered: boolean;
  messageId?: string;
  error?: string;
  skipped?: boolean;
}

/** Returns the SMTP configuration for an organization (org-level first, then environment). */
export async function resolveSmtpConfig(organizationId?: string | null): Promise<TransportConfig | null> {
  if (organizationId) {
    const cfg = await prisma.smtpConfig.findUnique({ where: { organizationId } });
    if (cfg && cfg.isEnabled && cfg.host && cfg.username && cfg.passwordEncrypted) {
      const password = decryptSecret(cfg.passwordEncrypted);
      if (password) {
        return {
          host: cfg.host,
          port: cfg.port,
          secure: cfg.secure,
          username: cfg.username,
          password,
          fromName: cfg.fromName,
          fromEmail: cfg.fromEmail,
          source: 'organization',
        };
      }
    }
  }
  if (process.env.SMTP_HOST) {
    const from = process.env.SMTP_FROM || 'Velocity CRM <no-reply@velocitycrm.local>';
    const match = /^(.*)<(.+)>$/.exec(from.trim());
    return {
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      username: process.env.SMTP_USER || '',
      password: process.env.SMTP_PASS || '',
      fromName: match ? match[1].trim().replace(/^"|"$/g, '') : 'Velocity CRM',
      fromEmail: match ? match[2].trim() : from.trim(),
      source: 'environment',
    };
  }
  return null;
}

function createTransporter(cfg: TransportConfig): Transporter {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.username ? { user: cfg.username, pass: cfg.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/** Send a real email through SMTP. Never reports success unless the SMTP server accepted the message. */
export async function deliverMail(cfg: TransportConfig, msg: MailMessage): Promise<DeliveryResult> {
  try {
    const transporter = createTransporter(cfg);
    const info = await transporter.sendMail({
      from: `${cfg.fromName} <${cfg.fromEmail}>`,
      to: msg.to,
      cc: msg.cc || undefined,
      bcc: msg.bcc || undefined,
      subject: msg.subject,
      html: msg.html,
      text: msg.text || undefined,
    });
    return { delivered: true, messageId: info.messageId };
  } catch (err) {
    return { delivered: false, error: err instanceof Error ? err.message : 'Unknown SMTP error' };
  }
}

/** Test an SMTP configuration by verifying the connection and credentials. */
export async function testSmtpConfig(cfg: TransportConfig): Promise<{ ok: boolean; message: string }> {
  try {
    const transporter = createTransporter(cfg);
    await transporter.verify();
    return { ok: true, message: 'Connection verified — the SMTP server accepted the credentials.' };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Unknown SMTP error' };
  }
}

/**
 * Send a system email (verification, password reset, invitation, notifications).
 * Uses environment SMTP (or organization SMTP when an organizationId is given).
 * When no provider is configured the email is NOT sent — the caller is told so explicitly.
 */
export async function sendSystemEmail(
  msg: MailMessage,
  opts: { organizationId?: string | null } = {},
): Promise<DeliveryResult> {
  const cfg = await resolveSmtpConfig(opts.organizationId);
  if (!cfg) {
    console.info(JSON.stringify({ level: 'info', scope: 'mailer', message: 'Email not sent — no SMTP provider configured', to: msg.to, subject: msg.subject }));
    return { delivered: false, skipped: true, error: 'Email provider is not configured.' };
  }
  return deliverMail(cfg, msg);
}

/** Escape user-provided text before embedding it in an HTML email. */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function wrapEmailHtml(title: string, bodyHtml: string, appUrl?: string): string {
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#F5F7FC;font-family:Inter,Arial,sans-serif;color:#172033;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #E5EAF2;border-radius:16px;">
    <tr><td style="padding:24px 28px 8px 28px;">
      <div style="font-size:18px;font-weight:700;color:#10172A;">Velocity CRM</div>
    </td></tr>
    <tr><td style="padding:8px 28px 24px 28px;">
      <h1 style="font-size:20px;margin:0 0 12px 0;color:#172033;">${escapeHtml(title)}</h1>
      <div style="font-size:14px;line-height:1.6;color:#334155;">${bodyHtml}</div>
    </td></tr>
    <tr><td style="padding:16px 28px;border-top:1px solid #E5EAF2;font-size:12px;color:#5F6C82;">
      Sent by Velocity CRM${appUrl ? ` · <a href="${escapeHtml(appUrl)}" style="color:#5145CD;">Open Velocity CRM</a>` : ''}
    </td></tr>
  </table>
</body></html>`;
}
