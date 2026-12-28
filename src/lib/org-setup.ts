import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  PERMISSIONS,
  ROLE_TEMPLATES,
  DEFAULT_PIPELINE_STAGES,
  LEAD_STATUSES,
  LEAD_SOURCES,
  DEAL_TYPES,
  INDUSTRIES,
} from '@/lib/constants';
import { DEFAULT_SCORING_RULES } from '@/lib/scoring';

export const LOST_REASONS = ['Price too high', 'Went with competitor', 'No budget', 'No response', 'Bad timing', 'Missing features', 'Other'];

export const DEFAULT_EMAIL_TEMPLATES = [
  {
    name: 'Introduction',
    category: 'Sales',
    subject: 'Introduction — {{organization}}',
    body: 'Hi {{firstName}},\n\nThank you for your interest in {{organization}}. I would love to learn more about your goals and see how we can help.\n\nWould you be open to a short call this week?\n\nBest regards,\n{{senderName}}',
  },
  {
    name: 'Follow-up after meeting',
    category: 'Follow-up',
    subject: 'Great speaking with you, {{firstName}}',
    body: 'Hi {{firstName}},\n\nIt was great speaking with you today. As discussed, I have attached the details we covered and would be happy to answer any questions.\n\nWhat are the next steps on your side?\n\nBest regards,\n{{senderName}}',
  },
  {
    name: 'Proposal sent',
    category: 'Proposal',
    subject: 'Your proposal from {{organization}}',
    body: 'Hi {{firstName}},\n\nPlease find your proposal attached. It covers the scope, timeline and pricing we discussed.\n\nLet me know if you would like to walk through it together.\n\nBest regards,\n{{senderName}}',
  },
  {
    name: 'Deal won — welcome aboard',
    category: 'Customer Success',
    subject: 'Welcome aboard, {{firstName}}!',
    body: 'Hi {{firstName}},\n\nWelcome to {{organization}}! We are thrilled to have you on board. Your onboarding contact will reach out shortly with the next steps.\n\nWarm regards,\n{{senderName}}',
  },
];

/** Ensure the global permission catalog exists (idempotent). */
export async function ensurePermissions(): Promise<void> {
  for (const p of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { id: p.id },
      update: { module: p.module, action: p.action, description: p.description },
      create: { id: p.id, module: p.module, action: p.action, description: p.description },
    });
  }
}

export interface OrgSetupResult {
  roleIds: Record<string, string>;
  pipelineId: string;
  stages: Array<{ id: string; name: string; isWon: boolean; isLost: boolean; probability: number }>;
}

/**
 * Provision a brand-new organization: 8 system roles, the default 8-stage sales
 * pipeline, lookups, lead scoring rules, email templates and starter tags.
 * Used by registration, seeding and integration tests so every fresh install is usable.
 */
export async function setupOrganization(tx: Prisma.TransactionClient, organizationId: string): Promise<OrgSetupResult> {
  const roleIds: Record<string, string> = {};
  for (const tpl of ROLE_TEMPLATES) {
    const role = await tx.role.create({
      data: {
        organizationId,
        name: tpl.name,
        description: tpl.description,
        isSystem: true,
        permissions: { create: tpl.permissions.map((permissionId) => ({ permissionId })) },
      },
    });
    roleIds[tpl.name] = role.id;
  }

  const pipeline = await tx.pipeline.create({
    data: {
      organizationId,
      name: 'Sales Pipeline',
      description: 'Standard sales pipeline from first contact to closed deal.',
      isDefault: true,
      stages: {
        create: DEFAULT_PIPELINE_STAGES.map((s, i) => ({
          name: s.name,
          color: s.color,
          probability: s.probability,
          position: i,
          isWon: s.isWon,
          isLost: s.isLost,
        })),
      },
    },
    include: { stages: { orderBy: { position: 'asc' } } },
  });

  await tx.leadScoringRule.createMany({
    data: DEFAULT_SCORING_RULES.map((r) => ({ organizationId, name: r.name, field: r.field, operator: r.operator, value: r.value, points: r.points })),
  });

  const lookupSets: Array<[string, readonly string[]]> = [
    ['LEAD_STATUS', LEAD_STATUSES],
    ['LEAD_SOURCE', LEAD_SOURCES],
    ['DEAL_TYPE', DEAL_TYPES],
    ['INDUSTRY', INDUSTRIES],
    ['LOST_REASON', LOST_REASONS],
  ];
  for (const [type, names] of lookupSets) {
    await tx.lookupOption.createMany({
      data: names.map((name, i) => ({ organizationId, type, name, position: i, isDefault: true })),
      skipDuplicates: true,
    });
  }

  await tx.emailTemplate.createMany({
    data: DEFAULT_EMAIL_TEMPLATES.map((t) => ({ organizationId, ...t })),
  });

  await tx.tag.createMany({
    data: [
      { organizationId, name: 'Enterprise', color: '#7657F6' },
      { organizationId, name: 'SMB', color: '#22D3EE' },
      { organizationId, name: 'Priority', color: '#F59E0B' },
      { organizationId, name: 'Renewal', color: '#16A36A' },
    ],
    skipDuplicates: true,
  });

  return {
    roleIds,
    pipelineId: pipeline.id,
    stages: pipeline.stages.map((s) => ({ id: s.id, name: s.name, isWon: s.isWon, isLost: s.isLost, probability: s.probability })),
  };
}
