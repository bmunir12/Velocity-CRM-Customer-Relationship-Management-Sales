'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CircleDollarSign,
  Copy,
  FileText,
  History,
  Mail,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  RotateCcw,
  StickyNote,
  Target,
  Trash2,
  TrendingUp,
  UserRound,
  X,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, Skeleton, Tabs, Textarea } from '@/components/ui';
import { ErrorBlock, KeyValue, PageHeader, SectionCard } from '@/components/app/common';
import { AttachmentsPanel, CustomFieldsView, NotesPanel, TagList, TimelinePanel } from '@/components/app/record-detail';
import { DealFormModal, applyApiError, type DealFormRecord } from '@/components/app/crm-forms';
import { FormError } from '@/components/app/form';
import { PriorityBadge, StatusBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatCurrency, formatDate, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

interface UserLite {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl?: string | null;
}

interface DealProduct {
  id: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  taxRate: number;
  product?: { id: string; name: string; sku: string; unitPrice: number; taxRate: number; currency: string } | null;
}

interface StageHistoryEntry {
  id: string;
  note: string | null;
  createdAt: string;
  fromStage: { id: string; name: string; color: string } | null;
  toStage: { id: string; name: string; color: string } | null;
  changedBy: UserLite | null;
}

interface DealDetail extends DealFormRecord {
  dealNumber: string;
  value: number;
  currency: string;
  probability: number;
  expectedCloseDate: string | null;
  source: string | null;
  type: string | null;
  priority: string;
  description: string | null;
  lostReason: string | null;
  wonAt: string | null;
  lostAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  owner?: UserLite | null;
  createdBy?: UserLite | null;
  company?: { id: string; name: string; industry: string | null; website: string | null } | null;
  contact?: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null; jobTitle: string | null } | null;
  lead?: { id: string; leadNumber: string; firstName: string; lastName: string } | null;
  pipeline?: { id: string; name: string } | null;
  stage?: { id: string; name: string; color: string; probability: number; isWon: boolean; isLost: boolean; position: number } | null;
  products?: DealProduct[];
  quotes?: Array<{ id: string; quoteNumber: string; title: string; status: string; grandTotal: number; currency: string; validUntil: string | null }>;
  stageHistory?: StageHistoryEntry[];
}

interface PipelineLite {
  id: string;
  name: string;
  isDefault: boolean;
  stages: Array<{ id: string; name: string; color: string; probability: number; isWon: boolean; isLost: boolean; position: number }>;
}

function personName(u?: UserLite | null): string {
  if (!u) return '—';
  return `${u.firstName} ${u.lastName}`.trim() || u.email;
}

