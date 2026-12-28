import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { DEFAULT_PIPELINE_STAGES } from '@/lib/constants';
import { round2, daysBetween } from '@/lib/utils';
import { USER_BRIEF } from './common';
import type { pipelineSchema } from '@/lib/validation';

type PipelineInput = z.infer<typeof pipelineSchema>;
type PipelineUpdateInput = Partial<PipelineInput>;

export async function listPipelines(ctx: AuthContext) {
  const pipelines = await prisma.pipeline.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    include: {
      stages: { orderBy: { position: 'asc' }, include: { _count: { select: { deals: { where: { deletedAt: null } } } } } },
      _count: { select: { deals: { where: { deletedAt: null } } } },
    },
  });
  const ids = pipelines.flatMap((p) => p.stages.map((s) => s.id));
  const groups = ids.length
    ? await prisma.deal.groupBy({ by: ['stageId'], where: { organizationId: ctx.organizationId, deletedAt: null, stageId: { in: ids } }, _sum: { value: true } })
    : [];
  const valueByStage = new Map(groups.map((g) => [g.stageId, g._sum.value ?? 0]));
  return pipelines.map((p) => ({
    ...p,
    stages: p.stages.map((s) => ({ ...s, dealCount: s._count.deals, totalValue: round2(valueByStage.get(s.id) ?? 0), _count: undefined })),
  }));
}

export async function getPipeline(ctx: AuthContext, id: string) {
  const pipeline = await prisma.pipeline.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: { stages: { orderBy: { position: 'asc' } }, _count: { select: { deals: { where: { deletedAt: null } } } } },
  });
  if (!pipeline) throw notFound('Pipeline not found.');
  return pipeline;
}

function validateStages(stages: z.infer<typeof pipelineSchema>['stages']) {
  if (!stages) return;
  const won = stages.filter((s) => s.isWon).length;
  const lost = stages.filter((s) => s.isLost).length;
  if (won > 1) throw new ApiError(422, 'Only one stage can be marked as the Won stage.', { stages: 'Only one Won stage is allowed.' });
  if (lost > 1) throw new ApiError(422, 'Only one stage can be marked as the Lost stage.', { stages: 'Only one Lost stage is allowed.' });
  if (stages.some((s) => s.isWon && s.isLost)) throw new ApiError(422, 'A stage cannot be both Won and Lost.', { stages: 'A stage cannot be both Won and Lost.' });
  const names = stages.map((s) => s.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) throw new ApiError(422, 'Stage names must be unique within a pipeline.', { stages: 'Stage names must be unique.' });
}

async function syncStages(tx: Prisma.TransactionClient, pipelineId: string, stages: NonNullable<PipelineInput['stages']>, existingStageIds: Set<string>) {
  const keptIds: string[] = [];
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i];
    if (s.id && existingStageIds.has(s.id)) {
      await tx.pipelineStage.update({
        where: { id: s.id },
        data: { name: s.name.trim(), color: s.color, probability: s.probability, position: i, isWon: Boolean(s.isWon), isLost: Boolean(s.isLost) },
      });
      keptIds.push(s.id);
    } else {
      const created = await tx.pipelineStage.create({
        data: { pipelineId, name: s.name.trim(), color: s.color, probability: s.probability, position: i, isWon: Boolean(s.isWon), isLost: Boolean(s.isLost) },
      });
      keptIds.push(created.id);
    }
  }
  // Remove stages that were dropped — only when no deals or history reference them.
  const toRemove = [...existingStageIds].filter((id) => !keptIds.includes(id));
  for (const stageId of toRemove) {
    const [dealCount, fromCount, toCount] = await Promise.all([
      tx.deal.count({ where: { stageId } }),
      tx.dealStageHistory.count({ where: { fromStageId: stageId } }),
      tx.dealStageHistory.count({ where: { toStageId: stageId } }),
    ]);
    if (dealCount > 0) throw new ApiError(422, 'A stage that still has deals cannot be removed. Move its deals first.', { stages: 'A stage with deals cannot be removed.' });
    if (fromCount > 0 || toCount > 0) {
      // Keep the stage for history integrity, but hide it by marking it as archived via zero probability and name suffix? Simpler: refuse.
      throw new ApiError(422, 'A stage referenced by deal history cannot be removed. Rename it instead.', { stages: 'A stage used in deal history cannot be removed.' });
    }
    await tx.pipelineStage.delete({ where: { id: stageId } });
  }
}

