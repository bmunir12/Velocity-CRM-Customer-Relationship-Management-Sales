'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Avatar, Button, Card, ConfirmDialog, DropdownMenu, SearchInput, Select, Skeleton } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import { QuoteDetailModal, QuoteFormModal, type QuoteDetail } from '@/components/app/quote-forms';
import { StatusBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, downloadFile, errorMessage } from '@/lib/client/api';
import { cn, formatCurrency, formatDate } from '@/lib/client/format';
import { useDebounced, useList } from '@/lib/client/hooks';
import { QUOTE_STATUSES, QUOTE_STATUS_LABELS } from '@/lib/constants';

interface QuoteRow {
  id: string;
  quoteNumber: string;
  title: string;
  status: string;
  currency: string;
  issueDate: string;
  validUntil: string | null;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  dealId: string | null;
  contactId: string | null;
  companyId: string | null;
  createdAt: string;
  owner?: { id: string; firstName: string; lastName: string; avatarUrl?: string | null } | null;
  company?: { id: string; name: string } | null;
  contact?: { id: string; firstName: string; lastName: string; email: string | null } | null;
  deal?: { id: string; name: string } | null;
  _count?: { items: number };
}

const STATUS_DOT: Record<string, string> = {
  DRAFT: 'bg-slate-400',
  SENT: 'bg-info',
  ACCEPTED: 'bg-success',
  REJECTED: 'bg-danger',
  EXPIRED: 'bg-warning',
};

