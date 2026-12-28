import { protectedRoute, readJson, ApiError } from '@/lib/api';
import { organizationUpdateSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { writeAudit, actorFromCtx, diffFields } from '@/lib/audit';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId } });
    if (!org) throw new ApiError(404, 'Organization not found.');
    const [members, activeMembers, leads, contacts, companies, deals, pipelines, customFields] = await Promise.all([
      prisma.organizationMember.count({ where: { organizationId: ctx.organizationId } }),
      prisma.organizationMember.count({ where: { organizationId: ctx.organizationId, status: 'ACTIVE' } }),
      prisma.lead.count({ where: { organizationId: ctx.organizationId, deletedAt: null } }),
      prisma.contact.count({ where: { organizationId: ctx.organizationId, deletedAt: null } }),
      prisma.company.count({ where: { organizationId: ctx.organizationId, deletedAt: null } }),
      prisma.deal.count({ where: { organizationId: ctx.organizationId, deletedAt: null } }),
      prisma.pipeline.count({ where: { organizationId: ctx.organizationId } }),
      prisma.customField.count({ where: { organizationId: ctx.organizationId } }),
    ]);
    return { organization: org, usage: { members, activeMembers, leads, contacts, companies, deals, pipelines, customFields } };
  },
  { permission: 'settings.view' },
);

export const PATCH = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, organizationUpdateSchema);
    const before = await prisma.organization.findUnique({ where: { id: ctx.organizationId } });
    if (!before) throw new ApiError(404, 'Organization not found.');
    const warm = input.scoringWarmThreshold ?? before.scoringWarmThreshold;
    const hot = input.scoringHotThreshold ?? before.scoringHotThreshold;
    if (warm >= hot) {
      throw new ApiError(422, 'The Hot threshold must be greater than the Warm threshold.', { scoringHotThreshold: 'Must be greater than the Warm threshold.' });
    }
    const updated = await prisma.organization.update({
      where: { id: ctx.organizationId },
      data: {
        name: input.name,
        logoUrl: input.logoUrl ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        website: input.website ?? null,
        industry: input.industry ?? null,
        addressLine1: input.addressLine1 ?? null,
        addressLine2: input.addressLine2 ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        country: input.country ?? null,
        postalCode: input.postalCode ?? null,
        currency: input.currency.toUpperCase(),
        timezone: input.timezone,
        dateFormat: input.dateFormat,
        fiscalYearStart: input.fiscalYearStart,
        scoringWarmThreshold: warm,
        scoringHotThreshold: hot,
      },
    });
    const diff = diffFields(
      { name: before.name, currency: before.currency, timezone: before.timezone, email: before.email, phone: before.phone, website: before.website },
      { name: updated.name, currency: updated.currency, timezone: updated.timezone, email: updated.email, phone: updated.phone, website: updated.website },
    );
    await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'organization', recordId: updated.id, recordLabel: updated.name, ...(diff ?? {}) });
    return { organization: updated };
  },
  { permission: 'settings.update' },
);