export async function createPipeline(ctx: AuthContext, input: PipelineInput) {
  validateStages(input.stages);
  const stages = input.stages && input.stages.length > 0 ? input.stages : DEFAULT_PIPELINE_STAGES.map((s) => ({ ...s }));
  const existingCount = await prisma.pipeline.count({ where: { organizationId: ctx.organizationId } });
  const isDefault = existingCount === 0 ? true : Boolean(input.isDefault);

  const pipeline = await prisma.$transaction(async (tx) => {
    if (isDefault) await tx.pipeline.updateMany({ where: { organizationId: ctx.organizationId }, data: { isDefault: false } });
    const created = await tx.pipeline.create({
      data: {
        organizationId: ctx.organizationId,
        name: input.name.trim(),
        description: input.description ?? null,
        isDefault,
        stages: {
          create: stages.map((s, i) => ({ name: s.name.trim(), color: s.color, probability: s.probability, position: i, isWon: Boolean(s.isWon), isLost: Boolean(s.isLost) })),
        },
      },
    });
    return created;
  });
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'pipelines', recordId: pipeline.id, recordLabel: pipeline.name });
  return getPipeline(ctx, pipeline.id);
}

export async function updatePipeline(ctx: AuthContext, id: string, input: PipelineUpdateInput) {
  const existing = await prisma.pipeline.findFirst({ where: { id, organizationId: ctx.organizationId }, include: { stages: true } });
  if (!existing) throw notFound('Pipeline not found.');
  if (input.stages) validateStages(input.stages);
  if (input.isDefault) {
    const otherDefault = await prisma.pipeline.findFirst({ where: { organizationId: ctx.organizationId, isDefault: true, id: { not: id } } });
    if (otherDefault) await prisma.pipeline.update({ where: { id: otherDefault.id }, data: { isDefault: false } });
  }
  await prisma.$transaction(async (tx) => {
    await tx.pipeline.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description ?? null } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      },
    });
    if (input.stages) {
      await syncStages(tx, id, input.stages, new Set(existing.stages.map((s) => s.id)));
      // Keep deal probabilities consistent with their stage after stage edits
      for (const s of input.stages) {
        if (s.id) await tx.deal.updateMany({ where: { pipelineId: id, stageId: s.id }, data: { probability: s.probability } });
      }
    }
  });
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'pipelines', recordId: id, recordLabel: input.name || existing.name });
  return getPipeline(ctx, id);
}

export async function deletePipeline(ctx: AuthContext, id: string) {
  const existing = await prisma.pipeline.findFirst({ where: { id, organizationId: ctx.organizationId }, include: { _count: { select: { deals: true } } } });
  if (!existing) throw notFound('Pipeline not found.');
  if (existing._count.deals > 0) throw new ApiError(422, 'This pipeline still has deals and cannot be deleted. Move or delete its deals first.');
  await prisma.pipeline.delete({ where: { id } });
  if (existing.isDefault) {
    const next = await prisma.pipeline.findFirst({ where: { organizationId: ctx.organizationId }, orderBy: { createdAt: 'asc' } });
    if (next) await prisma.pipeline.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'pipelines', recordId: id, recordLabel: existing.name });
  return { id, deleted: true };
}

