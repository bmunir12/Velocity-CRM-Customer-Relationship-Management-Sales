'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  UserRound,
  XCircle,
} from 'lucide-react';
import { Badge, Button, ConfirmDialog, DropdownMenu, Field, Input, Modal, Select, Skeleton, Textarea } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { quoteStatusTone } from '@/components/app/crm-bits';
import { useCrmRelations, type RelationOption } from '@/components/app/relation-fields';
import { api, downloadFile, errorMessage, openFile } from '@/lib/client/api';
import { dateInputValue, formatCurrency, formatDate, formatDateTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { QUOTE_STATUS_LABELS, QUOTE_STATUSES } from '@/lib/constants';
import { calculateQuoteTotals } from '@/lib/quotes';

export interface QuoteItemRecord {
  id?: string;
  productId: string | null;
  name: string;
  description: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  taxRate: number;
  lineTotal?: number;
}

export interface QuoteDetail {
  id: string;
  quoteNumber: string;
  title: string;
  status: string;
  currency: string;
  issueDate: string;
  validUntil: string | null;
  terms: string | null;
  notes: string | null;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  dealId: string | null;
  contactId: string | null;
  companyId: string | null;
  createdAt?: string;
  owner?: { id: string; firstName: string; lastName: string; avatarUrl?: string | null } | null;
  company?: { id: string; name: string; email?: string | null; phone?: string | null; address?: string | null; city?: string | null; state?: string | null; country?: string | null } | null;
  contact?: { id: string; firstName: string; lastName: string; email?: string | null; phone?: string | null; address?: string | null; city?: string | null; state?: string | null; country?: string | null } | null;
  deal?: { id: string; name: string; value?: number } | null;
  items: QuoteItemRecord[];
}

interface ProductLite {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  unitPrice: number;
  taxRate: number;
  currency: string;
  type: string;
  status: string;
}

interface ItemDraft {
  key: string;
  productId: string;
  name: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
}

function newItemKey() {
  return `i-${Math.random().toString(36).slice(2, 9)}`;
}

function draftFromItem(i: QuoteItemRecord): ItemDraft {
  return {
    key: i.id ?? newItemKey(),
    productId: i.productId ?? '',
    name: i.name,
    description: i.description ?? '',
    quantity: String(i.quantity),
    unitPrice: String(i.unitPrice),
    discountPercent: String(i.discountPercent ?? 0),
    taxRate: String(i.taxRate ?? 0),
  };
}

function blankItem(): ItemDraft {
  return { key: newItemKey(), productId: '', name: '', description: '', quantity: '1', unitPrice: '0', discountPercent: '0', taxRate: '0' };
}

function num(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

const QUOTE_FORM_ID = 'quote-builder-form';

export function QuoteFormModal({
  open,
  onClose,
  quote,
  defaults,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  quote?: QuoteDetail | null;
  defaults?: { dealId?: string; companyId?: string; contactId?: string; title?: string; dealName?: string };
  onSaved: (saved: QuoteDetail) => void;
}) {
  const editing = Boolean(quote?.id);
  const { me } = useAuth();
  const orgCurrency = me?.organization?.currency || 'USD';
  const relations = useCrmRelations(open);
  const productsRes = useApi<ProductLite[]>('/products', { pageSize: 100, status: 'ACTIVE', sortBy: 'name', sortDir: 'asc' }, { enabled: open });
  const products = React.useMemo(() => productsRes.data ?? [], [productsRes.data]);

  const [values, setValues] = React.useState<Record<string, any>>({});
  const [items, setItems] = React.useState<ItemDraft[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (quote?.id) {
      setValues({
        title: quote.title,
        dealId: quote.dealId ?? '',
        companyId: quote.companyId ?? '',
        contactId: quote.contactId ?? '',
        currency: quote.currency || orgCurrency,
        issueDate: dateInputValue(quote.issueDate),
        validUntil: dateInputValue(quote.validUntil),
        terms: quote.terms ?? '',
        notes: quote.notes ?? '',
      });
      setItems(quote.items.map(draftFromItem));
    } else {
      const today = new Date();
      const valid = new Date(today.getTime() + 14 * 86_400_000);
      setValues({
        title: defaults?.title || (defaults?.dealName ? `Quote for ${defaults.dealName}` : ''),
        dealId: defaults?.dealId || '',
        companyId: defaults?.companyId || '',
        contactId: defaults?.contactId || '',
        currency: orgCurrency,
        issueDate: dateInputValue(today),
        validUntil: dateInputValue(valid),
        terms: 'Payment due within 30 days of acceptance. Prices are valid until the expiry date.',
        notes: '',
      });
      setItems([blankItem()]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, quote]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const clearItemsError = () =>
    setErrors((e) => {
      if (!e.items) return e;
      const next = { ...e };
      delete next.items;
      return next;
    });

  const updateItem = (key: string, patch: Partial<ItemDraft>) => {
    setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it)));
    clearItemsError();
  };

  const addBlank = () => {
    setItems((list) => [...list, blankItem()]);
    clearItemsError();
  };

  const addProduct = (productId: string) => {
    if (!productId) return;
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    setItems((list) => {
      // If the only row is an untouched blank row, replace it.
      const isBlankRow = (it: ItemDraft) => !it.name.trim() && !it.productId;
      const filled = list.filter((it) => !isBlankRow(it));
      return [
        ...filled,
        {
          key: newItemKey(),
          productId: p.id,
          name: p.name,
          description: p.description ?? '',
          quantity: '1',
          unitPrice: String(p.unitPrice),
          discountPercent: '0',
          taxRate: String(p.taxRate ?? 0),
        },
      ];
    });
    clearItemsError();
  };

  const removeItem = (key: string) => setItems((list) => list.filter((it) => it.key !== key));

  const totals = React.useMemo(
    () =>
      calculateQuoteTotals(
        items.map((it) => ({
          quantity: num(it.quantity),
          unitPrice: num(it.unitPrice),
          discountPercent: num(it.discountPercent),
          taxRate: num(it.taxRate),
        })),
      ),
    [items],
  );

  const currency = (values.currency || orgCurrency || 'USD').toUpperCase();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    const cleanItems = items.filter((it) => it.name.trim() || it.productId);
    if (cleanItems.length === 0) {
      setErrors({ items: 'Add at least one line item — pick a product or add a custom line.' });
      setFormError('Add at least one line item.');
      return;
    }
    setSaving(true);
    const payload = {
      title: values.title,
      dealId: values.dealId || null,
      companyId: values.companyId || null,
      contactId: values.contactId || null,
      currency,
      issueDate: values.issueDate ? new Date(`${values.issueDate}T12:00:00`).toISOString() : null,
      validUntil: values.validUntil ? new Date(`${values.validUntil}T12:00:00`).toISOString() : null,
      terms: values.terms || null,
      notes: values.notes || null,
      items: cleanItems.map((it) => ({
        productId: it.productId || null,
        name: it.name,
        description: it.description || null,
        quantity: num(it.quantity),
        unitPrice: num(it.unitPrice),
        discountPercent: num(it.discountPercent),
        taxRate: num(it.taxRate),
      })),
    };
    try {
      const saved = editing
        ? await api<QuoteDetail>(`/quotes/${quote!.id}`, { method: 'PATCH', body: payload })
        : await api<QuoteDetail>('/quotes', { method: 'POST', body: payload });
      toast.success(editing ? 'Quote updated.' : `Quote ${saved.quoteNumber} created.`);
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(
        err,
        (errs) => {
          const mapped: Record<string, string> = {};
          for (const [k, v] of Object.entries(errs)) mapped[k.startsWith('items') ? 'items' : k] = v;
          setErrors(mapped);
        },
        setFormError,
        'Unable to save quote.',
      );
    } finally {
      setSaving(false);
    }
  };

  const contact = relations.contacts.find((c) => c.value === values.contactId);
  const company = relations.companies.find((c) => c.value === values.companyId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="2xl"
      title={editing ? `Edit quote · ${quote?.quoteNumber}` : 'New quote'}
      description="Build a branded, itemised quotation. Totals are recalculated on save and the PDF is generated live from the stored record."
      footer={
        <>
          <div className="mr-auto hidden text-right sm:block">
            <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Grand total</p>
            <p className="text-[17px] font-extrabold tabular-nums text-fg">{formatCurrency(totals.grandTotal, currency)}</p>
          </div>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={QUOTE_FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Create quote'}
          </Button>
        </>
      }
    >
      <form id={QUOTE_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-5">
          <FormGrid>
            <Field label="Quote title" htmlFor="quote-title" required error={errors.title} className="sm:col-span-2">
              <Input id="quote-title" value={values.title ?? ''} onChange={(e) => set('title', e.target.value)} maxLength={150} placeholder="e.g. Q1 Platform Rollout — Acme Corp" />
            </Field>
            <Field label="Company" htmlFor="quote-companyId" error={errors.companyId}>
              <Select id="quote-companyId" value={values.companyId ?? ''} onChange={(e) => set('companyId', e.target.value)}>
                <option value="">No company</option>
                {relations.companies.map((o: RelationOption) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Contact" htmlFor="quote-contactId" error={errors.contactId}>
              <Select id="quote-contactId" value={values.contactId ?? ''} onChange={(e) => set('contactId', e.target.value)}>
                <option value="">No contact</option>
                {relations.contacts.map((o: RelationOption) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Deal" htmlFor="quote-dealId" error={errors.dealId}>
              <Select id="quote-dealId" value={values.dealId ?? ''} onChange={(e) => set('dealId', e.target.value)}>
                <option value="">No deal</option>
                {relations.deals.map((o: RelationOption) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Currency" htmlFor="quote-currency" error={errors.currency} hint="3-letter ISO code.">
              <Input id="quote-currency" value={values.currency ?? ''} onChange={(e) => set('currency', e.target.value.toUpperCase())} maxLength={3} placeholder={orgCurrency} />
            </Field>
            <Field label="Issue date" htmlFor="quote-issueDate" error={errors.issueDate}>
              <Input id="quote-issueDate" type="date" value={values.issueDate ?? ''} onChange={(e) => set('issueDate', e.target.value)} />
            </Field>
            <Field label="Valid until" htmlFor="quote-validUntil" error={errors.validUntil} hint="The expiry date shown on the quote.">
              <Input id="quote-validUntil" type="date" value={values.validUntil ?? ''} onChange={(e) => set('validUntil', e.target.value)} min={values.issueDate || undefined} />
            </Field>
          </FormGrid>

          {/* Line items */}
          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <div>
                <h3 className="text-[12px] font-bold uppercase tracking-wide text-muted">Line items ({items.length})</h3>
                <p className="mt-0.5 text-[12px] text-muted">Pick a catalog product to prefill price and tax, or add custom lines for anything else.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Add product from catalog"
                  value=""
                  onChange={(e) => addProduct(e.target.value)}
                  className="h-10 w-[210px] text-[12.5px]"
                  disabled={products.length === 0}
                >
                  <option value="">{products.length === 0 ? 'No active products' : '+ Add product from catalog…'}</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {formatCurrency(p.unitPrice, p.currency || currency, { decimals: 0 })}
                    </option>
                  ))}
                </Select>
                <Button type="button" variant="secondary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={addBlank}>
                  Custom line
                </Button>
              </div>
            </div>

            {errors.items ? (
              <p role="alert" className="mb-2 rounded-[10px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-danger">
                {errors.items}
              </p>
            ) : null}

            {items.length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-border-strong px-4 py-8 text-center text-[13px] text-muted">
                No line items yet. Add a product from the catalog or a custom line above.
              </div>
            ) : (
              <div className="space-y-2.5">
                {items.map((it, idx) => {
                  const lineTotals = totals.lines[idx];
                  return (
                    <div key={it.key} className="rounded-[12px] border border-border bg-surface-2/50 p-3">
                      <div className="grid gap-2.5 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-4">
                          <label htmlFor={`qi-name-${it.key}`} className="mb-1 block text-[12px] font-semibold text-fg-2">
                            Item name <span className="text-danger">*</span>
                          </label>
                          <Input id={`qi-name-${it.key}`} value={it.name} onChange={(e) => updateItem(it.key, { name: e.target.value })} maxLength={150} placeholder="Item or service name" />
                        </div>
                        <div className="sm:col-span-1">
                          <label htmlFor={`qi-qty-${it.key}`} className="mb-1 block text-[12px] font-semibold text-fg-2">
                            Qty
                          </label>
                          <Input id={`qi-qty-${it.key}`} type="number" min={0} step="any" value={it.quantity} onChange={(e) => updateItem(it.key, { quantity: e.target.value })} className="!px-2 text-right" />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor={`qi-price-${it.key}`} className="mb-1 block text-[12px] font-semibold text-fg-2">
                            Unit price
                          </label>
                          <Input id={`qi-price-${it.key}`} type="number" min={0} step="0.01" value={it.unitPrice} onChange={(e) => updateItem(it.key, { unitPrice: e.target.value })} className="!px-2 text-right" />
                        </div>
                        <div className="sm:col-span-1">
                          <label htmlFor={`qi-disc-${it.key}`} className="mb-1 block text-[12px] font-semibold text-fg-2">
                            Disc %
                          </label>
                          <Input id={`qi-disc-${it.key}`} type="number" min={0} max={100} step="0.01" value={it.discountPercent} onChange={(e) => updateItem(it.key, { discountPercent: e.target.value })} className="!px-2 text-right" />
                        </div>
                        <div className="sm:col-span-1">
                          <label htmlFor={`qi-tax-${it.key}`} className="mb-1 block text-[12px] font-semibold text-fg-2">
                            Tax %
                          </label>
                          <Input id={`qi-tax-${it.key}`} type="number" min={0} max={100} step="0.01" value={it.taxRate} onChange={(e) => updateItem(it.key, { taxRate: e.target.value })} className="!px-2 text-right" />
                        </div>
                        <div className="flex items-end gap-1.5 sm:col-span-3 sm:justify-end">
                          <div className="min-w-0 flex-1 text-right sm:flex-none">
                            <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Line total</p>
                            <p className="truncate text-[14px] font-extrabold tabular-nums text-fg">{formatCurrency(lineTotals?.lineTotal ?? 0, currency)}</p>
                          </div>
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove line item ${it.name || idx + 1}`} onClick={() => removeItem(it.key)} className="shrink-0 hover:!bg-danger-soft hover:!text-danger">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-2">
                        <label htmlFor={`qi-desc-${it.key}`} className="sr-only">
                          Description
                        </label>
                        <Input id={`qi-desc-${it.key}`} value={it.description} onChange={(e) => updateItem(it.key, { description: e.target.value })} maxLength={500} placeholder="Optional line description (appears under the item on the quote and PDF)" className="!h-10 text-[12.5px]" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Totals */}
            <div className="mt-3 flex justify-end">
              <dl className="w-full max-w-[300px] space-y-1.5 rounded-[12px] border border-border bg-surface p-3.5 text-[13px]">
                <div className="flex items-center justify-between gap-6">
                  <dt className="text-muted">Subtotal</dt>
                  <dd className="font-semibold tabular-nums text-fg">{formatCurrency(totals.subtotal, currency)}</dd>
                </div>
                <div className="flex items-center justify-between gap-6">
                  <dt className="text-muted">Discounts</dt>
                  <dd className="font-semibold tabular-nums text-danger">−{formatCurrency(totals.discountTotal, currency)}</dd>
                </div>
                <div className="flex items-center justify-between gap-6">
                  <dt className="text-muted">Tax</dt>
                  <dd className="font-semibold tabular-nums text-fg">{formatCurrency(totals.taxTotal, currency)}</dd>
                </div>
                <div className="flex items-center justify-between gap-6 border-t border-border pt-2">
                  <dt className="font-bold text-fg">Grand total</dt>
                  <dd className="text-[16px] font-extrabold tabular-nums text-primary">{formatCurrency(totals.grandTotal, currency)}</dd>
                </div>
              </dl>
            </div>
          </div>

          <FormGrid>
            <Field label="Terms & conditions" htmlFor="quote-terms" error={errors.terms} className="sm:col-span-2">
              <Textarea id="quote-terms" rows={3} value={values.terms ?? ''} onChange={(e) => set('terms', e.target.value)} maxLength={5000} placeholder="Payment terms, validity, delivery…" />
            </Field>
            <Field label="Internal notes" htmlFor="quote-notes" error={errors.notes} hint="Not printed on the PDF." className="sm:col-span-2">
              <Textarea id="quote-notes" rows={2} value={values.notes ?? ''} onChange={(e) => set('notes', e.target.value)} maxLength={5000} placeholder="Notes for your team" />
            </Field>
          </FormGrid>

          {(contact || company) && (
            <p className="text-[12px] text-muted">
              This quote will be addressed to{' '}
              <span className="font-semibold text-fg-2">
                {contact ? contact.label : company ? company.label : ''}
              </span>
              {contact && company ? ' at ' : ''}
              {contact && company ? <span className="font-semibold text-fg-2">{company.label}</span> : null}.
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Detail modal
// ---------------------------------------------------------------------------

export function QuoteDetailModal({
  quoteId,
  onClose,
  onChanged,
  onEdit,
  onDuplicated,
}: {
  quoteId: string | null;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (quote: QuoteDetail) => void;
  onDuplicated: (newId: string) => void;
}) {
  const { can } = useAuth();
  const { data: quote, loading, error, refresh } = useApi<QuoteDetail>(quoteId ? `/quotes/${quoteId}` : null, undefined, { enabled: Boolean(quoteId) });
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  React.useEffect(() => {
    setConfirmDelete(false);
    setBusy(null);
  }, [quoteId]);

  const setStatus = async (status: string) => {
    if (!quote) return;
    setBusy(`status-${status}`);
    try {
      await api(`/quotes/${quote.id}/status`, { method: 'PATCH', body: { status } });
      toast.success(`Quote marked as ${QUOTE_STATUS_LABELS[status] ?? status}.`);
      refresh();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const duplicate = async () => {
    if (!quote) return;
    setBusy('duplicate');
    try {
      const copy = await api<QuoteDetail>(`/quotes/${quote.id}/duplicate`, { method: 'POST' });
      toast.success(`Quote duplicated as ${copy.quoteNumber}.`);
      onChanged();
      onDuplicated(copy.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!quote) return;
    setBusy('delete');
    try {
      await api(`/quotes/${quote.id}`, { method: 'DELETE' });
      toast.success('Quote deleted. You can restore it from the Deleted view.');
      setConfirmDelete(false);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async () => {
    if (!quote) return;
    setBusy('pdf');
    try {
      await downloadFile(`/quotes/${quote.id}/pdf`, undefined, `${quote.quoteNumber}.pdf`);
      toast.success('PDF downloaded.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const viewPdf = async () => {
    if (!quote) return;
    setBusy('view');
    try {
      await openFile(`/quotes/${quote.id}/pdf`, { inline: 'true' });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const editable = quote && quote.status !== 'ACCEPTED' && can('quotes.update');
  const statusTransitions = quote
    ? quote.status === 'ACCEPTED'
      ? []
      : QUOTE_STATUSES.filter((s) => s !== quote.status)
    : [];

  return (
    <>
      <Modal
        open={Boolean(quoteId)}
        onClose={onClose}
        size="2xl"
        title={
          quote ? (
            <span className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[13px] font-bold text-primary">{quote.quoteNumber}</span>
              <span className="truncate">{quote.title}</span>
              <Badge tone={quoteStatusTone(quote.status)}>{QUOTE_STATUS_LABELS[quote.status] ?? quote.status}</Badge>
            </span>
          ) : (
            'Quote'
          )
        }
        description={quote ? `Issued ${formatDate(quote.issueDate)}${quote.validUntil ? ` · valid until ${formatDate(quote.validUntil)}` : ''}${quote.owner ? ` · prepared by ${quote.owner.firstName} ${quote.owner.lastName}`.trimEnd() : ''}` : undefined}
        footer={
          quote ? (
            <>
              {can('quotes.delete') ? (
                <Button variant="ghost" className="mr-auto !text-danger hover:!bg-danger-soft" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
                  Delete
                </Button>
              ) : null}
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={() => void downloadPdf()} loading={busy === 'pdf'} disabled={busy === 'view'}>
                PDF
              </Button>
              <Button variant="secondary" leftIcon={<Eye className="h-4 w-4" />} onClick={() => void viewPdf()} loading={busy === 'view'} disabled={busy === 'pdf'}>
                View PDF
              </Button>
              {can('quotes.create') ? (
                <Button variant="secondary" leftIcon={<Copy className="h-4 w-4" />} onClick={() => void duplicate()} loading={busy === 'duplicate'}>
                  Duplicate
                </Button>
              ) : null}
              {editable ? (
                <Button leftIcon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(quote)}>
                  Edit quote
                </Button>
              ) : null}
            </>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          )
        }
      >
        {loading && !quote ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full rounded-[12px]" />
            <Skeleton className="h-[220px] w-full rounded-[12px]" />
            <Skeleton className="h-24 w-full rounded-[12px]" />
          </div>
        ) : error && !quote ? (
          <ErrorBlock message={error} onRetry={refresh} />
        ) : quote ? (
          <div className="space-y-5">
            {quote.status === 'ACCEPTED' && can('quotes.update') ? (
              <div className="flex items-start gap-2.5 rounded-[12px] border border-success/30 bg-success-soft/60 px-3.5 py-2.5 text-[12.5px] text-fg-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>
                  <span className="font-bold text-fg">This quote has been accepted</span> and is now locked for editing. Use <span className="font-semibold">Duplicate</span> to create a revised draft if needed.
                </span>
              </div>
            ) : null}

            {/* Meta cards */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[12px] border border-border bg-surface-2/60 p-3.5">
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Prepared for</p>
                {quote.company ? (
                  <Link href={`/companies/${quote.company.id}`} className="mt-1.5 flex items-center gap-1.5 text-[13px] font-bold text-fg hover:text-primary hover:underline">
                    <Building2 className="h-4 w-4 shrink-0 text-muted" /> <span className="truncate">{quote.company.name}</span>
                  </Link>
                ) : (
                  <p className="mt-1.5 text-[13px] text-muted">No company</p>
                )}
                {quote.contact ? (
                  <Link href={`/contacts/${quote.contact.id}`} className="mt-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-fg-2 hover:text-primary hover:underline">
                    <UserRound className="h-3.5 w-3.5 shrink-0 text-muted" /> <span className="truncate">{quote.contact.firstName} {quote.contact.lastName}</span>
                  </Link>
                ) : null}
                {quote.contact?.email ? <p className="mt-1 truncate text-[12px] text-muted">{quote.contact.email}</p> : null}
              </div>
              <div className="rounded-[12px] border border-border bg-surface-2/60 p-3.5">
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Related deal</p>
                {quote.deal ? (
                  <Link href={`/deals/${quote.deal.id}`} className="mt-1.5 block truncate text-[13px] font-bold text-fg hover:text-primary hover:underline">
                    {quote.deal.name}
                  </Link>
                ) : (
                  <p className="mt-1.5 text-[13px] text-muted">Not linked to a deal</p>
                )}
                {quote.deal?.value != null ? <p className="mt-1 text-[12px] text-muted">Deal value {formatCurrency(quote.deal.value, quote.currency, { decimals: 0 })}</p> : null}
              </div>
              <div className="rounded-[12px] border border-primary/30 bg-primary-soft/60 p-3.5">
                <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Grand total</p>
                <p className="mt-1 text-[22px] font-extrabold leading-tight tabular-nums text-fg">{formatCurrency(quote.grandTotal, quote.currency)}</p>
                <p className="mt-1 text-[12px] text-muted">{quote.items.length} line item{quote.items.length === 1 ? '' : 's'} · {quote.currency}</p>
              </div>
            </div>

            {/* Items table */}
            <div className="vc-scroll overflow-x-auto rounded-[12px] border border-border">
              <table className="vc-table w-full min-w-[640px]">
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col" className="!text-right">Qty</th>
                    <th scope="col" className="!text-right">Unit price</th>
                    <th scope="col" className="!text-right">Discount</th>
                    <th scope="col" className="!text-right">Tax</th>
                    <th scope="col" className="!text-right">Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {quote.items.map((it, idx) => (
                    <tr key={it.id ?? idx}>
                      <td>
                        <p className="font-semibold text-fg">{it.name}</p>
                        {it.description ? <p className="mt-0.5 text-[12px] text-muted">{it.description}</p> : null}
                      </td>
                      <td className="text-right tabular-nums">{it.quantity}</td>
                      <td className="text-right tabular-nums">{formatCurrency(it.unitPrice, quote.currency)}</td>
                      <td className="text-right tabular-nums">{it.discountPercent ? `${it.discountPercent}%` : '—'}</td>
                      <td className="text-right tabular-nums">{it.taxRate ? `${it.taxRate}%` : '—'}</td>
                      <td className="text-right font-bold tabular-nums text-fg">{formatCurrency(it.lineTotal ?? it.quantity * it.unitPrice, quote.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals */}
            <div className="flex justify-end">
              <dl className="w-full max-w-[320px] space-y-1.5 rounded-[12px] border border-border bg-surface p-4 text-[13px]">
                <div className="flex items-center justify-between gap-6">
                  <dt className="text-muted">Subtotal</dt>
                  <dd className="font-semibold tabular-nums text-fg">{formatCurrency(quote.subtotal, quote.currency)}</dd>
                </div>
                <div className="flex items-center justify-between gap-6">
                  <dt className="text-muted">Discounts</dt>
                  <dd className="font-semibold tabular-nums text-danger">−{formatCurrency(quote.discountTotal, quote.currency)}</dd>
                </div>
                <div className="flex items-center justify-between gap-6">
                  <dt className="text-muted">Tax</dt>
                  <dd className="font-semibold tabular-nums text-fg">{formatCurrency(quote.taxTotal, quote.currency)}</dd>
                </div>
                <div className="flex items-center justify-between gap-6 border-t border-border pt-2">
                  <dt className="font-bold text-fg">Grand total</dt>
                  <dd className="text-[17px] font-extrabold tabular-nums text-primary">{formatCurrency(quote.grandTotal, quote.currency)}</dd>
                </div>
              </dl>
            </div>

            {quote.terms || quote.notes ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {quote.terms ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Terms & conditions</h3>
                    <p className="whitespace-pre-wrap rounded-[12px] border border-border bg-surface p-3 text-[12.5px] leading-relaxed text-fg-2">{quote.terms}</p>
                  </div>
                ) : null}
                {quote.notes ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Internal notes</h3>
                    <p className="whitespace-pre-wrap rounded-[12px] border border-border bg-surface-2/60 p-3 text-[12.5px] leading-relaxed text-fg-2">{quote.notes}</p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Status actions */}
            {can('quotes.update') ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <span className="text-[12.5px] font-bold text-fg-2">Status:</span>
                {quote.status === 'DRAFT' ? (
                  <Button size="sm" variant="secondary" leftIcon={<Clock className="h-4 w-4" />} loading={busy === 'status-SENT'} disabled={busy !== null} onClick={() => void setStatus('SENT')}>
                    Mark as sent
                  </Button>
                ) : null}
                {['DRAFT', 'SENT', 'REJECTED', 'EXPIRED'].includes(quote.status) ? (
                  <Button size="sm" className="!bg-success hover:!bg-success/90" leftIcon={<CheckCircle2 className="h-4 w-4" />} loading={busy === 'status-ACCEPTED'} disabled={busy !== null} onClick={() => void setStatus('ACCEPTED')}>
                    Mark accepted
                  </Button>
                ) : null}
                {['DRAFT', 'SENT'].includes(quote.status) ? (
                  <Button size="sm" variant="secondary" className="!text-danger hover:!bg-danger-soft" leftIcon={<XCircle className="h-4 w-4" />} loading={busy === 'status-REJECTED'} disabled={busy !== null} onClick={() => void setStatus('REJECTED')}>
                    Mark rejected
                  </Button>
                ) : null}
                {statusTransitions.length > 0 ? (
                  <DropdownMenu
                    align="right"
                    trigger={
                      <Button size="sm" variant="ghost" disabled={busy !== null}>
                        Other statuses
                      </Button>
                    }
                    items={statusTransitions.map((s) => ({
                      label: `Mark as ${QUOTE_STATUS_LABELS[s] ?? s}`,
                      onClick: () => void setStatus(s),
                    }))}
                  />
                ) : null}
                <Link href={`/communications?tab=send&companyId=${quote.companyId ?? ''}&contactId=${quote.contactId ?? ''}&dealId=${quote.dealId ?? ''}`} className="ml-auto text-[12.5px] font-semibold text-primary hover:underline">
                  Email this quote to the customer →
                </Link>
              </div>
            ) : null}

            {quote.createdAt ? <p className="text-[12px] text-muted">Created {formatDateTime(quote.createdAt)}</p> : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={busy === 'delete'}
        title="Delete this quote?"
        message={
          <>
            Quote <span className="font-semibold text-fg">{quote?.quoteNumber}</span> — {quote?.title} — will be moved to the deleted list. You can restore it later.
          </>
        }
        confirmLabel="Delete quote"
      />
    </>
  );
}
