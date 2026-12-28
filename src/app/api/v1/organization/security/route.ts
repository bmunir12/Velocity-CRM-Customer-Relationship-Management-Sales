import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { securitySettingsSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const org = await prisma.organization.findUnique({
      where: { id: ctx.organizationId },
      select: { sessionDurationHours: true, passwordMinLength: true, passwordRequireNumber: true, passwordRequireMixedCase: true, maxLoginAttempts: true, lockoutMinutes: true },
    });
    if (!org) throw new ApiError(404, 'Organization not found.');
    return org;
  },
  { permission: 'settings.view' },
);

export const PATCH = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, securitySettingsSchema);
    const updated = await prisma.organization.update({ where: { id: ctx.organizationId }, data: input });
    await writeAudit(actorFromCtx(ctx), {
      action: 'update',
      module: 'security_settings',
      recordId: updated.id,
      recordLabel: 'Security settings',
      after: { ...input },
    });
    return {
      sessionDurationHours: updated.sessionDurationHours,
      passwordMinLength: updated.passwordMinLength,
      passwordRequireNumber: updated.passwordRequireNumber,
      passwordRequireMixedCase: updated.passwordRequireMixedCase,
      maxLoginAttempts: updated.maxLoginAttempts,
      lockoutMinutes: updated.lockoutMinutes,
    };
  },
  { permission: 'settings.update' },
);
