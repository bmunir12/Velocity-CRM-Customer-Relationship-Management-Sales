import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { updateProfileSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { toSessionUser } from '@/lib/auth';
import { listUserOrganizations, sendVerificationEmail } from '@/lib/auth-service';
import { resolveSmtpConfig } from '@/lib/mailer';
import { parseJson } from '@/lib/utils';
import { writeAudit } from '@/lib/audit';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const [preference, organizations, unreadCount, smtp] = await Promise.all([
      prisma.userPreference.upsert({ where: { userId: ctx.user.id }, update: {}, create: { userId: ctx.user.id } }),
      listUserOrganizations(ctx.user.id),
      prisma.notification.count({ where: { organizationId: ctx.organizationId || '__none__', userId: ctx.user.id, readAt: null } }),
      ctx.organizationId ? resolveSmtpConfig(ctx.organizationId) : Promise.resolve(null),
    ]);
    const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    return {
      user: toSessionUser(user!),
      organization: ctx.organization,
      membership: ctx.membership,
      permissions: Array.from(ctx.permissions).sort(),
      organizations,
      preference: {
        theme: preference.theme,
        sidebarCollapsed: preference.sidebarCollapsed,
        accent: preference.accent,
        density: preference.density,
        dashboardWidgets: parseJson<string[]>(preference.dashboardWidgets, []),
        notificationPrefs: parseJson<Record<string, { inApp: boolean; email: boolean }>>(preference.notificationPrefs, {}),
        recentSearches: parseJson<string[]>(preference.recentSearches, []),
      },
      unreadNotifications: unreadCount,
      email: { configured: Boolean(smtp), source: smtp?.source ?? null, fromEmail: smtp?.fromEmail ?? null },
    };
  },
  { requireOrg: false },
);

export const PATCH = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, updateProfileSchema);
    const current = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    if (!current) throw new ApiError(404, 'Account not found.');
    const newEmail = input.email.toLowerCase();
    const emailChanged = newEmail !== current.email;
    if (emailChanged) {
      const taken = await prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } });
      if (taken) throw new ApiError(409, 'That email address is already in use.', { email: 'This email is already registered.' });
    }
    const updated = await prisma.user.update({
      where: { id: ctx.user.id },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        email: newEmail,
        phone: input.phone ?? null,
        jobTitle: input.jobTitle ?? null,
        timezone: input.timezone ?? current.timezone,
        avatarUrl: input.avatarUrl ?? null,
        ...(emailChanged ? { emailVerifiedAt: null } : {}),
      },
    });
    let verification: { delivered: boolean; url: string | null } | null = null;
    if (emailChanged) {
      verification = await sendVerificationEmail({ id: updated.id, email: updated.email, firstName: updated.firstName }, ctx.organizationId || null).catch(() => null);
    }
    if (ctx.organizationId) {
      await writeAudit(
        { organizationId: ctx.organizationId, userId: ctx.user.id, actorName: `${ctx.user.firstName} ${ctx.user.lastName}`, actorEmail: ctx.user.email, ip: ctx.ip },
        { action: 'update', module: 'profile', recordId: ctx.user.id, recordLabel: updated.email, after: { firstName: updated.firstName, lastName: updated.lastName, email: updated.email, phone: updated.phone, jobTitle: updated.jobTitle } },
      );
    }
    return { user: toSessionUser(updated), emailChanged, verification };
  },
  { requireOrg: false },
);
