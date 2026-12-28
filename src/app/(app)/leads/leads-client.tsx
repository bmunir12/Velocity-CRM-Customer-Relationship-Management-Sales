'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Copy, Eye, MoreHorizontal, Pencil, Plus, RefreshCw, RotateCcw, Tag, Trash2, UserPlus, UserRoundCheck, X } from 'lucide-react';
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  DropdownMenu,
  Field,
  Input,
  Modal,
  SearchInput,
  Select,
  Tabs,
} from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import { ImportExportButtons } from '@/components/app/io-buttons';
import { LeadFormModal, lookupOptions, type LeadFormRecord } from '@/components/app/crm-forms';
import { ScoreBadge, StatusBadge } from '@/components/app/crm-bits';
import { DuplicatesDialog } from '@/components/app/lead-duplicates';
import { useAuth } from '@/components/app/auth-provider';
import { useLookups } from '@/components/app/form';
import { api, errorMessage } from '@/lib/client/api';
import { formatCurrency, formatDate } from '@/lib/client/format';
import { useDebounced, useList } from '@/lib/client/hooks';
import { LEAD_RATINGS, LEAD_RATING_LABELS, LEAD_SOURCES, LEAD_STATUSES } from '@/lib/constants';

interface LeadRow {
  id: string;
  leadNumber: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  companyName: string | null;
  jobTitle: string | null;
  status: string;
  rating: string;
  score: number;
  source: string | null;
  industry: string | null;
  estimatedBudget: number | null;
  ownerId: string | null;
  owner?: { id: string; firstName: string; lastName: string; email: string; avatarUrl: string | null } | null;
  team?: { id: string; name: string } | null;
  tags?: Array<{ id: string; name: string; color: string }>;
  customFields?: Record<string, any>;
  createdAt: string;
  deletedAt?: string | null;
}

type BulkModal = 'assign' | 'status' | 'tag' | null;

