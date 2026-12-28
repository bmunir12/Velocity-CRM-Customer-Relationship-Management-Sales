import { publicRoute, ApiError } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { hashToken } from '@/lib/security';
import { resolveSmtpConfig } from '@/lib/mailer';

/** Public: inspect an invitation token so the accept page can show who invited the visitor. */
export const GET = publicRoute(async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get('token');
  if (!token) throw new ApiError(400, 'Invitation token is missing.');
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { organization: { select: { id: true, name: true, logoUrl: true } }, role: { select: { id: true, name: true } }, invitedBy: { select: { firstName: true, lastName: true } } },
  });
  if (!invitation) return { valid: false, reason: 'This invitation link is not valid.' };
  if (invitation.status === 'ACCEPTED') return { valid: false, reason: 'This invitation has already been accepted.' };
  if (invitation.status !== 'PENDING') return { valid: false, reason: 'This invitation has been revoked.' };
  if (invitation.expiresAt < new Date()) return { valid: false, reason: 'This invitation has expired. Ask your administrator to resend it.' };
  const existingUser = await prisma.user.findUnique({ where: { email: invitation.email }, select: { id: true, firstName: true, lastName: true } });
  return {
    valid: true,
    email: invitation.email,
    organizationName: invitation.organization.name,
    organizationLogoUrl: invitation.organization.logoUrl,
    roleName: invitation.role.name,
    invitedByName: invitation.invitedBy ? `${invitation.invitedBy.firstName} ${invitation.invitedBy.lastName}` : null,
    expiresAt: invitation.expiresAt,
    existingUser: Boolean(existingUser),
    emailConfigured: Boolean(await resolveSmtpConfig(invitation.organizationId)),
  };
});
