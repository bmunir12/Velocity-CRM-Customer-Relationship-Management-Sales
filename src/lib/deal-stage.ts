import 'server-only';
import type { Deal, PipelineStage, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound } from '@/lib/api';

type Db = Prisma.TransactionClient | typeof prisma;

export interface StageChangeInput {
  organizationId: string;
  dealId: string;
  stageId: string;
  actorId?: string | null;
  note?: string | null;
  lostReason?: string | null;
  value?: number | null;
  db?: Db;
}

export interface StageChangeResult {
  deal: Deal;
  previousStage: PipelineStage;
  newStage: PipelineStage;
  changed: boolean;
}

/**
 * Core deal stage transition: validates tenant + pipeline, updates stage,
 * probability, won/lost timestamps and appends a DealStageHistory row inside
 * a single transaction. Contains no event dispatch (callers emit events).
 */
export async function changeDealStageCore(input: StageChangeInput): Promise<StageChangeResult> {
  const run = async (tx: Prisma.TransactionClient): Promise<StageChangeResult> => {
    const deal = await tx.deal.findFirst({
      where: { id: input.dealId, organizationId: input.organizationId, deletedAt: null },
      include: { stage: true },
    });
    if (!deal) throw notFound('Deal not found.');

    const newStage = await tx.pipelineStage.findUnique({ where: { id: input.stageId } });
    if (!newStage || newStage.pipelineId !== deal.pipelineId) {
      throw new ApiError(400, 'The selected stage does not belong to this deal’s pipeline.');
    }

    const previousStage = deal.stage;
    if (previousStage.id === newStage.id && (input.value === undefined || input.value === null)) {
      return { deal, previousStage, newStage, changed: false };
    }

    const now = new Date();
    const data: Prisma.DealUpdateInput = {
      stage: { connect: { id: newStage.id } },
      probability: newStage.probability,
      wonAt: newStage.isWon ? deal.wonAt ?? now : null,
      lostAt: newStage.isLost ? deal.lostAt ?? now : null,
      lostReason: newStage.isLost ? input.lostReason || deal.lostReason || null : null,
    };
    if (input.value !== undefined && input.value !== null) data.value = input.value;

    const updated = await tx.deal.update({ where: { id: deal.id }, data });

    if (previousStage.id !== newStage.id) {
      await tx.dealStageHistory.create({
        data: {
          dealId: deal.id,
          fromStageId: previousStage.id,
          toStageId: newStage.id,
          fromProbability: deal.probability,
          toProbability: newStage.probability,
          changedById: input.actorId ?? null,
          note: input.note ?? null,
        },
      });
    }

    return { deal: updated, previousStage, newStage, changed: previousStage.id !== newStage.id || updated.value !== deal.value };
  };

  if (input.db) return run(input.db);
  return prisma.$transaction(run);
}
