'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Building2, MoreHorizontal, Pencil, Plus, RotateCcw, Tag, Trash2, UserRoundCheck, X } from 'lucide-react';
import { Avatar, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, SearchInput, Select, Tabs } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import { ImportExportButtons } from '@/components/app/io-buttons';
import { CompanyFormModal, type CompanyFormRecord } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { useLookups } from '@/components/app/form';
import { api, errorMessage } from '@/lib/client/api';
import { formatCurrency, formatDate } from '@/lib/client/format';
import { useDebounced, useList } from '@/lib/client/hooks';
import { COMPANY_SIZES, INDUSTRIES } from '@/lib/constants';

interface CompanyRow {
  id: string;
  companyNumber: string;
  name: string;
  website: string | null;
  industry: string | null;
  size: string | null;
  annualRevenue: number | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  country: string | null;
  ownerId: string | null;
  owner?: { id: string; firstName: string; lastName: string; email: string; avatarUrl: string | null } | null;
  _count?: { contacts: number; deals: number };
  tags?: Array<{ id: string; name: string; color: string }>;
  createdAt: string;
  deletedAt?: string | null;
}

export default function CompaniesClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, can } = useAuth();
  const currency = me?.organization?.currency || 'USD';
  const { members } = useDirectory();
  const lookups = useLookups();

  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [industry, setIndustry] = React.useState('');
  const [size, setSize] = React.useState('');
  const [ownerId, setOwnerId] = React.useState('');
  const [deletedOnly, setDeletedOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CompanyFormRecord | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkModal, setBulkModal] = React.useState<'assign' | 'tag' | null>(null);
  const [bulkValue, setBulkValue] = React.useState('');
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<CompanyRow | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = React.useState(false);
  const [actionBusy, setActionBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormOpen(true);
      router.replace('/companies');
    }
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, industry, size, ownerId, deletedOnly]);

  const filters = {
    q: q.trim() || undefined,
    industry: industry || undefined,
    size: size || undefined,
    ownerId: ownerId || undefined,
    deleted: deletedOnly ? ('only' as const) : undefined,
  };

  const { rows, meta, loading, error, refresh } = useList<CompanyRow>('/companies', { ...filters, page, pageSize: 20 });

  const industryOptions = React.useMemo(() => {
    const names = lookups?.INDUSTRY?.length ? lookups.INDUSTRY.map((i) => i.name) : [...INDUSTRIES];
    return names;
  }, [lookups]);

  const activeFilterCount = [industry, size, ownerId, deletedOnly ? 'deleted' : ''].filter(Boolean).length;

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
      const res = await api<{ affected: number; skipped: number }>('/companies/bulk', { method: 'POST', body: { ids, action, ...extra } });
      toast.success(`${res.affected} compan${res.affected === 1 ? 'y' : 'ies'} updated${res.skipped ? ` · ${res.skipped} skipped` : ''}.`);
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

  const removeCompany = async () => {
    if (!confirmDelete) return;
    setActionBusy(confirmDelete.id);
    try {
      await api(`/companies/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Company moved to deleted.');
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

  const restoreCompany = async (row: CompanyRow) => {
    setActionBusy(row.id);
    try {
      await api(`/companies/${row.id}/restore`, { method: 'POST' });
      toast.success('Company restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const columns = React.useMemo<ColumnDef<CompanyRow, any>[]>(
    () => [
      {
        id: 'name',
        header: 'Company',
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
                <Building2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <Link href={`/companies/${c.id}`} className="block truncate font-semibold text-fg hover:text-primary hover:underline">
                  {c.name}
                </Link>
                <p className="truncate text-[12px] text-muted">
                  {c.companyNumber}
                  {c.city || c.country ? ` · ${[c.city, c.country].filter(Boolean).join(', ')}` : ''}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        id: 'industry',
        header: 'Industry',
        cell: ({ row }) => <span className="text-[13px] text-fg-2">{row.original.industry || '—'}</span>,
      },
      {
        id: 'size',
        header: 'Size',
        cell: ({ row }) => <span className="whitespace-nowrap text-[13px] text-fg-2">{row.original.size ? `${row.original.size}` : '—'}</span>,
      },
      {
        id: 'revenue',
        header: 'Annual revenue',
        cell: ({ row }) =>
          row.original.annualRevenue !== null && row.original.annualRevenue !== undefined ? (
            <span className="whitespace-nowrap text-[13px] font-medium tabular-nums text-fg">{formatCurrency(row.original.annualRevenue, currency, { decimals: 0 })}</span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: 'related',
        header: 'Contacts / Deals',
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-[13px] text-fg-2">
            <span className="font-semibold text-fg">{row.original._count?.contacts ?? 0}</span> contacts · <span className="font-semibold text-fg">{row.original._count?.deals ?? 0}</span> deals
          </span>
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
        id: 'createdAt',
        header: deletedOnly ? 'Deleted' : 'Created',
        cell: ({ row }) => <span className="whitespace-nowrap text-[13px] text-muted">{formatDate(deletedOnly ? row.original.deletedAt : row.original.createdAt)}</span>,
      },
      {
        id: 'actions',
        header: '',
        size: 52,
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c.name}`}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={
                  deletedOnly
                    ? can('companies.delete')
                      ? [{ label: 'Restore company', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void restoreCompany(c) }]
                      : []
                    : [
                        ...(can('companies.update') ? [{ label: 'Edit company', icon: <Pencil className="h-4 w-4" />, onClick: () => { setEditing(c as unknown as CompanyFormRecord); setFormOpen(true); } }] : []),
                        ...(can('companies.delete') ? [{ label: 'Delete company', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(c) }] : []),
                      ]
                }
              />
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currency, deletedOnly, can],
  );

  return (
    <div>
      <PageHeader
        icon={<Building2 className="h-5 w-5" />}
        title="Companies"
        description="Accounts you sell to — with their contacts, deals, quotes and revenue in one place."
        actions={
          <>
            <ImportExportButtons module="companies" query={{ ...filters }} onImported={refresh} />
            {can('companies.create') ? (
              <Button
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                New company
              </Button>
            ) : null}
          </>
        }
      />

      {deletedOnly ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning">
          <span>You are viewing deleted companies. Restore a company to return it to your active list.</span>
          <Button variant="secondary" size="sm" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setDeletedOnly(false)}>
            Back to active companies
          </Button>
        </div>
      ) : null}

      <div className="mb-4">
        <Tabs
          ariaLabel="Company views"
          value={deletedOnly ? 'deleted' : 'active'}
          onChange={(v) => {
            setDeletedOnly(v === 'deleted');
            setSelectedIds(new Set());
          }}
          items={[
            { value: 'active', label: 'Active companies' },
            { value: 'deleted', label: 'Deleted' },
          ]}
        />
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search company name, website, industry, email, phone or tax number…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by industry" value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-[180px]">
            <option value="">All industries</option>
            {industryOptions.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by company size" value={size} onChange={(e) => setSize(e.target.value)} className="w-[150px]">
            <option value="">All sizes</option>
            {COMPANY_SIZES.map((s) => (
              <option key={s} value={s}>
                {s} employees
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="w-[160px]">
            <option value="">All owners</option>
            <option value="me">My companies</option>
            <option value="unassigned">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
          {activeFilterCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<X className="h-4 w-4" />}
              onClick={() => {
                setIndustry('');
                setSize('');
                setOwnerId('');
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
              {can('companies.delete') ? (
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
          <DataTable<CompanyRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            onRowClick={(r) => router.push(`/companies/${r.id}`)}
            selectedIds={selectedIds}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{activeFilterCount > 0 || search ? 'No companies match your filters' : deletedOnly ? 'No deleted companies' : 'No companies yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {activeFilterCount > 0 || search ? 'Try adjusting the search or clearing filters.' : 'Add your first company or import a list to get started.'}
                </p>
                {can('companies.create') && !deletedOnly && !search && activeFilterCount === 0 ? (
                  <Button
                    className="mt-4"
                    leftIcon={<Plus className="h-4 w-4" />}
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    New company
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <CompanyFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        company={editing}
        onSaved={(saved) => {
          refresh();
          if (!editing && saved?.id) router.push(`/companies/${saved.id}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeCompany}
        loading={actionBusy === confirmDelete?.id}
        title="Delete this company?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete ? `${confirmDelete.name} (${confirmDelete.companyNumber})` : 'This company'}</span> will be moved to deleted. Its contacts, deals and quotes are kept. You can restore it later from the Deleted tab.
          </>
        }
        confirmLabel="Delete company"
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        onConfirm={async () => {
          await runBulk('delete');
          setConfirmBulkDelete(false);
        }}
        loading={bulkBusy}
        title={`Delete ${selectedIds.size} compan${selectedIds.size === 1 ? 'y' : 'ies'}?`}
        message="The selected companies will be moved to deleted. You can restore them later from the Deleted tab."
        confirmLabel="Delete companies"
      />

      <Modal
        open={bulkModal === 'assign'}
        onClose={() => setBulkModal(null)}
        title="Assign owner"
        description={`Reassign ${selectedIds.size} selected compan${selectedIds.size === 1 ? 'y' : 'ies'}.`}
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
        <Field label="Owner" htmlFor="company-bulk-owner">
          <Select id="company-bulk-owner" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)}>
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.firstName} ${m.lastName}`.trim() || m.email}
              </option>
            ))}
          </Select>
        </Field>
      </Modal>

      <Modal
        open={bulkModal === 'tag'}
        onClose={() => setBulkModal(null)}
        title="Add tag"
        description={`Add a tag to ${selectedIds.size} selected compan${selectedIds.size === 1 ? 'y' : 'ies'}.`}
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
        <Field label="Tag name" htmlFor="company-bulk-tag" hint="A new tag is created automatically if it doesn't exist yet.">
          <Input id="company-bulk-tag" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} maxLength={40} placeholder="e.g. Enterprise" />
        </Field>
      </Modal>
    </div>
  );
}