export default function LeadsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, can } = useAuth();
  const { members } = useDirectory();
  const lookups = useLookups();
  const currency = me?.organization?.currency || 'USD';

  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [status, setStatus] = React.useState<string>('all');
  const [rating, setRating] = React.useState('');
  const [source, setSource] = React.useState('');
  const [ownerId, setOwnerId] = React.useState('');
  const [scoreMin, setScoreMin] = React.useState('');
  const [deletedOnly, setDeletedOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LeadFormRecord | null>(null);
  const [duplicatesOpen, setDuplicatesOpen] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkModal, setBulkModal] = React.useState<BulkModal>(null);
  const [bulkValue, setBulkValue] = React.useState('');
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<LeadRow | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = React.useState(false);
  const [actionBusy, setActionBusy] = React.useState<string | null>(null);

  // Open the create modal from quick-create links (?new=1)
  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormOpen(true);
      router.replace('/leads');
    }
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, status, rating, source, ownerId, scoreMin, deletedOnly]);

  const filters = {
    q: q.trim() || undefined,
    rating: rating || undefined,
    source: source || undefined,
    ownerId: ownerId || undefined,
    scoreMin: scoreMin || undefined,
    deleted: deletedOnly ? ('only' as const) : undefined,
  };

  const { rows, meta, loading, error, refresh } = useList<LeadRow>('/leads', {
    ...filters,
    status: status !== 'all' ? status : undefined,
    page,
    pageSize: 20,
  });

  const countsRes = useList<LeadRow>('/leads', { ...filters, page: 1, pageSize: 1 });
  const rawStatusCounts = countsRes.meta.statusCounts as Record<string, number> | undefined;
  const statusCounts = React.useMemo(() => rawStatusCounts ?? {}, [rawStatusCounts]);

  const statusOptions = React.useMemo(() => {
    const list: string[] = lookups?.LEAD_STATUS?.length ? lookups.LEAD_STATUS.map((l) => l.name) : [...LEAD_STATUSES];
    for (const k of Object.keys(statusCounts)) if (!list.includes(k)) list.push(k);
    return list;
  }, [lookups, statusCounts]);

  const sourceOptions = React.useMemo(
    () => lookupOptions(lookups, 'LEAD_SOURCE', LEAD_SOURCES).map((o) => o.value),
    [lookups],
  );

  const activeFilterCount = [rating, source, ownerId, scoreMin, deletedOnly ? 'deleted' : ''].filter(Boolean).length;
  const totalAll = deletedOnly ? undefined : Object.values(statusCounts).reduce((s, n) => s + n, 0);

  const clearFilters = () => {
    setRating('');
    setSource('');
    setOwnerId('');
    setScoreMin('');
    setDeletedOnly(false);
  };

  const afterChange = () => {
    setSelectedIds(new Set());
    refresh();
    countsRes.refresh();
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (row: LeadRow) => {
    setEditing(row as unknown as LeadFormRecord);
    setFormOpen(true);
  };

  const toggleRow = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleAll = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of rows) {
        if (checked) next.add(r.id);
        else next.delete(r.id);
      }
      return next;
    });
  };

  const runBulk = async (action: string, extra: Record<string, any> = {}) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await api<{ affected: number; skipped: number }>('/leads/bulk', { method: 'POST', body: { ids, action, ...extra } });
      toast.success(`${res.affected} lead${res.affected === 1 ? '' : 's'} updated${res.skipped ? ` · ${res.skipped} skipped due to record permissions or missing values` : ''}.`);
      setBulkModal(null);
      setBulkValue('');
      setSelectedIds(new Set());
      refresh();
      countsRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBulkBusy(false);
    }
  };

  const removeLead = async () => {
    if (!confirmDelete) return;
    setActionBusy(confirmDelete.id);
    try {
      await api(`/leads/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Lead moved to deleted.');
      setConfirmDelete(null);
      if (selectedIds.has(confirmDelete.id)) toggleRow(confirmDelete.id, false);
      refresh();
      countsRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const restoreLead = async (row: LeadRow) => {
    setActionBusy(row.id);
    try {
      await api(`/leads/${row.id}/restore`, { method: 'POST' });
      toast.success('Lead restored.');
      refresh();
      countsRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const columns = React.useMemo<ColumnDef<LeadRow, any>[]>(
    () => [
        {
          id: 'name',
          header: 'Lead',
          cell: ({ row }) => {
            const l = row.original;
            return (
              <div className="flex items-center gap-2.5">
                <Avatar name={`${l.firstName} ${l.lastName}`} size="sm" />
                <div className="min-w-0">
                  <Link href={`/leads/${l.id}`} className="block truncate font-semibold text-fg hover:text-primary hover:underline">
                    {l.firstName} {l.lastName}
                  </Link>
                  <p className="truncate text-[12px] text-muted">
                    {l.leadNumber}
                    {l.companyName ? ` · ${l.companyName}` : ''}
                  </p>
                </div>
              </div>
            );
          },
        },
        {
          id: 'status',
          header: 'Status',
          cell: ({ row }) => <StatusBadge status={row.original.status} />,
        },
        {
          id: 'score',
          header: 'Score',
          cell: ({ row }) => <ScoreBadge score={row.original.score} rating={row.original.rating} />,
        },
        {
          id: 'contact',
          header: 'Contact',
          cell: ({ row }) => (
            <div className="min-w-0">
              <p className="truncate text-[13px] text-fg-2">{row.original.email || '—'}</p>
              <p className="truncate text-[12px] text-muted">{row.original.phone || row.original.mobile || ''}</p>
            </div>
          ),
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
          id: 'source',
          header: 'Source',
          cell: ({ row }) => <span className="text-[13px] text-fg-2">{row.original.source || '—'}</span>,
        },
        {
          id: 'budget',
          header: 'Est. budget',
          cell: ({ row }) =>
            row.original.estimatedBudget !== null && row.original.estimatedBudget !== undefined ? (
              <span className="tabular-nums text-[13px] font-medium text-fg">{formatCurrency(row.original.estimatedBudget, currency, { decimals: 0 })}</span>
            ) : (
              <span className="text-muted">—</span>
            ),
        },
        {
          id: 'createdAt',
          header: deletedOnly ? 'Deleted' : 'Created',
          cell: ({ row }) => <span className="whitespace-nowrap text-[13px] text-muted">{formatDate(deletedOnly ? row.original.deletedAt : row.original.createdAt)}</span>,
        },
        {
          id: 'actions',
          header: '',
          size: 52,
          cell: ({ row }) => {
            const l = row.original;
            return (
              <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
                <DropdownMenu
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${l.firstName} ${l.lastName}`}>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  }
                  items={[
                    { label: 'View lead', icon: <Eye className="h-4 w-4" />, onClick: () => router.push(`/leads/${l.id}`) },
                    ...(deletedOnly
                      ? can('leads.delete')
                        ? [{ label: 'Restore lead', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void restoreLead(l) }]
                        : []
                      : [
                          ...(can('leads.update') ? [{ label: 'Edit lead', icon: <Pencil className="h-4 w-4" />, onClick: () => openEdit(l) }] : []),
                          ...(can('leads.delete') ? [{ label: 'Delete lead', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(l) }] : []),
                        ]),
                  ]}
                />
              </div>
            );
          },
        },
      ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currency, deletedOnly, can, router, members],
  );

  const statusTabs = [
    { value: 'all', label: 'All leads', count: deletedOnly ? undefined : totalAll },
    ...(deletedOnly ? [] : statusOptions.map((s) => ({ value: s, label: s, count: statusCounts[s] ?? 0 }))),
  ];

  return (
    <div>
      <PageHeader
        icon={<UserPlus className="h-5 w-5" />}
        title="Leads"
        description="Capture, qualify and convert prospects. Scores are computed from your live scoring rules and real engagement."
        actions={
          <>
            <Button variant="secondary" leftIcon={<Copy className="h-4 w-4" />} onClick={() => setDuplicatesOpen(true)}>
              Duplicates
            </Button>
            <ImportExportButtons module="leads" query={{ ...filters }} onImported={afterChange} />
            {can('leads.create') ? (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New lead
              </Button>
            ) : null}
          </>
        }
      />

      {deletedOnly ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning">
          <span>You are viewing deleted leads. Restore a lead to return it to your active pipeline.</span>
          <Button variant="secondary" size="sm" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setDeletedOnly(false)}>
            Back to active leads
          </Button>
        </div>
      ) : null}

      <div className="mb-4">
        <Tabs
          ariaLabel="Lead status"
          items={statusTabs}
          value={status}
          onChange={(v) => {
            setStatus(v);
            setSelectedIds(new Set());
          }}
        />
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search name, email, company, phone or lead number…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by rating" value={rating} onChange={(e) => setRating(e.target.value)} className="w-[132px]">
            <option value="">All ratings</option>
            {LEAD_RATINGS.map((r) => (
              <option key={r} value={r}>
                {LEAD_RATING_LABELS[r]}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by source" value={source} onChange={(e) => setSource(e.target.value)} className="w-[156px]">
            <option value="">All sources</option>
            {sourceOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="w-[170px]">
            <option value="">All owners</option>
            <option value="me">My leads</option>
            <option value="unassigned">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
          <Input
            aria-label="Minimum score"
            type="number"
            min={0}
            placeholder="Min score"
            value={scoreMin}
            onChange={(e) => setScoreMin(e.target.value)}
            className="w-[112px]"
          />
          <Button
            variant={deletedOnly ? 'subtle' : 'ghost'}
            size="sm"
            leftIcon={<Trash2 className="h-4 w-4" />}
            onClick={() => {
              setDeletedOnly((d) => !d);
              setStatus('all');
            }}
            aria-pressed={deletedOnly}
          >
            Deleted
          </Button>
          {activeFilterCount > 0 ? (
            <Button variant="ghost" size="sm" leftIcon={<X className="h-4 w-4" />} onClick={clearFilters}>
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
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => {
                  setBulkValue(statusOptions[0] ?? 'New');
                  setBulkModal('status');
                }}
              >
                Change status
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Tag className="h-3.5 w-3.5" />}
                onClick={() => {
                  setBulkValue('');
                  setBulkModal('tag');
                }}
              >
                Add tag
              </Button>
              {can('leads.delete') ? (
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  loading={bulkBusy && bulkModal === null}
                  onClick={() => setConfirmBulkDelete(true)}
                >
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
          <DataTable<LeadRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            onRowClick={(r) => router.push(`/leads/${r.id}`)}
            selectedIds={selectedIds}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{activeFilterCount > 0 || search || status !== 'all' ? 'No leads match your filters' : deletedOnly ? 'No deleted leads' : 'No leads yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {activeFilterCount > 0 || search || status !== 'all' ? 'Try adjusting the search or clearing filters.' : 'Create your first lead or import a list to get started.'}
                </p>
                {can('leads.create') && !deletedOnly && !search && status === 'all' && activeFilterCount === 0 ? (
                  <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    New lead
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <LeadFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        lead={editing}
        onSaved={(saved) => {
          refresh();
          countsRes.refresh();
          if (!editing && saved?.id) router.push(`/leads/${saved.id}`);
        }}
      />

      <DuplicatesDialog open={duplicatesOpen} onClose={() => setDuplicatesOpen(false)} onMerged={afterChange} />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeLead}
        loading={actionBusy === confirmDelete?.id}
        title="Delete this lead?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete ? `${confirmDelete.firstName} ${confirmDelete.lastName} (${confirmDelete.leadNumber})` : 'This lead'}</span> will be moved to deleted. It can be restored later from the Deleted view.
          </>
        }
        confirmLabel="Delete lead"
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        onConfirm={async () => {
          await runBulk('delete');
          setConfirmBulkDelete(false);
        }}
        loading={bulkBusy}
        title={`Delete ${selectedIds.size} lead${selectedIds.size === 1 ? '' : 's'}?`}
        message="The selected leads will be moved to deleted. You can restore them later from the Deleted view."
        confirmLabel="Delete leads"
      />

      {/* Bulk assign */}
      <Modal
        open={bulkModal === 'assign'}
        onClose={() => setBulkModal(null)}
        title="Assign owner"
        description={`Reassign ${selectedIds.size} selected lead${selectedIds.size === 1 ? '' : 's'}.`}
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
        <Field label="Owner" htmlFor="bulk-assign-owner">
          <Select id="bulk-assign-owner" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)}>
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
        </Field>
        <p className="mt-2 text-[12.5px] text-muted">Leads you do not have permission to edit are skipped and reported after the update.</p>
      </Modal>

      {/* Bulk status */}
      <Modal
        open={bulkModal === 'status'}
        onClose={() => setBulkModal(null)}
        title="Change status"
        description={`Set a new status for ${selectedIds.size} selected lead${selectedIds.size === 1 ? '' : 's'}.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBulkModal(null)} disabled={bulkBusy}>
              Cancel
            </Button>
            <Button loading={bulkBusy} disabled={!bulkValue} onClick={() => void runBulk('update', { fields: { status: bulkValue } })}>
              Update status
            </Button>
          </>
        }
      >
        <Field label="Status" htmlFor="bulk-status">
          <Select id="bulk-status" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)}>
            {statusOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
      </Modal>

      {/* Bulk tag */}
      <Modal
        open={bulkModal === 'tag'}
        onClose={() => setBulkModal(null)}
        title="Add tag"
        description={`Add a tag to ${selectedIds.size} selected lead${selectedIds.size === 1 ? '' : 's'}. Existing tags are kept.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBulkModal(null)} disabled={bulkBusy}>
              Cancel
            </Button>
            <Button loading={bulkBusy} disabled={!bulkValue.trim()} onClick={() => void runBulk('add_tag', { tag: bulkValue.trim() })}>
              Add tag
            </Button>
          </>
        }
      >
        <Field label="Tag name" htmlFor="bulk-tag" hint="A new tag is created automatically if it doesn't exist yet.">
          <Input id="bulk-tag" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} maxLength={40} placeholder="e.g. Priority" onKeyDown={(e) => e.key === 'Enter' && bulkValue.trim() && void runBulk('add_tag', { tag: bulkValue.trim() })} />
        </Field>
      </Modal>
    </div>
  );
}