export default function QuotesClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, can } = useAuth();
  const { members } = useDirectory();
  const orgCurrency = me?.organization?.currency || 'USD';

  const [status, setStatus] = React.useState('');
  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [ownerId, setOwnerId] = React.useState('');
  const [deletedView, setDeletedView] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<QuoteDetail | null>(null);
  const [formDefaults, setFormDefaults] = React.useState<{ dealId?: string; companyId?: string; contactId?: string; title?: string } | undefined>(undefined);
  const [confirmDelete, setConfirmDelete] = React.useState<QuoteRow | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormDefaults({
        dealId: searchParams.get('dealId') || undefined,
        companyId: searchParams.get('companyId') || undefined,
        contactId: searchParams.get('contactId') || undefined,
        title: searchParams.get('title') || undefined,
      });
      setFormOpen(true);
      router.replace('/quotes');
    } else if (searchParams.get('open')) {
      setDetailId(searchParams.get('open'));
      router.replace('/quotes');
    }
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, status, ownerId, deletedView]);

  const query = React.useMemo(
    () => ({
      q: q.trim() || undefined,
      status: status || undefined,
      ownerId: ownerId || undefined,
      deleted: deletedView ? 'only' : undefined,
    }),
    [q, status, ownerId, deletedView],
  );
  const { rows, meta, loading, error, refresh } = useList<QuoteRow>('/quotes', { ...query, page, pageSize: 20 });

  const statusCounts = (meta.statusCounts as Record<string, number> | undefined) ?? {};
  const statusValues = (meta.statusValues as Record<string, number> | undefined) ?? {};
  const totalCount = Object.values(statusCounts).reduce((a, b) => a + b, 0);
  const totalValue = Object.values(statusValues).reduce((a, b) => a + b, 0);
  const acceptedValue = statusValues.ACCEPTED ?? 0;
  const sentValue = statusValues.SENT ?? 0;

  const openCreate = () => {
    setEditing(null);
    setFormDefaults(undefined);
    setFormOpen(true);
  };

  const duplicate = async (row: QuoteRow) => {
    setBusy(row.id);
    try {
      const copy = await api<QuoteDetail>(`/quotes/${row.id}/duplicate`, { method: 'POST' });
      toast.success(`Quote duplicated as ${copy.quoteNumber}.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const changeStatus = async (row: QuoteRow, next: string) => {
    setBusy(row.id);
    try {
      await api(`/quotes/${row.id}/status`, { method: 'PATCH', body: { status: next } });
      toast.success(`Quote ${row.quoteNumber} marked as ${QUOTE_STATUS_LABELS[next] ?? next}.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async (row: QuoteRow) => {
    setBusy(row.id);
    try {
      await downloadFile(`/quotes/${row.id}/pdf`, undefined, `${row.quoteNumber}.pdf`);
      toast.success('PDF downloaded.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(confirmDelete.id);
    try {
      await api(`/quotes/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Quote deleted. You can restore it from the Deleted view.');
      setConfirmDelete(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const restore = async (row: QuoteRow) => {
    setBusy(row.id);
    try {
      await api(`/quotes/${row.id}/restore`, { method: 'POST' });
      toast.success('Quote restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const columns = React.useMemo<ColumnDef<QuoteRow, any>[]>(
    () => [
      {
        id: 'quote',
        header: 'Quote',
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="min-w-0 max-w-[340px]">
              <p className="flex items-center gap-2">
                <span className="shrink-0 font-mono text-[12px] font-bold text-primary">{r.quoteNumber}</span>
                <span className="truncate font-semibold text-fg">{r.title}</span>
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
                {r._count?.items != null ? <span>{r._count.items} item{r._count.items === 1 ? '' : 's'}</span> : null}
                {r.deal ? (
                  <Link href={`/deals/${r.deal.id}`} onClick={(e) => e.stopPropagation()} className="truncate font-medium text-primary hover:underline">
                    {r.deal.name}
                  </Link>
                ) : null}
              </p>
            </div>
          );
        },
      },
      {
        id: 'customer',
        header: 'Customer',
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="min-w-0 max-w-[200px]">
              {r.company ? (
                <p className="truncate text-[13px] font-semibold text-fg-2">{r.company.name}</p>
              ) : (
                <p className="text-[13px] text-muted">No company</p>
              )}
              {r.contact ? <p className="truncate text-[12px] text-muted">{`${r.contact.firstName} ${r.contact.lastName}`.trim()}</p> : null}
            </div>
          );
        },
      },
      { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} color={undefined} /> },
      {
        id: 'issueDate',
        header: 'Issued',
        cell: ({ row }) => <span className="whitespace-nowrap text-[13px] text-fg-2">{formatDate(row.original.issueDate)}</span>,
      },
      {
        id: 'validUntil',
        header: 'Valid until',
        cell: ({ row }) => {
          const r = row.original;
          if (!r.validUntil) return <span className="text-muted">—</span>;
          const expired = new Date(r.validUntil).getTime() < Date.now() && ['DRAFT', 'SENT'].includes(r.status);
          return (
            <div className="whitespace-nowrap">
              <p className={cn('text-[13px]', expired ? 'font-semibold text-danger' : 'text-fg-2')}>{formatDate(r.validUntil)}</p>
              {expired ? <p className="text-[12px] font-semibold text-danger">Past validity</p> : null}
            </div>
          );
        },
      },
      {
        id: 'owner',
        header: 'Owner',
        cell: ({ row }) => {
          const u = row.original.owner;
          if (!u) return <span className="text-muted">—</span>;
          return (
            <span className="inline-flex items-center gap-2">
              <Avatar name={`${u.firstName} ${u.lastName}`} src={u.avatarUrl} size="xs" />
              <span className="truncate text-[13px]">{`${u.firstName} ${u.lastName}`.trim()}</span>
            </span>
          );
        },
      },
      {
        id: 'grandTotal',
        header: 'Total',
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-[13.5px] font-extrabold tabular-nums text-fg">{formatCurrency(row.original.grandTotal, row.original.currency || orgCurrency)}</span>
        ),
      },
      {
        id: 'actions',
        header: '',
        size: 52,
        cell: ({ row }) => {
          const r = row.original;
          const item = (label: string, icon: React.ReactNode, onClick: () => void, extra: Record<string, any> = {}) => ({ label, icon, onClick, ...extra });
          const items = deletedView
            ? [item('Restore quote', <RotateCcw className="h-4 w-4" />, () => void restore(r))]
            : [
                item('View quote', <Eye className="h-4 w-4" />, () => setDetailId(r.id)),
                ...(can('quotes.update') && r.status !== 'ACCEPTED' ? [item('Edit quote', <Pencil className="h-4 w-4" />, () => setDetailId(r.id))] : []),
                item('Download PDF', <Download className="h-4 w-4" />, () => void downloadPdf(r)),
                ...(can('quotes.create') ? [item('Duplicate', <Copy className="h-4 w-4" />, () => void duplicate(r))] : []),
                ...(can('quotes.update') && r.status === 'DRAFT' ? [item('Mark as sent', <Send className="h-4 w-4" />, () => void changeStatus(r, 'SENT'))] : []),
                ...(can('quotes.delete') ? [item('Delete quote', <Trash2 className="h-4 w-4" />, () => setConfirmDelete(r), { danger: true, separatorBefore: true })] : []),
              ];
          return (
            <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for quote ${r.quoteNumber}`} disabled={busy === r.id}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={items}
              />
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can, deletedView, orgCurrency, busy, members],
  );

  return (
    <div>
      <PageHeader
        icon={<FileText className="h-5 w-5" />}
        title="Quotes"
        description="Create itemised quotations from your product catalog, track their status from draft to accepted, and download branded PDFs generated live from each quote."
        actions={
          can('quotes.create') ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              New quote
            </Button>
          ) : null
        }
      />

      {/* Summary cards */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
            <FileText className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Quotes</p>
            {loading && !meta.total ? <Skeleton className="mt-1 h-5 w-12" /> : <p className="text-[19px] font-extrabold leading-tight tabular-nums text-fg">{totalCount}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-info-soft text-info">
            <Wallet className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Total quoted value</p>
            {loading && !meta.total ? <Skeleton className="mt-1 h-5 w-24" /> : <p className="truncate text-[19px] font-extrabold leading-tight tabular-nums text-fg">{formatCurrency(totalValue, orgCurrency, { decimals: 0 })}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-success-soft text-success">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Accepted value</p>
            {loading && !meta.total ? <Skeleton className="mt-1 h-5 w-24" /> : (
              <p className="truncate text-[19px] font-extrabold leading-tight tabular-nums text-fg">
                {formatCurrency(acceptedValue, orgCurrency, { decimals: 0 })}
                <span className="ml-1.5 text-[12px] font-semibold text-muted">{statusCounts.ACCEPTED ?? 0} won</span>
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-warning-soft text-warning">
            <Clock className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Awaiting response</p>
            {loading && !meta.total ? <Skeleton className="mt-1 h-5 w-24" /> : (
              <p className="truncate text-[19px] font-extrabold leading-tight tabular-nums text-fg">
                {formatCurrency(sentValue, orgCurrency, { decimals: 0 })}
                <span className="ml-1.5 text-[12px] font-semibold text-muted">{statusCounts.SENT ?? 0} sent</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Status tabs */}
      <div className="vc-scroll mb-4 flex items-center gap-1.5 overflow-x-auto border-b border-border" role="tablist" aria-label="Filter quotes by status">
        {[{ value: '', label: 'All', count: totalCount }, ...QUOTE_STATUSES.map((s) => ({ value: s, label: QUOTE_STATUS_LABELS[s], count: statusCounts[s] ?? 0 }))].map((t) => {
          const active = status === t.value;
          return (
            <button
              key={t.value || 'all'}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatus(t.value)}
              className={cn(
                'relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 text-sm font-semibold transition-colors',
                active ? 'border-primary text-fg' : 'border-transparent text-muted hover:text-fg',
              )}
            >
              {t.value ? <span className={cn('h-2 w-2 rounded-full', STATUS_DOT[t.value] ?? 'bg-muted')} aria-hidden="true" /> : null}
              {t.label}
              <span className={cn('rounded-full px-1.5 py-0.5 text-[12px] font-bold leading-none', active ? 'bg-primary-soft text-primary' : 'bg-surface-3 text-muted')}>{t.count}</span>
            </button>
          );
        })}
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by quote number, title, company or contact…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="w-[170px]">
            <option value="">All owners</option>
            <option value="me">My quotes</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
          <Button variant={deletedView ? 'subtle' : 'ghost'} size="sm" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setDeletedView((d) => !d)} aria-pressed={deletedView}>
            {deletedView ? 'Deleted quotes' : 'Deleted'}
          </Button>
        </div>
      </Card>

      {error && rows.length === 0 ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : (
        <>
          <DataTable<QuoteRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            onRowClick={(r) => setDetailId(r.id)}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{deletedView ? 'No deleted quotes' : status || search || ownerId ? 'No quotes match your filters' : 'No quotes yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {deletedView ? 'Deleted quotes will appear here and can be restored.' : status || search || ownerId ? 'Try a different status, search or owner.' : 'Create your first quote from the product catalog and send a polished PDF to your customer.'}
                </p>
                {can('quotes.create') && !deletedView && !status && !search && !ownerId ? (
                  <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    New quote
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <QuoteFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        quote={editing}
        defaults={formDefaults}
        onSaved={(saved) => {
          refresh();
          setDetailId(saved.id);
        }}
      />

      <QuoteDetailModal
        quoteId={detailId}
        onClose={() => setDetailId(null)}
        onChanged={refresh}
        onEdit={(quote) => {
          setDetailId(null);
          setEditing(quote);
          setFormDefaults(undefined);
          setFormOpen(true);
        }}
        onDuplicated={(newId) => {
          setDetailId(newId);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={Boolean(confirmDelete && busy === confirmDelete.id)}
        title="Delete this quote?"
        message={
          <>
            Quote <span className="font-semibold text-fg">{confirmDelete?.quoteNumber}</span> — {confirmDelete?.title} — will be moved to the deleted list. You can restore it later.
          </>
        }
        confirmLabel="Delete quote"
      />
    </div>
  );
}
