import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { scoringRuleSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { SCORING_FIELDS } from '@/lib/scoring';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const GET = protectedRoute(
  async (_req, ctx) => {
    const [rules, org] = await Promise.all([
      prisma.leadScoringRule.findMany({ where: { organizationId: ctx.organizationId }, orderBy: [{ createdAt: 'asc' }] }),
      prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { scoringWarmThreshold: true, scoringHotThreshold: true } }),
    ]);
    return {
      rules,
      fields: SCORING_FIELDS,
      thresholds: { warm: org?.scoringWarmThreshold ?? 30, hot: org?.scoringHotThreshold ?? 60 },
    };
  },
  { permission: ['scoring.view', 'leads.view'], anyPermission: ['scoring.view', 'leads.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, scoringRuleSchema);
    if (!SCORING_FIELDS.some((f) => f.value === input.field)) {
      throw new ApiError(422, 'Select a valid scoring field.', { field: 'Select a valid field.' });
    }
    const count = await prisma.leadScoringRule.count({ where: { organizationId: ctx.organizationId } });
    if (count >= 60) throw new ApiError(422, 'You can have at most 60 scoring rules.');
    const rule = await prisma.leadScoringRule.create({
      data: {
        organizationId: ctx.organizationId,
        name: input.name,
        field: input.field,
        operator: input.operator,
        value: input.value ?? null,
        points: input.points,
        isActive: input.isActive ?? true,
      },
    });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'scoring', recordId: rule.id, recordLabel: rule.name, after: { field: rule.field, operator: rule.operator, points: rule.points } });
    return jsonCreated(rule);
  },
  { permission: ['scoring.manage'] },
);
