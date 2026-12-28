import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase, type TestOrg, type TestUser } from '../helpers/db';
import { prisma } from '@/lib/prisma';
import { GET as listDeals, POST as createDeal } from '@/app/api/v1/deals/route';
import { GET as getDeal, PATCH as patchDeal, DELETE as deleteDeal } from '@/app/api/v1/deals/[id]/route';
import { PATCH as moveStage } from '@/app/api/v1/deals/[id]/stage/route';
import { POST as restoreDeal } from '@/app/api/v1/deals/[id]/restore/route';
import { GET as pipelineBoard } from '@/app/api/v1/pipelines/[id]/board/route';
import { GET as pipelineAnalytics } from '@/app/api/v1/pipelines/[id]/analytics/route';

describe('deals and pipeline stage transitions', () => {
  let org: TestOrg;
  let rep: TestUser;
  let manager: TestUser;
  let repCookie: string;
  let managerCookie: string;
  let stage: Record<string, string>;

  const S = { newLead: 0, contacted: 1, qualified: 2, meeting: 3, proposal: 4, negotiation: 5, won: 6, lost: 7 };

  const newDeal = (cookie: string, overrides: Record<string, unknown> = {}) =>
    invoke(createDeal, 'POST', '/api/v1/deals', {
      cookie,
      body: { name: 'Acme Platform Rollout', value: 50000, ...overrides },
    });

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    rep = await addMember(org.id, 'Sales Representative', org.roleIds, 'rep@acme.test', { firstName: 'Ravi', lastName: 'Rep' });
    manager = await addMember(org.id, 'Sales Manager', org.roleIds, 'manager@acme.test', { firstName: 'Maya', lastName: 'Manager' });
    repCookie = await cookieFor(rep.id, org.id);
    managerCookie = await cookieFor(manager.id, org.id);
    stage = {
      newLead: org.stages[S.newLead].id,
      contacted: org.stages[S.contacted].id,
      qualified: org.stages[S.qualified].id,
      meeting: org.stages[S.meeting].id,
      proposal: org.stages[S.proposal].id,
      negotiation: org.stages[S.negotiation].id,
      won: org.stages[S.won].id,
      lost: org.stages[S.lost].id,
    };
  });

  it('creates deals on the default pipeline and first stage with history and numbering', async () => {
    const res = await newDeal(repCookie, { priority: 'HIGH', source: 'Referral', type: 'New Business', expectedCloseDate: '2026-09-30' });
    expect(res.status).toBe(201);
    const deal = dataOf(res);
    expect(deal.dealNumber).toBe('DL-0001');
    expect(deal.pipelineId).toBe(org.pipelineId);
    expect(deal.stageId).toBe(stage.newLead);
    expect(deal.probability).toBe(10);
    expect(deal.currency).toBe('USD');
    expect(deal.ownerId).toBe(rep.id);
    expect(deal.priority).toBe('HIGH');
    expect(deal.value).toBe(50000);
    expect(deal.wonAt).toBeNull();
    expect(deal.lostAt).toBeNull();

    const history = await prisma.dealStageHistory.findMany({ where: { dealId: deal.id } });
    expect(history).toHaveLength(1);
    expect(history[0].toStageId).toBe(stage.newLead);
    expect(history[0].fromStageId).toBeNull();
    expect(history[0].toProbability).toBe(10);
    expect(history[0].note).toBe('Deal created');

    const audit = await prisma.auditLog.findFirst({ where: { organizationId: org.id, module: 'deals', action: 'create', recordId: deal.id } });
    expect(audit).not.toBeNull();

    const second = dataOf(await newDeal(repCookie, { name: 'Second deal', stageId: stage.qualified }));
    expect(second.dealNumber).toBe('DL-0002');
    expect(second.stageId).toBe(stage.qualified);
    expect(second.probability).toBe(40);
    const secondHistory = await prisma.dealStageHistory.findFirst({ where: { dealId: second.id } });
    expect(secondHistory?.toStageId).toBe(stage.qualified);
  });

  it('validates deal payloads', async () => {
    const noName = await newDeal(repCookie, { name: '   ' });
    expect(noName.status).toBe(422);
    const negative = await newDeal(repCookie, { value: -10 });
    expect(negative.status).toBe(422);
    const badPriority = await newDeal(repCookie, { priority: 'CRITICAL' });
    expect(badPriority.status).toBe(422);
    expect(await prisma.deal.count()).toBe(0);
  });

  it('updates deal fields and records an audit diff', async () => {
    const deal = dataOf(await newDeal(repCookie));
    const res = await invoke(patchDeal, 'PATCH', `/api/v1/deals/${deal.id}`, {
      cookie: repCookie,
      params: { id: deal.id },
      body: { value: 64000, priority: 'URGENT', description: 'Expanded scope', tags: ['whitespace'] },
    });
    expect(res.status).toBe(200);
    const updated = dataOf(res);
    expect(updated.value).toBe(64000);
    expect(updated.priority).toBe('URGENT');
    expect(updated.description).toBe('Expanded scope');
    expect(updated.tags.map((t: any) => t.name)).toEqual(['whitespace']);

    const audit = await prisma.auditLog.findFirst({ where: { organizationId: org.id, module: 'deals', action: 'update', recordId: deal.id } });
    expect(audit).not.toBeNull();
    expect(audit!.before).toContain('50000');
    expect(audit!.after).toContain('64000');
  });

  it('moves a deal through stages, persisting probability, history, timestamps, value and audit logs', async () => {
    const deal = dataOf(await newDeal(managerCookie, { value: 80000 }));

    const moved = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie: managerCookie,
      params: { id: deal.id },
      body: { stageId: stage.contacted, note: 'Discovery call booked' },
    });
    expect(moved.status).toBe(200);
    expect(dataOf(moved).changed).toBe(true);
    expect(dataOf(moved).deal.stageId).toBe(stage.contacted);
    expect(dataOf(moved).deal.probability).toBe(20);
    expect(dataOf(moved).deal.wonAt).toBeNull();
    expect(dataOf(moved).deal.lostAt).toBeNull();

    let history = await prisma.dealStageHistory.findMany({ where: { dealId: deal.id }, orderBy: { createdAt: 'asc' } });
    expect(history).toHaveLength(2);
    expect(history[1].fromStageId).toBe(stage.newLead);
    expect(history[1].toStageId).toBe(stage.contacted);
    expect(history[1].fromProbability).toBe(10);
    expect(history[1].toProbability).toBe(20);
    expect(history[1].note).toBe('Discovery call booked');
    expect(history[1].changedById).toBe(manager.id);

    // Moving to the same stage is a no-op and does not append history.
    const same = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie: managerCookie,
      params: { id: deal.id },
      body: { stageId: stage.contacted },
    });
    expect(same.status).toBe(200);
    expect(dataOf(same).changed).toBe(false);
    expect(await prisma.dealStageHistory.count({ where: { dealId: deal.id } })).toBe(2);

    // Winning the deal stamps wonAt and can adjust the final value.
    const won = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie: managerCookie,
      params: { id: deal.id },
      body: { stageId: stage.won, value: 92000 },
    });
    expect(won.status).toBe(200);
    const wonDeal = dataOf(won).deal;
    expect(wonDeal.stageId).toBe(stage.won);
    expect(wonDeal.probability).toBe(100);
    expect(wonDeal.wonAt).not.toBeNull();
    expect(wonDeal.lostAt).toBeNull();
    expect(wonDeal.value).toBe(92000);

    // The owner is notified about the win.
    const winNotification = await prisma.notification.findFirst({ where: { organizationId: org.id, userId: manager.id, type: 'deal_won' } });
    expect(winNotification).not.toBeNull();

    // Re-opening clears wonAt.
    const reopened = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie: managerCookie,
      params: { id: deal.id },
      body: { stageId: stage.negotiation },
    });
    expect(dataOf(reopened).deal.wonAt).toBeNull();
    expect(dataOf(reopened).deal.probability).toBe(85);

    // Marking as lost stamps lostAt and stores the reason.
    const lost = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie: managerCookie,
      params: { id: deal.id },
      body: { stageId: stage.lost, lostReason: 'Chose competitor' },
    });
    const lostDeal = dataOf(lost).deal;
    expect(lostDeal.lostAt).not.toBeNull();
    expect(lostDeal.wonAt).toBeNull();
    expect(lostDeal.lostReason).toBe('Chose competitor');
    expect(lostDeal.probability).toBe(0);

    history = await prisma.dealStageHistory.findMany({ where: { dealId: deal.id }, orderBy: { createdAt: 'asc' } });
    expect(history).toHaveLength(5);
    expect(history.map((h) => h.toStageId)).toEqual([stage.newLead, stage.contacted, stage.won, stage.negotiation, stage.lost]);

    const audits = await prisma.auditLog.findMany({ where: { organizationId: org.id, module: 'deals', action: 'stage_change', recordId: deal.id } });
    expect(audits).toHaveLength(4);
    expect(audits.some((a) => a.after?.includes('Won') && a.before?.includes('Contacted'))).toBe(true);
  });

  it('rejects stages that do not belong to the deal’s pipeline and unknown stages', async () => {
    const otherPipeline = await prisma.pipeline.create({
      data: {
        organizationId: org.id,
        name: 'Enterprise Deals',
        isDefault: false,
        stages: { create: [{ name: 'Discover', color: '#22D3EE', probability: 15, position: 0 }] },
      },
      include: { stages: true },
    });
    const deal = dataOf(await newDeal(repCookie));

    const foreignStage = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie: repCookie,
      params: { id: deal.id },
      body: { stageId: otherPipeline.stages[0].id },
    });
    expect(foreignStage.status).toBe(400);

    const missingStage = await invoke(moveStage, 'PATCH', `/api/v1/deals/${deal.id}/stage`, {
      cookie: repCookie,
      params: { id: deal.id },
      body: { stageId: 'no-such-stage' },
    });
    expect(missingStage.status).toBe(400);

    const unchanged = await prisma.deal.findUniqueOrThrow({ where: { id: deal.id } });
    expect(unchanged.stageId).toBe(stage.newLead);
    expect(await prisma.dealStageHistory.count({ where: { dealId: deal.id } })).toBe(1);
  });

  it('only lets owners or managers move a deal', async () => {
    const managerDeal = dataOf(await newDeal(managerCookie, { ownerId: manager.id }));
    const denied = await invoke(moveStage, 'PATCH', `/api/v1/deals/${managerDeal.id}/stage`, {
      cookie: repCookie,
      params: { id: managerDeal.id },
      body: { stageId: stage.contacted },
    });
    expect(denied.status).toBe(403);

    const ownDeal = dataOf(await newDeal(repCookie));
    const allowed = await invoke(moveStage, 'PATCH', `/api/v1/deals/${ownDeal.id}/stage`, {
      cookie: repCookie,
      params: { id: ownDeal.id },
      body: { stageId: stage.contacted },
    });
    expect(allowed.status).toBe(200);
    expect(dataOf(allowed).deal.stageId).toBe(stage.contacted);
  });

  it('soft-deletes and restores deals', async () => {
    const deal = dataOf(await newDeal(managerCookie));
    const del = await invoke(deleteDeal, 'DELETE', `/api/v1/deals/${deal.id}`, { cookie: managerCookie, params: { id: deal.id } });
    expect(del.status).toBe(200);
    expect((await invoke(getDeal, 'GET', `/api/v1/deals/${deal.id}`, { cookie: managerCookie, params: { id: deal.id } })).status).toBe(404);

    const list = await invoke(listDeals, 'GET', '/api/v1/deals', { cookie: managerCookie });
    expect(list.body.meta.total).toBe(0);

    const restored = await invoke(restoreDeal, 'POST', `/api/v1/deals/${deal.id}/restore`, { cookie: managerCookie, params: { id: deal.id } });
    expect(restored.status).toBe(200);
    expect(dataOf(restored).deletedAt).toBeNull();
  });

  it('serves the Kanban board and analytics from persisted deal rows', async () => {
    const a = dataOf(await newDeal(repCookie, { name: 'Alpha deal', value: 10000 }));
    const b = dataOf(await newDeal(repCookie, { name: 'Beta deal', value: 30000 }));
    await invoke(moveStage, 'PATCH', `/api/v1/deals/${b.id}/stage`, {
      cookie: repCookie,
      params: { id: b.id },
      body: { stageId: stage.qualified },
    });
    await invoke(moveStage, 'PATCH', `/api/v1/deals/${a.id}/stage`, {
      cookie: repCookie,
      params: { id: a.id },
      body: { stageId: stage.won },
    });

    const boardRes = await invoke(pipelineBoard, 'GET', `/api/v1/pipelines/${org.pipelineId}/board`, {
      cookie: repCookie,
      params: { id: org.pipelineId },
    });
    expect(boardRes.status).toBe(200);
    const board = dataOf(boardRes);
    expect(board.stages).toHaveLength(org.stages.length);
    const byName = Object.fromEntries(board.stages.map((s: any) => [s.name, s]));
    expect(byName['Won'].count).toBe(1);
    expect(byName['Won'].deals[0].name).toBe('Alpha deal');
    expect(byName['Won'].totalValue).toBe(10000);
    expect(byName['Won'].weightedValue).toBe(10000);
    expect(byName['Qualified'].count).toBe(1);
    expect(byName['Qualified'].deals[0].name).toBe('Beta deal');
    expect(byName['Qualified'].totalValue).toBe(30000);
    expect(byName['Qualified'].weightedValue).toBe(12000); // 30000 × 40%
    expect(board.totals.deals).toBe(2);
    expect(board.totals.value).toBe(40000);
    expect(board.totals.weighted).toBe(22000);

    const defaultBoard = dataOf(await invoke(pipelineBoard, 'GET', '/api/v1/pipelines/default/board', { cookie: repCookie, params: { id: 'default' } }));
    expect(defaultBoard.pipeline.id).toBe(org.pipelineId);
    expect(defaultBoard.totals.deals).toBe(2);

    const analyticsRes = await invoke(pipelineAnalytics, 'GET', `/api/v1/pipelines/${org.pipelineId}/analytics`, {
      cookie: repCookie,
      params: { id: org.pipelineId },
    });
    expect(analyticsRes.status).toBe(200);
    const analytics = dataOf(analyticsRes);
    expect(analytics.stageStats).toHaveLength(org.stages.length);
    const wonStat = analytics.stageStats.find((s: any) => s.name === 'Won');
    expect(wonStat.count).toBe(1);
    expect(wonStat.value).toBe(10000);
  });
});
