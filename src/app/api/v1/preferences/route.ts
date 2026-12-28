import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { preferenceUpdateSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { parseJson } from '@/lib/utils';
import { DASHBOARD_WIDGETS } from '@/lib/constants';

function serialize(p: { theme: string; sidebarCollapsed: boolean; accent: string; density: string; dashboardWidgets: string; notificationPrefs: string; recentSearches: string }) {
  return {
    theme: p.theme,
    sidebarCollapsed: p.sidebarCollapsed,
    accent: p.accent,
    density: p.density,
    dashboardWidgets: parseJson<string[]>(p.dashboardWidgets, []),
    notificationPrefs: parseJson<Record<string, { inApp: boolean; email: boolean }>>(p.notificationPrefs, {}),
    recentSearches: parseJson<string[]>(p.recentSearches, []),
  };
}

export const GET = protectedRoute(
  async (_req, ctx) => {
    const pref = await prisma.userPreference.upsert({ where: { userId: ctx.user.id }, update: {}, create: { userId: ctx.user.id } });
    return serialize(pref);
  },
  { requireOrg: false },
);

export const PATCH = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, preferenceUpdateSchema);
    await prisma.userPreference.upsert({ where: { userId: ctx.user.id }, update: {}, create: { userId: ctx.user.id } });
    const data: Record<string, unknown> = {};
    if (input.theme !== undefined) data.theme = input.theme;
    if (input.sidebarCollapsed !== undefined) data.sidebarCollapsed = input.sidebarCollapsed;
    if (input.accent !== undefined) data.accent = input.accent;
    if (input.density !== undefined) data.density = input.density;
    if (input.dashboardWidgets !== undefined) {
      const valid = input.dashboardWidgets.filter((id) => DASHBOARD_WIDGETS.some((w) => w.id === id));
      data.dashboardWidgets = JSON.stringify(Array.from(new Set(valid)));
    }
    if (input.notificationPrefs !== undefined) data.notificationPrefs = JSON.stringify(input.notificationPrefs);
    if (input.recentSearches !== undefined) data.recentSearches = JSON.stringify(input.recentSearches);
    if (Object.keys(data).length === 0) throw new ApiError(400, 'Nothing to update.');
    const updated = await prisma.userPreference.update({ where: { userId: ctx.user.id }, data });
    return serialize(updated);
  },
  { requireOrg: false },
);
