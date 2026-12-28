import 'server-only';
import { prisma } from '@/lib/prisma';
import { DEFAULT_NOTIFICATION_PREFS } from '@/lib/constants';
import { parseJson, fullName } from '@/lib/utils';
import { resolveSmtpConfig, sendSystemEmail, escapeHtml, wrapEmailHtml } from '@/lib/mailer';

export interface NotifyInput {
  organizationId: string;
  userId: string;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  /** Force-skip the email copy even if user preferences enable it. */
  skipEmail?: boolean;
}

/**
 * Create an in-app notification (respecting the user's notification preferences)
 * and optionally send an email copy when the user enabled email for that type.
 */
export async function createNotification(input: NotifyInput): Promise<void> {
  if (!input.userId) return;
  try {
    const prefRow = await prisma.userPreference.findUnique({ where: { userId: input.userId } });
    const prefs = parseJson<Record<string, { inApp?: boolean; email?: boolean }>>(prefRow?.notificationPrefs, {});
    const pref = prefs[input.type] ?? DEFAULT_NOTIFICATION_PREFS[input.type] ?? { inApp: true, email: false };

    if (pref.inApp !== false) {
      await prisma.notification.create({
        data: {
          organizationId: input.organizationId,
          userId: input.userId,
          type: input.type,
          title: input.title,
          body: input.body ?? null,
          link: input.link ?? null,
        },
      });
    }

    if (pref.email && !input.skipEmail) {
      const cfg = await resolveSmtpConfig(input.organizationId);
      if (cfg) {
        const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { email: true, firstName: true } });
        if (user?.email) {
          const appUrl = process.env.APP_URL || 'http://localhost:3000';
          const link = input.link ? `${appUrl}${input.link}` : null;
          await sendSystemEmail(
            {
              to: user.email,
              subject: `${input.title} — Velocity CRM`,
              html: wrapEmailHtml(
                input.title,
                `<p>Hi ${escapeHtml(user.firstName)},</p><p>${escapeHtml(input.body || input.title)}</p>${
                  link ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#7657F6;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;">View in Velocity CRM</a></p>` : ''
                }`,
                appUrl,
              ),
            },
            { organizationId: input.organizationId },
          );
        }
      }
    }
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', scope: 'notifications', message: err instanceof Error ? err.message : String(err) }));
  }
}

export async function notifyUsers(
  organizationId: string,
  userIds: Array<string | null | undefined>,
  payload: { type: string; title: string; body?: string | null; link?: string | null },
): Promise<void> {
  const unique = Array.from(new Set(userIds.filter((id): id is string => Boolean(id))));
  for (const userId of unique) {
    await createNotification({ organizationId, userId, ...payload });
  }
}

/** Notify all active members holding one of the given role names (e.g. managers & admins). */
export async function notifyRoles(
  organizationId: string,
  roleNames: string[],
  payload: { type: string; title: string; body?: string | null; link?: string | null },
): Promise<string[]> {
  const members = await prisma.organizationMember.findMany({
    where: { organizationId, status: 'ACTIVE', role: { name: { in: roleNames } } },
    select: { userId: true },
  });
  const ids = members.map((m) => m.userId);
  await notifyUsers(organizationId, ids, payload);
  return ids;
}

export function nameOf(user: { firstName: string; lastName: string } | null | undefined): string {
  return user ? fullName(user.firstName, user.lastName) : 'Someone';
}
