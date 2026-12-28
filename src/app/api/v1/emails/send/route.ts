import { protectedRoute, readJson, ApiError, jsonCreated } from '@/lib/api';
import { emailSendSchema } from '@/lib/validation';
import { sendTrackedEmail } from '@/lib/email-service';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

async function assertLinked(ctx: { organizationId: string }, input: { leadId?: string | null; contactId?: string | null; companyId?: string | null; dealId?: string | null; quoteId?: string | null }) {
  for (const [key, model] of [['leadId', 'lead'], ['contactId', 'contact'], ['companyId', 'company'], ['dealId', 'deal'], ['quoteId', 'quote']] as const) {
    const value = input[key];
    if (!value) continue;
    const row = await (prisma as unknown as Record<string, { findFirst: (a: unknown) => Promise<unknown> }>)[model].findFirst({ where: { id: value, organizationId: ctx.organizationId }, select: { id: true } });
    if (!row) throw new ApiError(422, `The linked ${model} was not found.`, { [key]: `Select an existing ${model}.` });
  }
}

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, emailSendSchema);
    await assertLinked(ctx, input);
    const email = await sendTrackedEmail({
      organizationId: ctx.organizationId,
      userId: ctx.user.id,
      ...input,
      bodyText: null,
    });
    const delivered = email.status === 'SENT';
    await writeAudit(actorFromCtx(ctx), {
      action: 'send',
      module: 'communications',
      recordId: email.id,
      recordLabel: input.subject,
      after: { to: input.to, delivered, status: email.status, error: email.error ?? null },
    });
    return jsonCreated({ email, delivered, message: delivered ? 'Email sent.' : `Email was not delivered: ${email.error || 'SMTP delivery failed.'}` });
  },
  { permission: ['communications.send'] },
);
