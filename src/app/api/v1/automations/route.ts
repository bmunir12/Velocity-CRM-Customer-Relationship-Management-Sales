import { protectedRoute, readJson, jsonCreated, ApiError } from '@/lib/api';
import { automationSchema } from '@/lib/validation';
import { prisma } from '@/lib/prisma';
import { AUTOMATION_TRIGGERS } from '@/lib/constants';
import { parseJson } from '@/lib/utils';
import { writeAudit, actorFromCtx } from '@/lib/audit';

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

const INCLUDE = {
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  _count: { select: { executions: true } },
} as const;

export const GET = protectedRoute(
  async (req, ctx) => {
    const q = new URL(req.url).searchParams;
    const search = (q.get('q') || '').trim();
    const status = q.get('status');
    const rows = await prisma.automation.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
        ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { description: { contains: search, mode: 'insensitive' } }] } : {}),
      },
      include: INCLUDE,
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return rows.map(serializeAutomation);
  },
  { permission: ['automation.view'] },
);

export const POST = protectedRoute(
  async (req, ctx) => {
    const input = await readJson(req, automationSchema);
    if (!AUTOMATION_TRIGGERS.some((t) => t.value === input.triggerType)) {
      throw new ApiError(422, 'Select a valid trigger.', { triggerType: 'Select a valid trigger.' });
    }
    const automation = await prisma.automation.create({
      data: {
        organizationId: ctx.organizationId,
        name: input.name,
        description: input.description ?? null,
        triggerType: input.triggerType,
        conditions: JSON.stringify(input.conditions ?? { logic: 'AND', rules: [] }),
        actions: JSON.stringify(input.actions),
        isActive: input.isActive ?? true,
        createdById: ctx.user.id,
      },
      include: INCLUDE,
    });
    await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'automation', recordId: automation.id, recordLabel: automation.name, after: { triggerType: automation.triggerType, actions: input.actions.length, isActive: automation.isActive } });
    return jsonCreated(serializeAutomation(automation));
  },
  { permission: ['automation.create'] },
);
