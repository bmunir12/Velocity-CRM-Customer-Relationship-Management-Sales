'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Target,
  UserCog,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { Card } from '@/components/ui';
import { cn } from '@/lib/client/format';

type LinkedTabId = 'teams' | 'targets' | 'pipelines' | 'automation' | 'saved-reports';

interface LinkedTabMeta {
  label: string;
  title: string;
  description: string;
  href: string;
  cta: string;
  icon: LucideIcon;
  tone: string;
  bullets: string[];
  tip: string;
}

const META: Record<LinkedTabId, LinkedTabMeta> = {
  teams: {
    label: 'Teams',
    title: 'Sales teams',
    description: 'Group sales reps into teams with an optional manager so you can assign work, set team targets and compare performance.',
    href: '/team?tab=teams',
    cta: 'Manage teams',
    icon: UserCog,
    tone: 'bg-primary-soft text-primary',
    bullets: [
      'Create as many teams as you need and choose a team manager',
      'Add or remove members — one person can belong to several teams',
      'Assign leads and deals to a team; team targets roll up member results',
      'Removing a team keeps its records and simply unassigns its members',
    ],
    tip: 'Teams are used across the workspace: team filters in reports, team targets, and the leaderboard.',
  },
  targets: {
    label: 'Sales targets',
    title: 'Sales targets',
    description: 'Set monthly revenue targets for individual reps or whole teams and track progress against won deals in real time.',
    href: '/team?tab=targets',
    cta: 'Open sales targets',
    icon: Target,
    tone: 'bg-success-soft text-success',
    bullets: [
      'Set a target amount for any rep or team and any month',
      'Achieved revenue is calculated from deals won in that period',
      'Progress bars highlight on-track, at-risk and behind-target performance',
      'Admins and managers can edit or remove targets at any time',
    ],
    tip: 'Deal currency follows the workspace currency set in Organization settings.',
  },
  pipelines: {
    label: 'Pipelines',
    title: 'Pipelines & stages',
    description: 'Design the stages your deals move through. Every pipeline has its own Kanban board, probabilities and win/loss analytics.',
    href: '/pipelines',
    cta: 'Manage pipelines',
    icon: GitBranch,
    tone: 'bg-info-soft text-info',
    bullets: [
      'Multiple pipelines for new business, renewals, partnerships and more',
      'Each stage has a win probability, colour and optional rotten-deal reminder',
      'Mark one stage as Won and one as Lost for closed-deal reporting',
      'Reorder stages, set a default pipeline and archive ones you no longer use',
    ],
    tip: 'Deals are created in the default pipeline unless you pick another one — you can also create a deal directly from a pipeline board.',
  },
  automation: {
    label: 'Automation',
    title: 'Workflow automation',
    description: 'Automate repetitive follow-ups: when something happens in CRM, Velocity runs the actions you define — reliably and with a full audit trail.',
    href: '/automation',
    cta: 'Open automation',
    icon: Workflow,
    tone: 'bg-accent-soft text-accent',
    bullets: [
      'Triggers for record created, updated, stage changed, task completed, scheduled and more',
      'Conditions let rules run only when fields match the criteria you choose',
      'Actions assign owners, create tasks, send notifications, send template emails and call webhooks',
      'Every run is logged — inspect payloads and retry failed executions',
      'Loop protection prevents automations from triggering each other endlessly',
    ],
    tip: 'Automations respect workspace permissions and run under the workspace’s system identity, so they never expose data across tenants.',
  },
  'saved-reports': {
    label: 'Saved reports',
    title: 'Saved reports',
    description: 'Save a report configuration once and reopen it whenever you need it — with the same filters, date range and grouping.',
    href: '/reports',
    cta: 'Open reports',
    icon: Bookmark,
    tone: 'bg-warning-soft text-warning',
    bullets: [
      'Four report families: sales, leads, activities and customers',
      'Presets such as this month, last quarter, this year or a custom range',
      'Filter by owner, team, pipeline and more',
      'Export any report as CSV, XLSX or PDF, or save it for later',
    ],
    tip: 'Saved reports are shared with everyone who has access to the Reports module.',
  },
};

const ORDER: LinkedTabId[] = ['teams', 'targets', 'pipelines', 'automation', 'saved-reports'];

export default function LinkedTabs({ tab, onNavigate }: { tab: LinkedTabId; onNavigate?: (tab: string) => void }) {
  const meta = META[tab];
  const Icon = meta.icon;

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-start gap-3.5 p-4 sm:p-5">
          <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px]', meta.tone)}>
            <Icon className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1 basis-[260px]">
            <h3 className="text-[17px] font-extrabold tracking-tight text-fg">{meta.title}</h3>
            <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">{meta.description}</p>
            <Link
              href={meta.href}
              className="mt-3.5 inline-flex h-[42px] items-center gap-2 rounded-[10px] bg-primary px-4 text-[13.5px] font-bold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            >
              {meta.cta}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
        <div className="border-t border-border bg-surface-2/40 px-4 py-3.5 sm:px-5">
          <p className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted">What you can do here</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {meta.bullets.map((b) => (
              <li key={b} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-fg-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 rounded-[10px] border border-border bg-surface px-3 py-2 text-[12px] leading-relaxed text-muted">{meta.tip}</p>
        </div>
      </Card>

      {/* Quick links to the other workspace tools */}
      <div>
        <h3 className="mb-2 px-0.5 text-[12.5px] font-bold text-fg-2">More workspace tools</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {ORDER.filter((id) => id !== tab).map((id) => {
            const m = META[id];
            const OtherIcon = m.icon;
            return (
              <Link
                key={id}
                href={m.href}
                className="group flex items-start gap-2.5 rounded-[12px] border border-border bg-surface px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              >
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]', m.tone)}>
                  <OtherIcon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-[13px] font-bold text-fg group-hover:text-primary">
                    {m.title}
                    <ExternalLink className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-muted">{m.description}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      {onNavigate && tab === 'targets' ? (
        <p className="px-1 text-[12px] text-muted">
          Looking for the leaderboard?{' '}
          <Link href="/team?tab=leaderboard" className="font-semibold text-primary hover:underline">
            View the sales leaderboard →
          </Link>
        </p>
      ) : null}
    </div>
  );
}
