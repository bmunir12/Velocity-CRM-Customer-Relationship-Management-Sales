'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { CircleDollarSign, KanbanSquare, MoreHorizontal, Pencil, Plus, RotateCcw, Target, Trash2, UserRoundCheck, X } from 'lucide-react';
import { Avatar, Button, Card, ConfirmDialog, DropdownMenu, Field, Modal, SearchInput, Select, Tabs } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import { ImportExportButtons } from '@/components/app/io-buttons';
import { DealFormModal, type DealFormRecord } from '@/components/app/crm-forms';
import { PriorityBadge, StatusBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { formatCurrency, formatDate } from '@/lib/client/format';
import { useApi, useDebounced, useList } from '@/lib/client/hooks';
import { PRIORITIES, PRIORITY_LABELS } from '@/lib/constants';

interface DealRow {
  id: string;
  dealNumber: string;
  name: string;
  value: number;
  currency: string;
  probability: number;
  expectedCloseDate: string | null;
  source: string | null;
  type: string | null;
  priority: string;
  ownerId: string | null;
  pipelineId: string;
  stageId: string;
  owner?: { id: string; firstName: string; lastName: string; email: string; avatarUrl: string | null } | null;
  company?: { id: string; name: string } | null;
  contact?: { id: string; firstName: string; lastName: string; email: string | null } | null;
  pipeline?: { id: string; name: string } | null;
  stage?: { id: string; name: string; color: string; probability: number; isWon: boolean; isLost: boolean } | null;
  products?: Array<{ productId: string; quantity: number; unitPrice: number; discountPercent: number; taxRate: number }>;
  tags?: Array<{ id: string; name: string; color: string }>;
  customFields?: Record<string, any>;
  createdAt: string;
  deletedAt?: string | null;
}

interface PipelineLite {
  id: string;
  name: string;
  isDefault: boolean;
}

const SORTS: Array<{ value: string; label: string }> = [
  { value: 'createdAt:desc', label: 'Newest first' },
  { value: 'value:desc', label: 'Highest value' },
  { value: 'value:asc', label: 'Lowest value' },
  { value: 'expectedCloseDate:asc', label: 'Closing soonest' },
  { value: 'probability:desc', label: 'Most likely' },
  { value: 'name:asc', label: 'Name A–Z' },
];

export default function DealsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, can } = useAuth();
  const currency = me?.organization?.currency || 'USD';
  const { members } = useDirectory();

  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [status, setStatus] = React.useState<string>('open');
  const [pipelineId, setPipelineId] = React.useState('');
  const [ownerId, setOwnerId] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [sort, setSort] = React.useState('createdAt:desc');
  const [deletedOnly, setDeletedOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<DealFormRecord | null>(null);
  const [formDefaults, setFormDefaults] = React.useState<Record<string, any> | undefined>(undefined);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkModal, setBulkModal] = React.useState<'assign' | null>(null);
  const [bulkValue, setBulkValue] = React.useState('');
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<DealRow | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = React.useState(false);
  const [actionBusy, setActionBusy] = React.useState<string | null>(null);

  const pipelinesRes = useApi<PipelineLite[]>('/pipelines');
  const pipelines = React.useMemo(() => pipelinesRes.data ?? [], [pipelinesRes.data]);

  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormDefaults({
        companyId: searchParams.get('companyId') || undefined,
        contactId: searchParams.get('contactId') || undefined,
        pipelineId: searchParams.get('pipelineId') || undefined,
        stageId: searchParams.get('stageId') || undefined,
      });
      setFormOpen(true);
      router.replace('/deals');
    }
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, status, pipelineId, ownerId, priority, sort, deletedOnly]);

  const [sortBy, sortDir] = sort.split(':');
  const filters = {
    q: q.trim() || undefined,
    pipelineId: pipelineId || undefined,
    priority: priority || undefined,
    sortBy,
    sortDir,
  };

  const { rows, meta, loading, error, refresh } = useList<DealRow>('/deals', {
    ...filters,
    status: status !== 'all' ? status : undefined,
    ownerId: ownerId || undefined,
    deleted: deletedOnly ? ('only' as const) : undefined,
    page,
    pageSize: 20,
  });

  const summary = (meta.summary as { count?: number; totalValue?: number } | undefined) ?? {};
  const activeFilterCount = [pipelineId, ownerId, priority, deletedOnly ? 'deleted' : ''].filter(Boolean).length;

  const toggleRow = (id: string, checked: boolean) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleAll = (checked: boolean) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of rows) {
        if (checked) next.add(r.id);
        else next.delete(r.id);
      }
      return next;
    });

  const runBulk = async (action: string, extra: Record<string, any> = {}) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await api<{ affected: number; skipped: number; errors?: string[] }>('/deals/bulk', { method: 'POST', body: { ids, action, ...extra } });
      toast.success(`${res.affected} deal${res.affected === 1 ? '' : 's'} updated${res.skipped ? ` · ${res.skipped} skipped` : ''}.`);
      setBulkModal(null);
      setBulkValue('');
      setSelectedIds(new Set());
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  const removeDeal = async () => {
    if (!confirmDelete) return;
    setActionBusy(confirmDelete.id);
    try {
      await api(`/deals/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Deal moved to deleted.');
      setConfirmDelete(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(confirmDelete.id);
        return next;
      });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const restoreDeal = async (row: DealRow) => {
    setActionBusy(row.id);
    try {
      await api(`/deals/${row.id}/restore`, { method: 'POST' });
      toast.success('Deal restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const duplicateDeal = async (row: DealRow) => {
    setActionBusy(row.id);
    try {
      const created = await api<{ id?: string }>(`/deals/${row.id}/duplicate`, { method: 'POST' });
      toast.success('Deal duplicated.');
      refresh();
      if (created?.id) router.push(`/deals/${created.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const openEdit = (row: DealRow) => {
    setEditing(row as unknown as DealFormRecord);
    setFormDefaults(undefined);
    setFormOpen(true);
  };

  const openCreate = () => {
    setEditing(null);
    setFormDefaults(undefined);
    setFormOpen(true);
  };

  const columns = React.useMemo<ColumnDef<DealRow, any>[]>(
    () => [
      {
        id: 'name',
        header: 'Deal',
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
                <Target className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <Link href={`/deals/${d.id}`} className="block truncate font-semibold text-fg hover:text-primary hover:underline">
                  {d.name}
                </Link>
                <p className="truncate text-[12px] text-muted">
                  {d.dealNumber}
                  {d.company?.name ? ` · ${d.company.name}` : ''}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        id: 'stage',
        header: 'Stage',
        cell: ({ row }) => <StatusBadge status={row.original.stage?.name} color={row.original.stage?.color} />,
      },
      {
        id: 'value',
        header: 'Value',
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-[13.5px] font-bold tabular-nums text-fg">{formatCurrency(row.original.value, row.original.currency, { decimals: 0 })}</span>
        ),
      },
      {
        id: 'probability',
        header: 'Prob.',
        cell: ({ row }) => <span className="text-[13px] tabular-nums text-fg-2">{row.original.probability}%</span>,
      },
      {
        id: 'close',
        header: 'Expected close',
        cell: ({ row }) => <span className="whitespace-nowrap text-[13px] text-fg-2">{row.original.expectedCloseDate ? formatDate(row.original.expectedCloseDate) : '—'}</span>,
      },
      {
        id: 'priority',
        header: 'Priority',
        cell: ({ row }) => <PriorityBadge priority={row.original.priority} />,
      },
      {
        id: 'owner',
        header: 'Owner',
        cell: ({ row }) => {
          const o = row.original.owner;
          if (!o) return <span className="text-muted">Unassigned</span>;
          return (
            <span className="inline-flex items-center gap-2">
              <Avatar name={`${o.firstName} ${o.lastName}`} src={o.avatarUrl} size="xs" />
              <span className="truncate text-[13px]">{`${o.firstName} ${o.lastName}`.trim()}</span>
            </span>
          );
        },
      },
      {
        id: 'actions',
        header: '',
        size: 52,
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${d.name}`}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={
                  deletedOnly
                    ? can('deals.delete')
                      ? [{ label: 'Restore deal', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void restoreDeal(d) }]
                      : []
                    : [
                        ...(can('deals.update') ? [{ label: 'Edit deal', icon: <Pencil className="h-4 w-4" />, onClick: () => openEdit(d) }] : []),
                        ...(can('deals.create') ? [{ label: 'Duplicate deal', icon: <Plus className="h-4 w-4" />, onClick: () => void duplicateDeal(d) }] : []),
                        ...(can('deals.delete') ? [{ label: 'Delete deal', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(d) }] : []),
                      ]
                }
              />
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deletedOnly, can],
  );

  const statusTabs = [
    { value: 'open', label: 'Open deals' },
    { value: 'won', label: 'Won' },
    { value: 'lost', label: 'Lost' },
    { value: 'all', label: 'All deals' },
  ];

  return (
    <div>
      <PageHeader
        icon={<CircleDollarSign className="h-5 w-5" />}
        title="Deals"
        description="Every opportunity you're working — values, probabilities, close dates and the people behind them."
        actions={
          <>
            <Link
              href="/pipelines"
              className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-surface px-3.5 text-[13px] font-semibold text-fg-2 transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-fg"
            >
              <KanbanSquare className="h-4 w-4" /> Pipeline board
            </Link>
            <ImportExportButtons module="deals" query={{ ...filters }} onImported={refresh} />
            {can('deals.create') ? (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New deal
              </Button>
            ) : null}
          </>
        }
      />

      {deletedOnly ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning">
          <span>You are viewing deleted deals. Restore a deal to return it to your pipeline and forecasts.</span>
          <Button variant="secondary" size="sm" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setDeletedOnly(false)}>
            Back to active deals
          </Button>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          ariaLabel="Deal status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setSelectedIds(new Set());
          }}
          items={statusTabs}
        />
        {!deletedOnly && meta.total !== undefined ? (
          <p className="text-[12.5px] text-muted">
            <span className="font-semibold text-fg-2">{summary.count ?? meta.total ?? 0}</span> deal{(summary.count ?? meta.total ?? 0) === 1 ? '' : 's'} ·{' '}
            <span className="font-semibold text-fg-2">{formatCurrency(summary.totalValue ?? 0, currency, { decimals: 0 })}</span> total value
          </p>
        ) : null}
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search deal, company, contact or deal number…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by pipeline" value={pipelineId} onChange={(e) => setPipelineId(e.target.value)} className="w-[170px]">
            <option value="">All pipelines</option>
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="w-[160px]">
            <option value="">All owners</option>
            <option value="me">My deals</option>
            <option value="unassigned">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="w-[140px]">
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </Select>
          <Select aria-label="Sort deals" value={sort} onChange={(e) => setSort(e.target.value)} className="w-[160px]">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
          <Button
            variant={deletedOnly ? 'subtle' : 'ghost'}
            size="sm"
            leftIcon={<Trash2 className="h-4 w-4" />}
            onClick={() => {
              setDeletedOnly((d) => !d);
              setSelectedIds(new Set());
            }}
            aria-pressed={deletedOnly}
          >
            Deleted
          </Button>
          {activeFilterCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<X className="h-4 w-4" />}
              onClick={() => {
                setPipelineId('');
                setOwnerId('');
                setPriority('');
                setDeletedOnly(false);
              }}
            >
              Clear filters ({activeFilterCount})
            </Button>
          ) : null}
        </div>
      </Card>

      {selectedIds.size > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-[12px] border border-primary/30 bg-primary-soft px-3.5 py-2.5">
          <span className="mr-1 text-[13px] font-semibold text-primary">{selectedIds.size} selected</span>
          {deletedOnly ? (
            <Button variant="secondary" size="sm" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} loading={bulkBusy} onClick={() => void runBulk('restore')}>
              Restore selected
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<UserRoundCheck className="h-3.5 w-3.5" />}
                onClick={() => {
                  setBulkValue('');
                  setBulkModal('assign');
                }}
              >
                Assign owner
              </Button>
              {can('deals.delete') ? (
                <Button variant="danger" size="sm" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setConfirmBulkDelete(true)}>
                  Delete
                </Button>
              ) : null}
            </>
          )}
          <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
            Clear selection
          </Button>
        </div>
      ) : null}

      {error && rows.length === 0 ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : (
        <>
          <DataTable<DealRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            onRowClick={(r) => router.push(`/deals/${r.id}`)}
            selectedIds={selectedIds}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{activeFilterCount > 0 || search || status !== 'open' ? 'No deals match your filters' : deletedOnly ? 'No deleted deals' : 'No open deals'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {activeFilterCount > 0 || search || status !== 'open' ? 'Try adjusting the search, status tab or clearing filters.' : 'Create your first deal or convert a qualified lead.'}
                </p>
                {can('deals.create') && !deletedOnly && !search && activeFilterCount === 0 ? (
                  <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    New deal
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <DealFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        deal={editing}
        defaults={formDefaults}
        onSaved={(saved) => {
          refresh();
          if (!editing && saved?.id) router.push(`/deals/${saved.id}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeDeal}
        loading={actionBusy === confirmDelete?.id}
        title="Delete this deal?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete ? `${confirmDelete.name} (${confirmDelete.dealNumber})` : 'This deal'}</span> will be moved to deleted and removed from pipeline totals and forecasts. You can restore it later from the Deleted view.
          </>
        }
        confirmLabel="Delete deal"
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        onConfirm={async () => {
          await runBulk('delete');
          setConfirmBulkDelete(false);
        }}
        loading={bulkBusy}
        title={`Delete ${selectedIds.size} deal${selectedIds.size === 1 ? '' : 's'}?`}
        message="The selected deals will be moved to deleted. You can restore them later from the Deleted view."
        confirmLabel="Delete deals"
      />

      <Modal
        open={bulkModal === 'assign'}
        onClose={() => setBulkModal(null)}
        title="Assign owner"
        description={`Reassign ${selectedIds.size} selected deal${selectedIds.size === 1 ? '' : 's'}.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBulkModal(null)} disabled={bulkBusy}>
              Cancel
            </Button>
            <Button loading={bulkBusy} disabled={!bulkValue} onClick={() => void runBulk('assign', { ownerId: bulkValue || null })}>
              Assign
            </Button>
          </>
        }
      >
        <Field label="Owner" htmlFor="deal-bulk-owner">
          <Select id="deal-bulk-owner" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)}>
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
        </Field>
      </Modal>
    </div>
  );
}
