'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Archive, Boxes, CircleDollarSign, MoreHorizontal, Package, Pencil, Percent, Plus, RotateCcw, Tags, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, SearchInput, Select, Skeleton, Textarea } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, type ColumnDef } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { ImportExportButtons } from '@/components/app/io-buttons';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatCurrency, formatPercent } from '@/lib/client/format';
import { useDebounced, useList } from '@/lib/client/hooks';
import { PRODUCT_STATUSES, PRODUCT_TYPES } from '@/lib/constants';

interface ProductRow {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  category: string | null;
  type: string;
  unitPrice: number;
  costPrice: number;
  currency: string;
  taxRate: number;
  status: string;
}

interface ProductMeta {
  categories?: string[];
  summary?: { activeCount: number; inactiveCount: number };
}

interface ProductStats {
  total: number;
  active: number;
  inactive: number;
  avgPrice: number;
  avgMargin: number;
}

const PRODUCT_FORM_ID = 'product-form';

function ProductFormModal({
  open,
  onClose,
  product,
  currency,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  product: ProductRow | null;
  currency: string;
  onSaved: () => void;
}) {
  const editing = Boolean(product?.id);
  const [values, setValues] = React.useState<Record<string, any>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (product) {
      setValues({
        name: product.name,
        sku: product.sku,
        category: product.category ?? '',
        type: product.type,
        status: product.status,
        unitPrice: String(product.unitPrice),
        costPrice: String(product.costPrice),
        taxRate: String(product.taxRate ?? 0),
        currency: product.currency,
        description: product.description ?? '',
      });
    } else {
      setValues({ name: '', sku: '', category: '', type: 'PRODUCT', status: 'ACTIVE', unitPrice: '', costPrice: '', taxRate: '0', currency, description: '' });
    }
  }, [open, product, currency]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const unit = Number(values.unitPrice) || 0;
  const cost = Number(values.costPrice) || 0;
  const margin = unit > 0 ? ((unit - cost) / unit) * 100 : 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload = {
      name: values.name,
      sku: values.sku,
      category: values.category || null,
      type: values.type,
      status: values.status,
      unitPrice: values.unitPrice === '' ? 0 : Number(values.unitPrice),
      costPrice: values.costPrice === '' ? 0 : Number(values.costPrice),
      taxRate: values.taxRate === '' ? 0 : Number(values.taxRate),
      currency: (values.currency || currency || 'USD').toUpperCase(),
      description: values.description || null,
    };
    try {
      if (editing) await api(`/products/${product!.id}`, { method: 'PATCH', body: payload });
      else await api('/products', { method: 'POST', body: payload });
      toast.success(editing ? 'Product updated.' : 'Product created.');
      onSaved();
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit product · ${product?.name}` : 'New product'}
      description="Products and services can be added to deals and quotes. Pricing, tax rate and cost are used to calculate quote totals and margins."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={PRODUCT_FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Create product'}
          </Button>
        </>
      }
    >
      <form id={PRODUCT_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <FormGrid>
          <Field label="Product name" htmlFor="product-name" required error={errors.name}>
            <Input id="product-name" value={values.name ?? ''} onChange={(e) => set('name', e.target.value)} maxLength={150} placeholder="e.g. Velocity CRM Enterprise License" />
          </Field>
          <Field label="SKU" htmlFor="product-sku" required error={errors.sku} hint="Stock keeping unit — stored in UPPERCASE.">
            <Input id="product-sku" value={values.sku ?? ''} onChange={(e) => set('sku', e.target.value)} maxLength={60} placeholder="e.g. VCRM-ENT-001" />
          </Field>
          <Field label="Category" htmlFor="product-category" error={errors.category}>
            <Input id="product-category" value={values.category ?? ''} onChange={(e) => set('category', e.target.value)} maxLength={80} placeholder="e.g. Software" />
          </Field>
          <Field label="Type" htmlFor="product-type" error={errors.type}>
            <Select id="product-type" value={values.type ?? 'PRODUCT'} onChange={(e) => set('type', e.target.value)}>
              {PRODUCT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === 'PRODUCT' ? 'Product' : 'Service'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="product-status" error={errors.status}>
            <Select id="product-status" value={values.status ?? 'ACTIVE'} onChange={(e) => set('status', e.target.value)}>
              {PRODUCT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s === 'ACTIVE' ? 'Active' : 'Inactive'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={`Unit price (${values.currency || currency})`} htmlFor="product-unitPrice" required error={errors.unitPrice}>
            <Input id="product-unitPrice" type="number" min={0} step="0.01" value={values.unitPrice ?? ''} onChange={(e) => set('unitPrice', e.target.value)} placeholder="0.00" />
          </Field>
          <Field label={`Cost price (${values.currency || currency})`} htmlFor="product-costPrice" error={errors.costPrice} hint={unit > 0 ? `Gross margin: ${formatPercent(margin, 1)}` : 'Used to compute gross margin.'}>
            <Input id="product-costPrice" type="number" min={0} step="0.01" value={values.costPrice ?? ''} onChange={(e) => set('costPrice', e.target.value)} placeholder="0.00" />
          </Field>
          <Field label="Tax rate (%)" htmlFor="product-taxRate" error={errors.taxRate} hint="Default tax applied when this item is added to a quote.">
            <Input id="product-taxRate" type="number" min={0} max={100} step="0.01" value={values.taxRate ?? ''} onChange={(e) => set('taxRate', e.target.value)} placeholder="0" />
          </Field>
          <Field label="Currency" htmlFor="product-currency" error={errors.currency} hint="3-letter ISO code.">
            <Input id="product-currency" value={values.currency ?? currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} maxLength={3} placeholder="USD" />
          </Field>
          <Field label="Description" htmlFor="product-description" error={errors.description} className="sm:col-span-2">
            <Textarea id="product-description" rows={3} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="What is included, billing period, etc." />
          </Field>
        </FormGrid>
      </form>
    </Modal>
  );
}

export default function ProductsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, can } = useAuth();
  const orgCurrency = me?.organization?.currency || 'USD';

  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [type, setType] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [deletedView, setDeletedView] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ProductRow | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<ProductRow | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormOpen(true);
      router.replace('/products');
    }
  }, [searchParams, router]);

  // Deep link from global search: /products?product=<id> opens that product for editing.
  React.useEffect(() => {
    const productId = searchParams.get('product');
    if (!productId) return;
    let cancelled = false;
    void (async () => {
      try {
        const p = await api<ProductRow>(`/products/${productId}`);
        if (cancelled) return;
        setEditing(p);
        setFormOpen(true);
      } catch (err) {
        if (!cancelled) toast.error(errorMessage(err));
      } finally {
        if (!cancelled) router.replace('/products');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, type, status, category, deletedView]);

  const query = React.useMemo(
    () => ({ q: q.trim() || undefined, type: type || undefined, status: status || undefined, category: category || undefined, deleted: deletedView ? 'only' : undefined }),
    [q, type, status, category, deletedView],
  );
  const { rows, meta, loading, error, refresh } = useList<ProductRow>('/products', { ...query, page, pageSize: 20 });
  const stats = useList<ProductStats>('/products/stats', {});
  const categories = (meta as ProductMeta | null)?.categories ?? [];

  const refreshAll = () => {
    refresh();
    stats.refresh();
  };

  const activeFilterCount = [type, status, category].filter(Boolean).length;
  const clearFilters = () => {
    setType('');
    setStatus('');
    setCategory('');
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (p: ProductRow) => {
    setEditing(p);
    setFormOpen(true);
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    try {
      await api(`/products/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Product deleted. You can restore it from the Deleted view.');
      setConfirmDelete(null);
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const restore = async (p: ProductRow) => {
    setBusy(true);
    try {
      await api(`/products/${p.id}/restore`, { method: 'POST' });
      toast.success('Product restored.');
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns = React.useMemo<ColumnDef<ProductRow, any>[]>(
    () => [
      {
        id: 'name',
        header: 'Product',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="min-w-0 max-w-[340px]">
              <p className="truncate font-semibold text-fg">{p.name}</p>
              <p className="truncate font-mono text-[12px] text-muted">{p.sku}</p>
              {p.description ? <p className="truncate text-[12px] text-muted">{p.description}</p> : null}
            </div>
          );
        },
      },
      {
        id: 'type',
        header: 'Type',
        cell: ({ row }) => <Badge tone={row.original.type === 'SERVICE' ? 'info' : 'primary'}>{row.original.type === 'SERVICE' ? 'Service' : 'Product'}</Badge>,
      },
      {
        id: 'category',
        header: 'Category',
        cell: ({ row }) => (row.original.category ? <span className="text-[13px] text-fg-2">{row.original.category}</span> : <span className="text-muted">—</span>),
      },
      {
        id: 'unitPrice',
        header: 'Unit price',
        cell: ({ row }) => <span className="whitespace-nowrap font-bold tabular-nums text-fg">{formatCurrency(row.original.unitPrice, row.original.currency || orgCurrency)}</span>,
      },
      {
        id: 'costPrice',
        header: 'Cost',
        cell: ({ row }) => <span className="whitespace-nowrap tabular-nums text-fg-2">{formatCurrency(row.original.costPrice, row.original.currency || orgCurrency)}</span>,
      },
      {
        id: 'margin',
        header: 'Margin',
        cell: ({ row }) => {
          const p = row.original;
          if (!(p.unitPrice > 0)) return <span className="text-muted">—</span>;
          const margin = ((p.unitPrice - p.costPrice) / p.unitPrice) * 100;
          return <span className={cn('font-semibold tabular-nums', margin < 0 ? 'text-danger' : margin >= 50 ? 'text-success' : 'text-fg-2')}>{formatPercent(margin, 1)}</span>;
        },
      },
      {
        id: 'taxRate',
        header: 'Tax',
        cell: ({ row }) => <span className="tabular-nums text-fg-2">{formatPercent(row.original.taxRate ?? 0, 1)}</span>,
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <Badge tone={row.original.status === 'ACTIVE' ? 'success' : 'muted'}>{row.original.status === 'ACTIVE' ? 'Active' : 'Inactive'}</Badge>,
      },
      {
        id: 'actions',
        header: '',
        size: 52,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.name}`}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={
                  deletedView
                    ? [{ label: 'Restore product', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void restore(p) }]
                    : [
                        ...(can('products.update') ? [{ label: 'Edit product', icon: <Pencil className="h-4 w-4" />, onClick: () => openEdit(p) }] : []),
                        ...(can('products.delete') ? [{ label: 'Delete product', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(p) }] : []),
                      ]
                }
              />
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can, deletedView, orgCurrency],
  );

  const s = stats.rows[0] as ProductStats | undefined;

  return (
    <div>
      <PageHeader
        icon={<Package className="h-5 w-5" />}
        title="Products & Services"
        description="Your catalog of sellable products and services. Add them to deals and quotes — prices, tax rates and costs flow straight into quote totals."
        actions={
          <>
            <ImportExportButtons module="products" query={query} onImported={refreshAll} />
            {can('products.create') ? (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New product
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
            <Boxes className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Catalog items</p>
            {stats.loading && !s ? <Skeleton className="mt-1 h-5 w-12" /> : <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">{s?.total ?? 0}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-success-soft text-success">
            <Archive className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Active / inactive</p>
            {stats.loading && !s ? <Skeleton className="mt-1 h-5 w-16" /> : (
              <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">
                {s?.active ?? 0} <span className="text-[13px] font-semibold text-muted">/ {s?.inactive ?? 0}</span>
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-info-soft text-info">
            <CircleDollarSign className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Average price (active)</p>
            {stats.loading && !s ? <Skeleton className="mt-1 h-5 w-20" /> : <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">{formatCurrency(s?.avgPrice ?? 0, orgCurrency, { decimals: 0 })}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-accent-soft text-accent">
            <Percent className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Average gross margin</p>
            {stats.loading && !s ? <Skeleton className="mt-1 h-5 w-16" /> : <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">{formatPercent(s?.avgMargin ?? 0, 1)}</p>}
          </div>
        </div>
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search products by name, SKU, category or description…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)} className="w-[130px]">
            <option value="">All types</option>
            {PRODUCT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t === 'PRODUCT' ? 'Product' : 'Service'}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-[130px]">
            <option value="">All statuses</option>
            {PRODUCT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st === 'ACTIVE' ? 'Active' : 'Inactive'}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)} className="w-[150px]">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          {activeFilterCount > 0 ? (
            <Button variant="ghost" size="sm" leftIcon={<X className="h-4 w-4" />} onClick={clearFilters}>
              Clear ({activeFilterCount})
            </Button>
          ) : null}
          <Button variant={deletedView ? 'subtle' : 'ghost'} size="sm" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setDeletedView((d) => !d)} aria-pressed={deletedView}>
            {deletedView ? 'Deleted products' : 'Deleted'}
          </Button>
        </div>
      </Card>

      {error && rows.length === 0 ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : (
        <>
          <DataTable<ProductRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{deletedView ? 'No deleted products' : activeFilterCount > 0 || search ? 'No products match your filters' : 'No products yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {deletedView ? 'Deleted products will appear here and can be restored.' : activeFilterCount > 0 || search ? 'Try a different search or clear some filters.' : 'Add products or services to build quotes faster and track margins.'}
                </p>
                {can('products.create') && !deletedView && activeFilterCount === 0 && !search ? (
                  <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    New product
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <ProductFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        product={editing}
        currency={orgCurrency}
        onSaved={refreshAll}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={busy}
        title="Delete this product?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.name}</span> will be removed from the active catalog. Existing quotes keep their line items. You can restore it from the Deleted view.
          </>
        }
        confirmLabel="Delete product"
      />
    </div>
  );
}

export { Tags as ProductTagsIcon };
