import { publicRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { registerSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/security';
import { getClientIp, getUserAgent, toSessionUser } from '@/lib/auth';
import { ensurePermissions, setupOrganization } from '@/lib/org-setup';
import { startSession, sendVerificationEmail } from '@/lib/auth-service';
import { slugify } from '@/lib/utils';
import { rateLimit } from '@/lib/rate-limit';

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name).slice(0, 40) || 'org';
  let candidate = base;
  for (let i = 0; i < 50; i++) {
    const exists = await prisma.organization.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!exists) return candidate;
    candidate = `${base}-${i + 2}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export const POST = publicRoute(async (req) => {
  const ip = getClientIp(req);
  const rl = rateLimit(`register:${ip ?? 'unknown'}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) throw new ApiError(429, 'Too many registration attempts. Please wait a few minutes and try again.');

  const input = await readJson(req, registerSchema);
  const email = input.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists. Sign in instead.', { email: 'This email is already registered.' });
  }

  await ensurePermissions();
  const passwordHash = await hashPassword(input.password);
  const slug = await uniqueSlug(input.organizationName);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        timezone: input.timezone || 'UTC',
        lastLoginAt: new Date(),
      },
    });
    const org = await tx.organization.create({
      data: {
        name: input.organizationName.trim(),
        slug,
        industry: input.industry ?? null,
        country: input.country ?? null,
        currency: (input.currency || 'USD').toUpperCase(),
        timezone: input.timezone || 'UTC',
      },
    });
    const setup = await setupOrganization(tx, org.id);
    const roleName = 'Organization Owner';
    await tx.organizationMember.create({
      data: { organizationId: org.id, userId: user.id, roleId: setup.roleIds[roleName], title: 'Owner' },
    });
    await tx.userPreference.create({ data: { userId: user.id } });
    await tx.loginHistory.create({
      data: { userId: user.id, email, success: true, ipAddress: ip, userAgent: getUserAgent(req), reason: 'register' },
    });
    return { user, org, roleName };
  });

  const verification = await sendVerificationEmail(created.user, created.org.id).catch(() => ({ delivered: false, skipped: true, error: 'Verification email could not be sent', url: null }));
  await startSession(created.user.id, created.org.id, {
    ip,
    userAgent: getUserAgent(req),
    durationHours: created.org.sessionDurationHours,
  });

  const user = toSessionUser(created.user);
  return jsonCreated({
    user: { ...user, emailVerified: false },
    organization: created.org,
    role: created.roleName,
    verification,
  });
});
