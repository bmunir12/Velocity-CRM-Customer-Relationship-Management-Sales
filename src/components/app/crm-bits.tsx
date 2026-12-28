'use client';

import * as React from 'react';
import { Badge, type BadgeTone } from '@/components/ui';
import { titleCase } from '@/lib/client/format';

export function statusTone(status?: string | null): BadgeTone {
  const s = (status || '').toLowerCase();
  if (['won', 'converted', 'accepted', 'active', 'completed', 'qualified', 'sent'].includes(s)) return 'success';
  if (['lost', 'rejected', 'failed', 'cancelled', 'expired', 'overdue', 'urgent', 'unqualified', 'inactive'].includes(s)) return 'danger';
  if (['working', 'in_progress', 'negotiation', 'in progress', 'contacted', 'pending', 'waiting', 'draft', 'new', 'new lead'].includes(s)) return 'primary';
  if (['proposal sent', 'meeting scheduled', 'open', 'high'].includes(s)) return 'info';
  if (['medium'].includes(s)) return 'warning';
  return 'muted';
}

export function StatusBadge({ status, color, className }: { status?: string | null; color?: string | null; className?: string }) {
  if (!status) return <span className="text-muted">—</span>;
  return (
    <Badge tone={statusTone(status)} color={color ?? undefined} className={className}>
      {status}
    </Badge>
  );
}

export function LeadRatingBadge({ rating }: { rating?: string | null }) {
  if (!rating) return <span className="text-muted">—</span>;
  const tone: BadgeTone = rating === 'HOT' ? 'danger' : rating === 'WARM' ? 'warning' : 'info';
  return (
    <Badge tone={tone} dot>
      {titleCase(rating)}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority?: string | null }) {
  if (!priority) return <span className="text-muted">—</span>;
  const tone: BadgeTone = priority === 'URGENT' ? 'danger' : priority === 'HIGH' ? 'warning' : priority === 'LOW' ? 'muted' : 'info';
  return <Badge tone={tone}>{titleCase(priority)}</Badge>;
}

export function ScoreBadge({ score, rating }: { score?: number | null; rating?: string | null }) {
  const tone: BadgeTone = rating === 'HOT' ? 'danger' : rating === 'WARM' ? 'warning' : 'info';
  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge tone={tone} className="tabular-nums">
        {score ?? 0}
      </Badge>
      {rating ? <span className="text-[12px] font-medium text-muted">{titleCase(rating)}</span> : null}
    </span>
  );
}

export function quoteStatusTone(status?: string | null): BadgeTone {
  switch (status) {
    case 'ACCEPTED':
      return 'success';
    case 'SENT':
      return 'info';
    case 'REJECTED':
    case 'EXPIRED':
      return 'danger';
    default:
      return 'muted';
  }
}
