import 'server-only';
import { prisma } from '@/lib/prisma';
import { deliverMail, resolveSmtpConfig, type MailMessage } from '@/lib/mailer';

export interface TrackedEmailInput {
  organizationId: string;
  userId: string;
  to: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  bodyHtml: string;
  bodyText?: string | null;
  leadId?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  quoteId?: string | null;
}

/**
 * Persist an email in the communication history and attempt real SMTP delivery.
 * The status reflects what actually happened: SENT only when the SMTP server
 * accepted the message, FAILED (with the real error) otherwise. No fake
 * delivery or tracking.
 */
export async function sendTrackedEmail(input: TrackedEmailInput) {
  const record = await prisma.email.create({
    data: {
      organizationId: input.organizationId,
      userId: input.userId,
      to: input.to,
      cc: input.cc || null,
      bcc: input.bcc || null,
      subject: input.subject,
      bodyHtml: input.bodyHtml,
      bodyText: input.bodyText || null,
      status: 'QUEUED',
      leadId: input.leadId || null,
      contactId: input.contactId || null,
      companyId: input.companyId || null,
      dealId: input.dealId || null,
      quoteId: input.quoteId || null,
    },
  });

  const cfg = await resolveSmtpConfig(input.organizationId);
  if (!cfg) {
    return prisma.email.update({
      where: { id: record.id },
      data: {
        status: 'FAILED',
        error: 'Email provider is not configured. An administrator can configure SMTP in Settings → Email.',
      },
    });
  }

  const msg: MailMessage = {
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject,
    html: input.bodyHtml,
    text: input.bodyText,
  };
  const result = await deliverMail(cfg, msg);
  return prisma.email.update({
    where: { id: record.id },
    data: result.delivered
      ? { status: 'SENT', messageId: result.messageId, sentAt: new Date(), error: null }
      : { status: 'FAILED', error: result.error || 'Delivery failed' },
  });
}
