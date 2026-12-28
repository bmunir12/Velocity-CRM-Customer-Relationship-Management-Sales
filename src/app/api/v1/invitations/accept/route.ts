import { publicRoute, ApiError } from '@/lib/api';
import { acceptInvitationSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { hashToken, hashPassword, validatePasswordPolicy } from '@/lib/security';
import { getClientIp, getUserAgent, toSessionUser } from '@/lib/auth';
import { startSession, passwordPolicyFromOrg } from '@/lib/auth-service';
import { writeAudit } from '@/lib/audit';

/**
 * Accept an invitation. Works for two cases:
 *  - Signed-in existing user: joins the inviter's organization (only the token is needed).
 *  - New user: creates an account with the supplied name + password and joins.
 */
export const POST = publicRoute(async (req, ctx) => {
  const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw.token !== 'string' || raw.token.length < 10) {
    throw new ApiError(422, 'The invitation token is missing.', { token: 'Missing invitation token.' });
  }
  const token = raw.token;
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { organization: true, role: true },
  });
  if (!invitation) throw new ApiError(404, 'This invitation link is not valid.');
  if (invitation.status === 'ACCEPTED') throw new ApiError(409, 'This invitation has already been accepted.');
  if (invitation.status !== 'PENDING') throw new ApiError(410, 'This invitation has been revoked.');
  if (invitation.expiresAt < new Date()) throw new ApiError(410, 'This invitation has expired. Ask your administrator to resend it.');

  const ip = getClientIp(req);
  const roleAllowed = await prisma.role.findFirst({ where: { id: invitation.roleId, organizationId: invitation.organizationId } });
  if (!roleAllowed) throw new ApiError(409, 'The role for this invitation no longer exists.');

  // Case 1: already signed in
  if (ctx && ctx.user) {
    if (ctx.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new ApiError(403, `This invitation was sent to ${invitation.email}. Sign in with that email address to accept it.`);
    }
    const existingMembership = await prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId: invitation.organizationId, userId: ctx.user.id } },
    });
    if (existingMembership) {
      if (existingMembership.status !== 'ACTIVE') {
        await prisma.organizationMember.update({ where: { id: existingMembership.id }, data: { status: 'ACTIVE', roleId: invitation.roleId } });
      }
    } else {
      await prisma.organizationMember.create({ data: { organizationId: invitation.organizationId, userId: ctx.user.id, roleId: invitation.roleId, status: 'ACTIVE' } });
    }
    await prisma.invitation.update({ where: { id: invitation.id }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
    await prisma.session.update({ where: { id: ctx.sessionId }, data: { activeOrganizationId: invitation.organizationId } });
    await writeAudit(
      { organizationId: invitation.organizationId, userId: ctx.user.id, actorName: `${ctx.user.firstName} ${ctx.user.lastName}`, actorEmail: ctx.user.email, ip },
      { action: 'accept_invitation', module: 'users', recordId: invitation.id, recordLabel: ctx.user.email, after: { role: invitation.role.name } },
    );
    return { joined: true, createdAccount: false, organization: { id: invitation.organization.id, name: invitation.organization.name }, role: invitation.role.name };
  }

  // Case 2: new account
  const parsed = acceptInvitationSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || '_form';
      if (!errors[key]) errors[key] = issue.message;
    }
    throw new ApiError(422, 'Please correct the highlighted fields.', errors);
  }
  const input = parsed.data;
  const email = invitation.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new ApiError(409, 'An account already exists for this email. Sign in first, then open the invitation link again.', { _form: 'Sign in to accept this invitation.' });
  }
  const policyMsg = validatePasswordPolicy(input.password, passwordPolicyFromOrg(invitation.organization));
  if (policyMsg) throw new ApiError(422, policyMsg, { password: policyMsg });

  const passwordHash = await hashPassword(input.password);
  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        timezone: invitation.organization.timezone || 'UTC',
        emailVerifiedAt: new Date(),
        lastLoginAt: new Date(),
      },
    });
    await tx.organizationMember.create({ data: { organizationId: invitation.organizationId, userId: user.id, roleId: invitation.roleId, status: 'ACTIVE' } });
    await tx.invitation.update({ where: { id: invitation.id }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
    await tx.userPreference.create({ data: { userId: user.id } }).catch(() => {});
    return user;
  });

  await startSession(result.id, invitation.organizationId, {
    ip,
    userAgent: getUserAgent(req),
    durationHours: invitation.organization.sessionDurationHours,
  });
  await writeAudit(
    { organizationId: invitation.organizationId, userId: result.id, actorName: `${result.firstName} ${result.lastName}`, actorEmail: result.email, ip },
    { action: 'accept_invitation', module: 'users', recordId: invitation.id, recordLabel: result.email, after: { role: invitation.role.name } },
  );
  return {
    joined: true,
    createdAccount: true,
    user: toSessionUser(result),
    organization: { id: invitation.organization.id, name: invitation.organization.name },
    role: invitation.role.name,
  };
});
