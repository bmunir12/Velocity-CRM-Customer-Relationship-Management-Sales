import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { invitationCreateSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { generateToken, hashToken } from '@/lib/security';
import { sendSystemEmail, wrapEmailHtml, escapeHtml } from '@/lib/mailer';
import { appUrl, shouldExposeDevLinks } from '@/lib/auth-service';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const invitations = await prisma.invitation.findMany({
      where: { organizationId: ctx.organizationId },
      include: { role: { select: { id: true, name: true } }, invitedBy: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return invitations.map((i) => ({ ...i, isExpired: i.status === 'PENDING' && i.expiresAt < new Date() }));
  },
  { permission: 'users.view' },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, invitationCreateSchema);
    const email = input.email.toLowerCase();
    const role = await prisma.role.findFirst({ where: { id: input.roleId, organizationId: ctx.organizationId } });
    if (!role) throw new ApiError(422, 'Select a valid role.', { roleId: 'Role not found.' });
    if (role.name === 'Organization Owner') throw new ApiError(422, 'The Organization Owner role cannot be assigned through invitations.', { roleId: 'Choose a different role.' });

    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { organizationId: ctx.organizationId } } },
    });
    if (existingUser?.memberships.length) {
      throw new ApiError(409, 'That person is already a member of this organization.', { email: 'Already a member.' });
    }
    const pendingSame = await prisma.invitation.findFirst({ where: { organizationId: ctx.organizationId, email, status: 'PENDING' } });
    if (pendingSame) {
      await prisma.invitation.update({ where: { id: pendingSame.id }, data: { status: 'REVOKED', acceptedAt: null } });
    }

    const token = generateToken(32);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const invitation = await prisma.invitation.create({
      data: {
        organizationId: ctx.organizationId,
        email,
        roleId: role.id,
        invitedById: ctx.user.id,
        tokenHash: hashToken(token),
        expiresAt,
      },
      include: { role: { select: { id: true, name: true } }, invitedBy: { select: { id: true, firstName: true, lastName: true } } },
    });

    const inviteUrl = `${appUrl()}/accept-invitation?token=${token}`;
    const delivery = await sendSystemEmail(
      {
        to: email,
        subject: `You're invited to join ${ctx.organization?.name || 'Velocity CRM'}`,
        html: wrapEmailHtml(
          `You're invited to join ${ctx.organization?.name || 'Velocity CRM'}`,
          `<p>Hi,</p><p><strong>${escapeHtml(`${ctx.user.firstName} ${ctx.user.lastName}`)}</strong> invited you to join <strong>${escapeHtml(ctx.organization?.name || 'their team')}</strong> on Velocity CRM as <strong>${escapeHtml(role.name)}</strong>.</p><p><a href="${escapeHtml(inviteUrl)}" style="display:inline-block;background:#7657F6;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;">Accept invitation</a></p><p style="font-size:12px;color:#64748B;">This invitation expires in 7 days.</p>`,
          appUrl(),
        ),
      },
      { organizationId: ctx.organizationId },
    ).catch(() => ({ delivered: false, skipped: true }));

    await writeAudit(actorFromCtx(ctx), { action: 'invite', module: 'users', recordId: invitation.id, recordLabel: email, after: { role: role.name, emailDelivered: delivery.delivered } });

    return jsonCreated({
      invitation: { id: invitation.id, email: invitation.email, role: invitation.role, status: invitation.status, expiresAt: invitation.expiresAt, createdAt: invitation.createdAt, invitedBy: invitation.invitedBy },
      emailDelivered: delivery.delivered,
      inviteUrl: delivery.delivered || !shouldExposeDevLinks() ? null : inviteUrl,
    });
  },
  { permission: 'users.manage' },
);