/** Kanban board: stages with their deals (capped per stage for performance) and real aggregates. */
export async function getPipelineBoard(ctx: AuthContext, pipelineId: string | null, url: URL) {
  const pipeline = pipelineId
    ? await prisma.pipeline.findFirst({ where: { id: pipelineId, organizationId: ctx.organizationId } })
    : await prisma.pipeline.findFirst({ where: { organizationId: ctx.organizationId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
  if (!pipeline) throw notFound('No pipeline found. Create one in Settings → Pipelines.');

  const where: Prisma.DealWhereInput = { organizationId: ctx.organizationId, pipelineId: pipeline.id, deletedAt: null };
  const and: Prisma.DealWhereInput[] = [];
  const ownerId = url.searchParams.get('ownerId');
  if (ownerId === 'me') and.push({ ownerId: ctx.user.id });
  else if (ownerId && ownerId !== 'all') and.push({ ownerId });
  const q = (url.searchParams.get('q') || '').trim();
  if (q) and.push({ OR: [{ name: { contains: q, mode: 'insensitive' } }, { company: { name: { contains: q, mode: 'insensitive' } } }] });
  const finalWhere = and.length ? { AND: [where, ...and] } : where;

  const stages = await prisma.pipelineStage.findMany({ where: { pipelineId: pipeline.id }, orderBy: { position: 'asc' } });
  const deals = await prisma.deal.findMany({
    where: finalWhere,
    orderBy: [{ updatedAt: 'desc' }],
    take: 1500,
    include: {
      owner: { select: USER_BRIEF },
      company: { select: { id: true, name: true } },
      contact: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  const byStage = new Map<string, typeof deals>();
  for (const d of deals) {
    const list = byStage.get(d.stageId) ?? [];
    list.push(d);
    byStage.set(d.stageId, list);
  }

  return {
    pipeline,
    stages: stages.map((s) => {
      const list = byStage.get(s.id) ?? [];
      return {
        ...s,
        deals: list,
        count: list.length,
        totalValue: round2(list.reduce((sum, d) => sum + d.value, 0)),
        weightedValue: round2(list.reduce((sum, d) => sum + (d.value * (s.isWon ? 100 : s.isLost ? 0 : s.probability)) / 100, 0)),
      };
    }),
    totals: {
      deals: deals.length,
      value: round2(deals.reduce((s, d) => s + d.value, 0)),
      weighted: round2(deals.reduce((sum, d) => { const stage = stages.find((st) => st.id === d.stageId); const p = stage?.isWon ? 100 : stage?.isLost ? 0 : d.probability; return sum + (d.value * p) / 100; }, 0)),
    },
  };
}

/** Pipeline analytics derived from real deal and stage-history rows. */
export async function getPipelineAnalytics(ctx: AuthContext, pipelineId: string | null) {
  const pipeline = pipelineId
    ? await prisma.pipeline.findFirst({ where: { id: pipelineId, organizationId: ctx.organizationId } })
    : await prisma.pipeline.findFirst({ where: { organizationId: ctx.organizationId }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
  if (!pipeline) throw notFound('Pipeline not found.');

  const [stages, deals] = await Promise.all([
    prisma.pipelineStage.findMany({ where: { pipelineId: pipeline.id }, orderBy: { position: 'asc' } }),
    prisma.deal.findMany({
      where: { organizationId: ctx.organizationId, pipelineId: pipeline.id, deletedAt: null },
      select: { id: true, stageId: true, value: true, probability: true, createdAt: true, wonAt: true, lostAt: true, ownerId: true, owner: { select: USER_BRIEF } },
    }),
  ]);

  const stageIds = new Set(stages.map((s) => s.id));
  const stageStats = stages.map((s) => {
    const list = deals.filter((d) => d.stageId === s.id);
    const value = round2(list.reduce((sum, d) => sum + d.value, 0));
    return {
      stageId: s.id,
      name: s.name,
      color: s.color,
      probability: s.probability,
      isWon: s.isWon,
      isLost: s.isLost,
      count: list.length,
      value,
      weightedValue: round2(list.reduce((sum, d) => sum + (d.value * (s.isWon ? 100 : s.isLost ? 0 : s.probability)) / 100, 0)),
    };
  });

  const won = deals.filter((d) => d.wonAt && stageIds.has(d.stageId));
  const lost = deals.filter((d) => d.lostAt && stageIds.has(d.stageId));
  const open = deals.filter((d) => !d.wonAt && !d.lostAt);
  const closedCount = won.length + lost.length;
  const winRate = closedCount > 0 ? (won.length / closedCount) * 100 : 0;
  const wonValue = won.reduce((s, d) => s + d.value, 0);
  const lostValue = lost.reduce((s, d) => s + d.value, 0);
  const openValue = open.reduce((s, d) => s + d.value, 0);
  const weightedValue = stageStats.reduce((s, st) => s + st.weightedValue, 0);
  const avgDealSize = deals.length > 0 ? deals.reduce((s, d) => s + d.value, 0) / deals.length : 0;
  const salesCycleDays = won.length > 0 ? won.reduce((s, d) => s + Math.max(0, daysBetween(d.createdAt, d.wonAt as Date)), 0) / won.length : 0;

  // Stage conversion from history: how many deals ever reached each stage vs. how many moved on.
  const history = await prisma.dealStageHistory.findMany({
    where: { deal: { organizationId: ctx.organizationId, pipelineId: pipeline.id, deletedAt: null } },
    select: { dealId: true, toStageId: true, fromStageId: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const reached = new Map<string, Set<string>>();
  for (const h of history) {
    if (!reached.has(h.toStageId)) reached.set(h.toStageId, new Set());
    reached.get(h.toStageId)!.add(h.dealId);
  }
  for (const d of deals) {
    if (!reached.has(d.stageId)) reached.set(d.stageId, new Set());
    reached.get(d.stageId)!.add(d.id);
  }
  const funnel = stages.map((s, idx) => {
    const count = reached.get(s.id)?.size ?? 0;
    const prevCount = idx === 0 ? count : reached.get(stages[idx - 1].id)?.size ?? 0;
    return {
      stageId: s.id,
      name: s.name,
      color: s.color,
      reached: count,
      conversionFromPrevious: idx === 0 ? 100 : prevCount > 0 ? round2((count / prevCount) * 100) : 0,
    };
  });

  // Average time (in days) deals spend in each stage based on history transitions.
  const dwellSamples = new Map<string, number[]>();
  const lastEntry = new Map<string, { stageId: string; at: Date }>();
  for (const h of history) {
    const prev = lastEntry.get(h.dealId);
    if (prev && prev.stageId !== h.toStageId) {
      const days = Math.max(0, (h.createdAt.getTime() - prev.at.getTime()) / 86_400_000);
      const arr = dwellSamples.get(prev.stageId) ?? [];
      arr.push(days);
      dwellSamples.set(prev.stageId, arr);
    }
    lastEntry.set(h.dealId, { stageId: h.toStageId, at: h.createdAt });
  }
  const now = Date.now();
  for (const [dealId, entry] of lastEntry) {
    const deal = deals.find((d) => d.id === dealId);
    if (!deal || deal.wonAt || deal.lostAt) continue;
    const arr = dwellSamples.get(entry.stageId) ?? [];
    arr.push(Math.max(0, (now - entry.at.getTime()) / 86_400_000));
    dwellSamples.set(entry.stageId, arr);
  }
  const avgDaysInStage = stages.map((s) => {
    const arr = dwellSamples.get(s.id) ?? [];
    return { stageId: s.id, name: s.name, avgDays: arr.length ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : 0, samples: arr.length };
  });

  // Owner performance within the pipeline
  const ownerMap = new Map<string, { id: string; name: string; openDeals: number; openValue: number; wonDeals: number; wonValue: number; lostDeals: number }>();
  for (const d of deals) {
    const key = d.ownerId ?? 'unassigned';
    const entry = ownerMap.get(key) ?? {
      id: key,
      name: d.owner ? `${d.owner.firstName} ${d.owner.lastName}` : 'Unassigned',
      openDeals: 0,
      openValue: 0,
      wonDeals: 0,
      wonValue: 0,
      lostDeals: 0,
    };
    if (d.wonAt) {
      entry.wonDeals += 1;
      entry.wonValue += d.value;
    } else if (d.lostAt) {
      entry.lostDeals += 1;
    } else {
      entry.openDeals += 1;
      entry.openValue += d.value;
    }
    ownerMap.set(key, entry);
  }
  const byOwner = [...ownerMap.values()]
    .map((o) => ({ ...o, openValue: round2(o.openValue), wonValue: round2(o.wonValue) }))
    .sort((a, b) => b.wonValue - a.wonValue);

  return {
    pipeline: { id: pipeline.id, name: pipeline.name },
    stageStats,
    funnel,
    avgDaysInStage,
    byOwner,
    summary: {
      totalDeals: deals.length,
      openDeals: open.length,
      wonDeals: won.length,
      lostDeals: lost.length,
      openValue: round2(openValue),
      wonValue: round2(wonValue),
      lostValue: round2(lostValue),
      weightedValue: round2(weightedValue),
      winRate: round2(winRate),
      avgDealSize: round2(avgDealSize),
      salesCycleDays: round2(salesCycleDays),
    },
  };
}
