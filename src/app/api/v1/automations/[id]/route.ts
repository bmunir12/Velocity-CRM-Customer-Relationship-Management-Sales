import { protectedRoute, readJson, notFound, ApiError } from '@/lib/api';
import { automationUpdateSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { AUTOMATION_TRIGGERS } from '@/lib/constants';
import { parseJson } from '@/lib/utils';
import { writeAudit, actorFromCtx } from '@/lib/audit';

const INCLUDE = {
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  _count: { select: { executions: true } },
} as const;

function serializeAutomation(a: {
  id: string; name: string; description: string | null; triggerType: string; conditions: string; actions: string; isActive: boolean;
  runCount: number; lastRunAt: Date | null; createdAt: Date; updatedAt: Date; createdBy?: unknown; _count?: { executions: number };
}) {
  return {
    id: a.id, name: a.name, description: a.description, triggerType: a.triggerType,
    conditions: parseJson(a.conditions, { logic: 'AND', rules: [] }),
    actions: parseJson(a.actions, []),
    isActive: a.isActive, runCount: a.runCount, lastRunAt: a.lastRunAt, createdAt: a.createdAt, updatedAt: a.updatedAt,
    createdBy: a.createdBy ?? null, executionCount: a._count?.executions ?? 0,
  };
}

export const GET = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const automation = await prisma.automation.findFirst({ where: { id: params.id, organizationId: ctx.organizationId }, include: INCLUDE });
    if (!automation) throw notFound('Automation not found.');
    const executions = await prisma.automationExecution.findMany({ where: { automationId: automation.id, organizationId: ctx.organizationId }, orderBy: { createdAt: 'desc' }, take: 25 });
    return { automation: serializeAutomation(automation), executions };
  },
  { permission: ['automation.view'] },
);

export const PATCH = protectedRoute<{ id: string }>(
  async (req, ctx, params) => {
    const existing = await prisma.automation.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Automation not found.');
    const input = await readJson(req, automationUpdateSchema);
    if (input.triggerType !== undefined && !AUTOMATION_TRIGGERS.some((t) => t.value === input.triggerType)) {
      throw new ApiError(422, 'Select a valid trigger.', { triggerType: 'Select a valid trigger.' });
    }
    const automation = await prisma.automation.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description ?? null } : {}),
        ...(input.triggerType !== undefined ? { triggerType: input.triggerType } : {}),
        ...(input.conditions !== undefined ? { conditions: JSON.stringify(input.conditions ?? { logic: 'AND', rules: [] }) } : {}),
        ...(input.actions !== undefined ? { actions: JSON.stringify(input.actions) } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: INCLUDE,
    });
    await writeAudit(actorFromCtx(ctx), {
      action: input.isActive !== undefined && Object.keys(input).length === 1 ? (input.isActive ? 'activate' : 'deactivate') : 'update',
      module: 'automation', recordId: automation.id, recordLabel: automation.name,
      before: { name: existing.name, triggerType: existing.triggerType, isActive: existing.isActive },
      after: { name: automation.name, triggerType: automation.triggerType, isActive: automation.isActive },
    });
    return serializeAutomation(automation);
  },
  { permission: ['automation.update'] },
);

export const DELETE = protectedRoute<{ id: string }>(
  async (_req, ctx, params) => {
    const existing = await prisma.automation.findFirst({ where: { id: params.id, organizationId: ctx.organizationId } });
    if (!existing) throw notFound('Automation not found.');
    await prisma.automation.delete({ where: { id: existing.id } });
    await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'automation', recordId: existing.id, recordLabel: existing.name });
    return { id: existing.id, deleted: true };
  },
  { permission: ['automation.delete'] },
);
