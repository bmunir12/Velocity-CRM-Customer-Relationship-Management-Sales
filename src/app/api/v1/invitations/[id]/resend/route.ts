import { protectedRoute, notFound, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { generateToken, hashToken } from '@/lib/security';
import { sendSystemEmail, wrapEmailHtml, escapeHtml } from '@/lib/mailer';
import { appUrl, shouldExposeDevLinks } from '@/lib/auth-service';

export const POST = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const invitation = await prisma.invitation.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, include: { role: true } });
    if (!invitation) throw notFound('Invitation not found.');
    if (invitation.status === 'ACCEPTED') throw new ApiError(409, 'This invitation has already been accepted.');
    const token = generateToken(32);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.invitation.update({ where: { id: invitation.id }, data: { tokenHash: hashToken(token), expiresAt, status: 'PENDING' } });

    const inviteUrl = `${appUrl()}/accept-invitation?token=${token}`;
    const delivery = await sendSystemEmail(
      {
        to: invitation.email,
        subject: `Reminder: you're invited to join ${ctx.organization?.name || 'Velocity CRM'}`,
        html: wrapEmailHtml(
          `You're invited to join ${ctx.organization?.name || 'Velocity CRM'}`,
          `<p>Hi,</p><p><strong>${escapeHtml(`${ctx.user.firstName} ${ctx.user.lastName}`)}</strong> invited you to join <strong>${escapeHtml(ctx.organization?.name || 'their team')}</strong> on Velocity CRM as <strong>${escapeHtml(invitation.role.name)}</strong>.</p><p><a href="${escapeHtml(inviteUrl)}" style="display:inline-block;background:#7657F6;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;">Accept invitation</a></p><p style="font-size:12px;color:#64748B;">This invitation expires in 7 days.</p>`,
          appUrl(),
        ),
      },
      { organizationId: ctx.organizationId },
    ).catch(() => ({ delivered: false, skipped: true }));

    return {
      id: invitation.id,
      emailDelivered: delivery.delivered,
      inviteUrl: delivery.delivered || !shouldExposeDevLinks() ? null : inviteUrl,
      expiresAt,
    };
  },
  { permission: 'users.manage' },
);
