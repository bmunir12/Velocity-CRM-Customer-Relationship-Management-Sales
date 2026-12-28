import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { scoringRuleSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { SCORING_FIELDS } from '@/lib/scoring';
import { writeAudit, actorFromCtx } from '@/lib/audit';

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.leadScoringRule.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Scoring rule not found.');
    const input = await readJson(req, scoringRuleSchema.partial());
    if (input.field && !SCORING_FIELDS.some((f) => f.value === input.field)) {
      throw new ApiError(422, 'Select a valid scoring field.', { field: 'Select a valid field.' });
    }
    const rule = await prisma.leadScoringRule.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.field !== undefined ? { field: input.field } : {}),
        ...(input.operator !== undefined ? { operator: input.operator } : {}),
        ...(input.value !== undefined ? { value: input.value ?? null } : {}),
        ...(input.points !== undefined ? { points: input.points } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await writeAudit(actorFromCtx(ctx), {
      action: 'update',
      module: 'scoring',
      recordId: rule.id,
      recordLabel: rule.name,
      before: { name: existing.name, field: existing.field, operator: existing.operator, value: existing.value, points: existing.points, isActive: existing.isActive },
      after: { name: rule.name, field: rule.field, operator: rule.operator, value: rule.value, points: rule.points, isActive: rule.isActive },
    });
    return rule;
  },
  { permission: ['scoring.manage'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.leadScoringRule.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Scoring rule not found.');
    await prisma.leadScoringRule.delete({ where: { id: existing.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'scoring', recordId: existing.id, recordLabel: existing.name });
    return { id: existing.id, deleted: true };
  },
  { permission: ['scoring.manage'] },
);