function StageModal({
  open,
  onClose,
  deal,
  target,
  onMoved,
}: {
  open: boolean;
  onClose: () => void;
  deal: DealDetail;
  target: { id: string; name: string; color: string; isWon: boolean; isLost: boolean; probability: number } | null;
  onMoved: () => void;
}) {
  const [note, setNote] = React.useState('');
  const [lostReason, setLostReason] = React.useState('');
  const [value, setValue] = React.useState<string>('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setNote('');
    setLostReason(deal.lostReason ?? '');
    setValue(String(deal.value ?? 0));
    setFormError(null);
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.id]);

  if (!target) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    try {
      await api(`/deals/${deal.id}/stage`, {
        method: 'PATCH',
        body: {
          stageId: target.id,
          note: note.trim() || null,
          lostReason: target.isLost ? lostReason.trim() || null : null,
          value: value === '' ? null : Number(value),
        },
      });
      toast.success(`Deal moved to ${target.name}.`);
      onMoved();
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to move deal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={`Move to ${target.name}`}
      description={
        target.isWon
          ? 'This is your Won stage. The deal will be marked as won and included in closed-won revenue.'
          : target.isLost
            ? 'This is your Lost stage. The deal will be closed as lost and excluded from open pipeline forecasts.'
            : `Stage probability is ${target.probability}%. A stage history entry and timeline activity will be recorded.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="deal-stage-form" loading={saving} leftIcon={<ArrowRight className="h-4 w-4" />}>
            Move deal
          </Button>
        </>
      }
    >
      <form id="deal-stage-form" onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-border bg-surface-2/60 px-3 py-2.5 text-[13px]">
            <span className="text-muted">Stage</span>
            <StatusBadge status={deal.stage?.name} color={deal.stage?.color} />
            <ArrowRight className="h-3.5 w-3.5 text-muted" />
            <StatusBadge status={target.name} color={target.color} />
          </div>
          <Field label="Deal value" htmlFor="stage-value" error={errors.value} hint="Update the deal amount as it firms up, or leave as is.">
            <Input id="stage-value" type="number" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          {target.isLost ? (
            <Field label="Lost reason" htmlFor="stage-lostReason" error={errors.lostReason} hint="Helps your team understand why deals slip away.">
              <SelectLost value={lostReason} onChange={setLostReason} />
            </Field>
          ) : null}
          <Field label="Note" htmlFor="stage-note" error={errors.note} hint="Optional — added to the stage history and timeline.">
            <Textarea id="stage-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="What happened?" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function SelectLost({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const LOST_REASONS = ['Price too high', 'Went with competitor', 'No budget', 'No decision / stalled', 'Not a fit', 'Lost contact', 'Other'];
  return (
    <select
      id="stage-lostReason"
      value={LOST_REASONS.includes(value) ? value : value ? '__other' : ''}
      onChange={(e) => onChange(e.target.value === '__other' ? '' : e.target.value)}
      className="h-11 w-full rounded-[10px] border border-border-strong bg-surface px-3 text-sm text-fg outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
    >
      <option value="">Select a reason…</option>
      {LOST_REASONS.map((r) => (
        <option key={r} value={r}>
          {r}
        </option>
      ))}
    </select>
  );
}

function productLineTotal(p: DealProduct): number {
  const qty = Number(p.quantity) || 0;
  const price = Number(p.unitPrice) || 0;
  const disc = Number(p.discountPercent) || 0;
  const tax = Number(p.taxRate) || 0;
  const net = qty * price * (1 - disc / 100);
  return net * (1 + tax / 100);
}

export default function DealDetailClient({ id }: { id: string }) {
  const router = useRouter();
  const { me, can } = useAuth();
  const orgCurrency = me?.organization?.currency || 'USD';
  const { data: deal, loading, error, refresh } = useApi<DealDetail>(`/deals/${id}`, { includeDeleted: true });
  const pipelinesRes = useApi<PipelineLite[]>('/pipelines', undefined, { enabled: Boolean(deal?.pipelineId) });
  const [tab, setTab] = React.useState('overview');
  const [editOpen, setEditOpen] = React.useState(false);
  const [targetStageId, setTargetStageId] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const stages = React.useMemo(() => {
    const p = (pipelinesRes.data ?? []).find((x) => x.id === deal?.pipelineId);
    return p?.stages ?? [];
  }, [pipelinesRes.data, deal?.pipelineId]);

  if (loading && !deal) {
    return (
      <div>
        <Skeleton className="mb-3 h-5 w-28" />
        <Skeleton className="mb-6 h-9 w-80" />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Skeleton className="h-96 w-full rounded-[18px]" />
          <div className="space-y-5">
            <Skeleton className="h-48 w-full rounded-[18px]" />
            <Skeleton className="h-48 w-full rounded-[18px]" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !deal) {
    return (
      <div>
        <Link href="/deals" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to deals
        </Link>
        <Card>
          <ErrorBlock message={error || 'Deal not found.'} onRetry={refresh} />
        </Card>
      </div>
    );
  }

  const deleted = Boolean(deal.deletedAt);
  const currency = deal.currency || orgCurrency;
  const products = deal.products ?? [];
  const quotes = deal.quotes ?? [];
  const history = deal.stageHistory ?? [];
  const currentStage = deal.stage ?? null;
  const currentIdx = currentStage ? stages.findIndex((s) => s.id === currentStage.id) : -1;
  const nextStage = currentIdx >= 0 && currentIdx < stages.length - 1 ? stages[currentIdx + 1] : null;
  const targetStage = targetStageId ? stages.find((s) => s.id === targetStageId) ?? null : null;
  const weighted = (deal.value * (currentStage?.isWon ? 100 : currentStage?.isLost ? 0 : deal.probability)) / 100;
  const canEdit = !deleted && can('deals.update');

  const subtotal = products.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.unitPrice) || 0), 0);
  const discountTotal = products.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.unitPrice) || 0) * ((Number(p.discountPercent) || 0) / 100), 0);
  const taxTotal = products.reduce((s, p) => {
    const net = (Number(p.quantity) || 0) * (Number(p.unitPrice) || 0) * (1 - (Number(p.discountPercent) || 0) / 100);
    return s + net * ((Number(p.taxRate) || 0) / 100);
  }, 0);
  const grandTotal = products.reduce((s, p) => s + productLineTotal(p), 0);

  const removeDeal = async () => {
    setBusy(true);
    try {
      await api(`/deals/${id}`, { method: 'DELETE' });
      toast.success('Deal moved to deleted.');
      setConfirmDelete(false);
      router.push('/deals');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const restoreDeal = async () => {
    setBusy(true);
    try {
      await api(`/deals/${id}/restore`, { method: 'POST' });
      toast.success('Deal restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async () => {
    try {
      const created = await api<{ id?: string }>(`/deals/${id}/duplicate`, { method: 'POST' });
      toast.success('Deal duplicated.');
      if (created?.id) router.push(`/deals/${created.id}`);
      else refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const quickAdvance = async () => {
    if (!nextStage) return;
    setTargetStageId(nextStage.id);
  };

  return (
    <div>
      <Link href="/deals" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" /> Back to deals
      </Link>

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>{deal.name}</span>
            <StatusBadge status={currentStage?.name} color={currentStage?.color} />
            <PriorityBadge priority={deal.priority} />
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-fg-2">{deal.dealNumber}</span>
            {deal.company ? (
              <>
                <span aria-hidden="true">·</span>
                <Link href={`/companies/${deal.company.id}`} className="text-primary hover:underline">
                  {deal.company.name}
                </Link>
              </>
            ) : null}
            {deal.pipeline ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{deal.pipeline.name}</span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>Created {relativeTime(deal.createdAt)}</span>
          </span>
        }
        actions={
          deleted ? (
            can('deals.delete') ? (
              <Button leftIcon={<RotateCcw className="h-4 w-4" />} loading={busy} onClick={() => void restoreDeal()}>
                Restore deal
              </Button>
            ) : null
          ) : (
            <>
              {nextStage && canEdit ? (
                <Button leftIcon={<ArrowRight className="h-4 w-4" />} onClick={() => void quickAdvance()}>
                  Move to {nextStage.name}
                </Button>
              ) : null}
              {canEdit ? (
                <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>
                  Edit
                </Button>
              ) : null}
              <DropdownMenu
                trigger={
                  <Button variant="secondary" size="icon" aria-label="More deal actions">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={[
                  ...(can('quotes.create') ? [{ label: 'Create a quote', icon: <FileText className="h-4 w-4" />, onClick: () => router.push(`/quotes?new=1&dealId=${deal.id}`) }] : []),
                  ...(can('deals.create') ? [{ label: 'Duplicate deal', icon: <Copy className="h-4 w-4" />, onClick: () => void duplicate() }] : []),
                  ...(can('activities.create') ? [{ label: 'Log an activity', icon: <Phone className="h-4 w-4" />, onClick: () => router.push(`/activities?new=1&dealId=${deal.id}&type=MEETING`) }] : []),
                  ...(can('tasks.create') ? [{ label: 'Create a task', icon: <Target className="h-4 w-4" />, onClick: () => router.push(`/tasks?new=1&dealId=${deal.id}`) }] : []),
                  ...(can('communications.send') ? [{ label: 'Send an email', icon: <Mail className="h-4 w-4" />, onClick: () => router.push(`/communications?tab=send&dealId=${deal.id}`) }] : []),
                  ...(can('deals.delete')
                    ? [{ label: 'Delete deal', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(true) }]
                    : []),
                ]}
              />
            </>
          )
        }
      />

      {deleted ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <span>This deal was deleted{deal.deletedAt ? ` ${formatDate(deal.deletedAt)}` : ''} and is excluded from pipeline totals and forecasts.</span>
          {can('deals.delete') ? (
            <Button variant="secondary" size="sm" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} loading={busy} onClick={() => void restoreDeal()}>
              Restore
            </Button>
          ) : null}
        </div>
      ) : null}

      {currentStage?.isWon ? (
        <div className="mb-4 flex items-center gap-2.5 rounded-[12px] border border-success/30 bg-success-soft px-4 py-3 text-[13px] text-success">
          <Check className="h-4 w-4 shrink-0" strokeWidth={3} />
          <span>
            <span className="font-bold">Deal won</span>
            {deal.wonAt ? ` on ${formatDate(deal.wonAt)}` : ''} — {formatCurrency(deal.value, currency, { decimals: 0 })} closed-won revenue.
          </span>
        </div>
      ) : null}
      {currentStage?.isLost ? (
        <div className="mb-4 flex items-center gap-2.5 rounded-[12px] border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger">
          <X className="h-4 w-4 shrink-0" />
          <span>
            <span className="font-bold">Deal lost</span>
            {deal.lostAt ? ` on ${formatDate(deal.lostAt)}` : ''}
            {deal.lostReason ? ` — ${deal.lostReason}` : ''}.
          </span>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main column */}
        <Card className="min-w-0 overflow-hidden">
          <Tabs
            className="px-4"
            ariaLabel="Deal sections"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'overview', label: 'Overview' },
              { value: 'quotes', label: 'Quotes', count: quotes.length },
              { value: 'timeline', label: 'Timeline', icon: <History className="h-4 w-4" /> },
              { value: 'notes', label: 'Notes', icon: <StickyNote className="h-4 w-4" /> },
              { value: 'attachments', label: 'Attachments', icon: <Paperclip className="h-4 w-4" /> },
            ]}
          />
          <div className="p-5">
            {tab === 'overview' ? (
              <div className="space-y-6">
                {deal.description ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Description</h3>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-2">{deal.description}</p>
                  </div>
                ) : null}

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Deal details</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Deal value">
                      <span className="text-[15px] font-bold tabular-nums text-fg">{formatCurrency(deal.value, currency, { decimals: 0 })}</span>
                    </KeyValue>
                    <KeyValue label="Weighted value">
                      <span className="tabular-nums">{formatCurrency(weighted, currency, { decimals: 0 })}</span>{' '}
                      <span className="text-[12px] text-muted">({currentStage?.isWon ? 100 : currentStage?.isLost ? 0 : deal.probability}%)</span>
                    </KeyValue>
                    <KeyValue label="Stage">{currentStage ? <StatusBadge status={currentStage.name} color={currentStage.color} /> : null}</KeyValue>
                    <KeyValue label="Probability">{deal.probability}%</KeyValue>
                    <KeyValue label="Expected close date">{deal.expectedCloseDate ? formatDate(deal.expectedCloseDate) : null}</KeyValue>
                    <KeyValue label="Priority">{deal.priority ? <PriorityBadge priority={deal.priority} /> : null}</KeyValue>
                    <KeyValue label="Pipeline">{deal.pipeline?.name || null}</KeyValue>
                    <KeyValue label="Deal type">{deal.type || null}</KeyValue>
                    <KeyValue label="Source">{deal.source || null}</KeyValue>
                    <KeyValue label="Owner">
                      {deal.owner ? (
                        <span className="inline-flex items-center gap-2">
                          <Avatar name={personName(deal.owner)} src={deal.owner.avatarUrl} size="xs" />
                          {personName(deal.owner)}
                        </span>
                      ) : (
                        'Unassigned'
                      )}
                    </KeyValue>
                    <KeyValue label="Created">
                      {formatDateTime(deal.createdAt)}
                      {deal.createdBy ? ` by ${personName(deal.createdBy)}` : ''}
                    </KeyValue>
                    <KeyValue label="Last updated">{formatDateTime(deal.updatedAt)}</KeyValue>
                  </dl>
                </div>

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">People &amp; accounts</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Company">
                      {deal.company ? (
                        <Link href={`/companies/${deal.company.id}`} className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
                          <Building2 className="h-3.5 w-3.5" /> {deal.company.name}
                        </Link>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Primary contact">
                      {deal.contact ? (
                        <Link href={`/contacts/${deal.contact.id}`} className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
                          <UserRound className="h-3.5 w-3.5" /> {deal.contact.firstName} {deal.contact.lastName}
                        </Link>
                      ) : null}
                    </KeyValue>
                    {deal.contact ? (
                      <>
                        <KeyValue label="Contact email">
                          <a href={`mailto:${deal.contact.email}`} className="text-primary hover:underline">{deal.contact.email}</a>
                        </KeyValue>
                        <KeyValue label="Contact phone">{deal.contact.phone || null}</KeyValue>
                      </>
                    ) : null}
                    {deal.lead ? (
                      <KeyValue label="Originating lead">
                        <Link href={`/leads/${deal.lead.id}`} className="font-semibold text-primary hover:underline">
                          {deal.lead.firstName} {deal.lead.lastName} ({deal.lead.leadNumber})
                        </Link>
                      </KeyValue>
                    ) : null}
                  </dl>
                </div>

                <div>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                    <h3 className="text-[12px] font-bold uppercase tracking-wide text-muted">Products</h3>
                    {canEdit ? (
                      <button type="button" onClick={() => setEditOpen(true)} className="text-[12.5px] font-semibold text-primary hover:underline">
                        Edit products
                      </button>
                    ) : null}
                  </div>
                  {products.length === 0 ? (
                    <p className="rounded-[12px] border border-dashed border-border-strong px-4 py-5 text-center text-[13px] text-muted">
                      No products are attached to this deal. {canEdit ? 'Edit the deal to add items from your catalog.' : ''}
                    </p>
                  ) : (
                    <div className="vc-scroll overflow-x-auto rounded-[12px] border border-border">
                      <table className="vc-table w-full min-w-[560px]">
                        <thead>
                          <tr>
                            <th scope="col">Product</th>
                            <th scope="col" className="!text-right">Qty</th>
                            <th scope="col" className="!text-right">Unit price</th>
                            <th scope="col" className="!text-right">Discount</th>
                            <th scope="col" className="!text-right">Tax</th>
                            <th scope="col" className="!text-right">Line total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {products.map((p) => (
                            <tr key={p.id}>
                              <td>
                                <p className="font-semibold text-fg">{p.product?.name || 'Product'}</p>
                                {p.product?.sku ? <p className="text-[12px] text-muted">{p.product.sku}</p> : null}
                              </td>
                              <td className="text-right tabular-nums">{p.quantity}</td>
                              <td className="text-right tabular-nums">{formatCurrency(p.unitPrice, currency)}</td>
                              <td className="text-right tabular-nums">{p.discountPercent ? `${p.discountPercent}%` : '—'}</td>
                              <td className="text-right tabular-nums">{p.taxRate ? `${p.taxRate}%` : '—'}</td>
                              <td className="text-right font-semibold tabular-nums text-fg">{formatCurrency(productLineTotal(p), currency)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {products.length > 0 ? (
                    <dl className="ml-auto mt-3 w-full max-w-[300px] space-y-1 text-[13px]">
                      <div className="flex justify-between">
                        <dt className="text-muted">Subtotal</dt>
                        <dd className="tabular-nums text-fg-2">{formatCurrency(subtotal, currency)}</dd>
                      </div>
                      {discountTotal > 0 ? (
                        <div className="flex justify-between">
                          <dt className="text-muted">Discounts</dt>
                          <dd className="tabular-nums text-danger">−{formatCurrency(discountTotal, currency)}</dd>
                        </div>
                      ) : null}
                      {taxTotal > 0 ? (
                        <div className="flex justify-between">
                          <dt className="text-muted">Tax</dt>
                          <dd className="tabular-nums text-fg-2">{formatCurrency(taxTotal, currency)}</dd>
                        </div>
                      ) : null}
                      <div className="flex justify-between border-t border-border pt-1.5 text-[14px] font-bold">
                        <dt className="text-fg">Products total</dt>
                        <dd className="tabular-nums text-fg">{formatCurrency(grandTotal, currency)}</dd>
                      </div>
                    </dl>
                  ) : null}
                </div>
              </div>
            ) : null}

            {tab === 'quotes' ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">{quotes.length === 0 ? 'No quotes have been prepared for this deal yet.' : `${quotes.length} quote${quotes.length === 1 ? '' : 's'} linked to this deal.`}</p>
                  {!deleted && can('quotes.create') ? (
                    <Button variant="secondary" size="sm" leftIcon={<FileText className="h-3.5 w-3.5" />} onClick={() => router.push(`/quotes?new=1&dealId=${deal.id}`)}>
                      Create quote
                    </Button>
                  ) : null}
                </div>
                {quotes.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-border-strong px-4 py-10 text-center">
                    <FileText className="mx-auto mb-2 h-6 w-6 text-muted" />
                    <p className="text-sm font-semibold text-fg">No quotes yet</p>
                    <p className="mt-1 text-[13px] text-muted">Build a branded quote with line items, taxes and a downloadable PDF.</p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {quotes.map((qt) => (
                      <li key={qt.id}>
                        <Link href={`/quotes?open=${qt.id}`} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-border bg-surface-2/60 px-3.5 py-3 transition-colors hover:border-primary/40 hover:bg-primary-soft/40">
                          <FileText className="h-4 w-4 shrink-0 text-primary" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-semibold text-fg">{qt.title}</p>
                            <p className="text-[12px] text-muted">
                              {qt.quoteNumber}
                              {qt.validUntil ? ` · valid until ${formatDate(qt.validUntil)}` : ''}
                            </p>
                          </div>
                          <StatusBadge status={qt.status} />
                          <span className="w-24 shrink-0 text-right text-[13.5px] font-bold tabular-nums text-fg">{formatCurrency(qt.grandTotal, qt.currency, { decimals: 0 })}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {tab === 'timeline' ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">Activities, stage changes, emails and system events for this deal.</p>
                  {!deleted ? (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" size="sm" leftIcon={<Phone className="h-3.5 w-3.5" />} onClick={() => router.push(`/activities?new=1&dealId=${deal.id}&type=MEETING`)}>
                        Log activity
                      </Button>
                      <Button variant="secondary" size="sm" leftIcon={<Target className="h-3.5 w-3.5" />} onClick={() => router.push(`/tasks?new=1&dealId=${deal.id}`)}>
                        Add task
                      </Button>
                      <Button variant="secondary" size="sm" leftIcon={<Mail className="h-3.5 w-3.5" />} onClick={() => router.push(`/communications?tab=send&dealId=${deal.id}`)}>
                        Send email
                      </Button>
                    </div>
                  ) : null}
                </div>
                <TimelinePanel entity="deal" id={deal.id} />
              </div>
            ) : null}

            {tab === 'notes' ? <NotesPanel entity="deal" id={deal.id} canWrite={!deleted && can('deals.update')} /> : null}
            {tab === 'attachments' ? <AttachmentsPanel entity="deal" id={deal.id} canWrite={!deleted && can('deals.update')} /> : null}
          </div>
        </Card>

        {/* Sidebar */}
        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-[15px] font-bold text-fg">
                  <CircleDollarSign className="h-4 w-4 text-primary" /> Deal value
                </h3>
                <p className="mt-0.5 text-[12.5px] text-muted">Weighted forecast at {currentStage?.isWon ? 100 : currentStage?.isLost ? 0 : deal.probability}% probability.</p>
              </div>
              <Badge tone="primary" className="shrink-0 tabular-nums">
                {formatCurrency(deal.value, currency, { decimals: 0 })}
              </Badge>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-[11px] border border-border bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[12px] text-muted">Weighted</dt>
                <dd className="text-[16px] font-bold tabular-nums text-fg">{formatCurrency(weighted, currency, { decimals: 0 })}</dd>
              </div>
              <div className="rounded-[11px] border border-border bg-surface-2/60 px-3 py-2.5">
                <dt className="flex items-center gap-1 text-[12px] text-muted">
                  <CalendarClock className="h-3 w-3" /> Expected close
                </dt>
                <dd className="text-[14px] font-bold text-fg">{deal.expectedCloseDate ? formatDate(deal.expectedCloseDate) : 'Not set'}</dd>
              </div>
            </dl>
            {products.length > 0 ? (
              <p className="mt-3 flex items-center justify-between rounded-[10px] border border-border bg-surface-2/60 px-3 py-2 text-[12.5px]">
                <span className="text-muted">Catalog items total</span>
                <span className="font-semibold tabular-nums text-fg">{formatCurrency(grandTotal, currency)}</span>
              </p>
            ) : null}
          </Card>

          <SectionCard
            title="Pipeline progress"
            description={deal.pipeline?.name}
            actions={
              !deleted && can('deals.update') && stages.length > 0 ? (
                <Link href="/pipelines" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
                  Board <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : undefined
            }
          >
            {stages.length === 0 ? (
              <div className="space-y-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : (
              <>
                <ol className="space-y-1.5">
                  {stages.map((s, idx) => {
                    const isCurrent = s.id === currentStage?.id;
                    const isPast = currentIdx >= 0 && idx < currentIdx && !currentStage?.isLost;
                    const clickable = !deleted && can('deals.update') && !isCurrent;
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          disabled={!clickable}
                          onClick={() => setTargetStageId(s.id)}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-[10px] border px-3 py-2 text-left transition-colors',
                            isCurrent ? 'border-primary/40 bg-primary-soft' : 'border-border bg-surface-2/40',
                            clickable && 'hover:border-primary/40 hover:bg-primary-soft/50',
                            !clickable && 'cursor-default',
                          )}
                          aria-current={isCurrent ? 'step' : undefined}
                        >
                          <span
                            className={cn(
                              'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[12px] font-bold',
                              isCurrent
                                ? 'border-transparent text-white'
                                : isPast
                                  ? 'border-success/40 bg-success-soft text-success'
                                  : 'border-border-strong bg-surface text-muted',
                            )}
                            style={isCurrent ? { backgroundColor: s.color } : undefined}
                          >
                            {isCurrent ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : isPast ? <Check className="h-3 w-3" strokeWidth={3} /> : idx + 1}
                          </span>
                          <span className={cn('min-w-0 flex-1 truncate text-[13px]', isCurrent ? 'font-bold text-fg' : 'font-medium text-fg-2')}>{s.name}</span>
                          {s.isWon ? <Badge tone="success">Won</Badge> : s.isLost ? <Badge tone="danger">Lost</Badge> : <span className="shrink-0 text-[12px] tabular-nums text-muted">{s.probability}%</span>}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-2.5 flex items-center gap-1.5 text-[12px] text-muted">
                  <TrendingUp className="h-3.5 w-3.5" />
                  {currentStage?.isWon
                    ? 'Closed won — great work!'
                    : currentStage?.isLost
                      ? 'Closed lost.'
                      : can('deals.update')
                        ? 'Select any stage to move this deal.'
                        : 'Stage changes require deal edit permission.'}
                </p>
              </>
            )}
          </SectionCard>

          <SectionCard title="Stage history" description={history.length > 0 ? `${history.length} change${history.length === 1 ? '' : 's'}` : undefined}>
            {history.length === 0 ? (
              <p className="text-[13px] text-muted">No stage changes recorded yet. The deal is in its initial stage.</p>
            ) : (
              <ul className="space-y-3">
                {history.map((h) => (
                  <li key={h.id} className="relative border-l-2 border-border pl-3.5">
                    <span
                      className="absolute -left-[5px] top-1 h-2 w-2 rounded-full ring-2 ring-surface"
                      style={{ backgroundColor: h.toStage?.color || 'var(--primary)' }}
                    />
                    <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                      {h.fromStage ? (
                        <>
                          <span className="text-muted">{h.fromStage.name}</span>
                          <ArrowRight className="h-3 w-3 text-muted" />
                        </>
                      ) : (
                        <span className="text-muted">Created in</span>
                      )}
                      <span className="font-semibold text-fg">{h.toStage?.name || 'Unknown stage'}</span>
                    </div>
                    {h.note ? <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] text-fg-2">{h.note}</p> : null}
                    <p className="mt-0.5 text-[12px] text-muted">
                      {formatDateTime(h.createdAt)}
                      {h.changedBy ? ` · ${personName(h.changedBy)}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title="Tags &amp; custom fields">
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Tags</p>
                <TagList tags={deal.tags} />
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Custom fields</p>
                <CustomFieldsView module="DEAL" values={deal.customFields} />
              </div>
            </div>
          </SectionCard>
        </div>
      </div>

      <DealFormModal open={editOpen} onClose={() => setEditOpen(false)} deal={deal} onSaved={() => refresh()} />

      <StageModal
        open={Boolean(targetStageId)}
        onClose={() => setTargetStageId(null)}
        deal={deal}
        target={targetStage}
        onMoved={() => refresh()}
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={removeDeal}
        loading={busy}
        title="Delete this deal?"
        message={
          <>
            <span className="font-semibold text-fg">{deal.name} ({deal.dealNumber})</span> will be moved to deleted and removed from pipeline totals and forecasts. You can restore it later from the Deleted view on the deals page.
          </>
        }
        confirmLabel="Delete deal"
      />
    </div>
  );
}
