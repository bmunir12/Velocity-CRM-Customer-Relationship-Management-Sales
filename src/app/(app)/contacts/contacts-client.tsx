'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Mail, MoreHorizontal, Pencil, Phone, Plus, RotateCcw, Tag, Trash2, UserRoundCheck, Users, X } from 'lucide-react';
import { Avatar, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, SearchInput, Select, Tabs } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, useDirectory, type ColumnDef } from '@/components/app/common';
import { ImportExportButtons } from '@/components/app/io-buttons';
import { ContactFormModal, type ContactFormRecord } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { formatDate } from '@/lib/client/format';
import { useDebounced, useList } from '@/lib/client/hooks';

interface ContactRow {
  id: string;
  contactNumber: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  jobTitle: string | null;
  department: string | null;
  companyId: string | null;
  company?: { id: string; name: string } | null;
  ownerId: string | null;
  owner?: { id: string; firstName: string; lastName: string; email: string; avatarUrl: string | null } | null;
  tags?: Array<{ id: string; name: string; color: string }>;
  createdAt: string;
  deletedAt?: string | null;
}

export default function ContactsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useAuth();
  const { members } = useDirectory();

  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [ownerId, setOwnerId] = React.useState('');
  const [companyId, setCompanyId] = React.useState(searchParams.get('companyId') ?? '');
  const [deletedOnly, setDeletedOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ContactFormRecord | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [bulkModal, setBulkModal] = React.useState<'assign' | 'tag' | null>(null);
  const [bulkValue, setBulkValue] = React.useState('');
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<ContactRow | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = React.useState(false);
  const [actionBusy, setActionBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing(null);
      setFormOpen(true);
      router.replace('/contacts');
    }
  }, [searchParams, router]);

  React.useEffect(() => {
    setPage(1);
  }, [q, ownerId, companyId, deletedOnly]);

  const filters = {
    q: q.trim() || undefined,
    ownerId: ownerId || undefined,
    companyId: companyId || undefined,
    deleted: deletedOnly ? ('only' as const) : undefined,
  };

  const { rows, meta, loading, error, refresh } = useList<ContactRow>('/contacts', { ...filters, page, pageSize: 20 });
  const companyRes = useList<{ id: string; name: string }>('/companies', { pageSize: 100 });
  const companies = companyRes.rows;
  const companyName = companyId ? companies.find((c) => c.id === companyId)?.name : null;

  const activeFilterCount = [ownerId, companyId, deletedOnly ? 'deleted' : ''].filter(Boolean).length;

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
      const res = await api<{ affected: number; skipped: number }>('/contacts/bulk', { method: 'POST', body: { ids, action, ...extra } });
      toast.success(`${res.affected} contact${res.affected === 1 ? '' : 's'} updated${res.skipped ? ` · ${res.skipped} skipped` : ''}.`);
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

  const removeContact = async () => {
    if (!confirmDelete) return;
    setActionBusy(confirmDelete.id);
    try {
      await api(`/contacts/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Contact moved to deleted.');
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

  const restoreContact = async (row: ContactRow) => {
    setActionBusy(row.id);
    try {
      await api(`/contacts/${row.id}/restore`, { method: 'POST' });
      toast.success('Contact restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const columns = React.useMemo<ColumnDef<ContactRow, any>[]>(
    () => [
      {
        id: 'name',
        header: 'Contact',
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <Avatar name={`${c.firstName} ${c.lastName}`} size="sm" />
              <div className="min-w-0">
                <Link href={`/contacts/${c.id}`} className="block truncate font-semibold text-fg hover:text-primary hover:underline">
                  {c.firstName} {c.lastName}
                </Link>
                <p className="truncate text-[12px] text-muted">
                  {c.contactNumber}
                  {c.jobTitle ? ` · ${c.jobTitle}` : ''}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        id: 'company',
        header: 'Company',
        cell: ({ row }) =>
          row.original.company ? (
            <Link href={`/companies/${row.original.company.id}`} onClick={(e) => e.stopPropagation()} className="text-[13px] font-medium text-fg-2 hover:text-primary hover:underline">
              {row.original.company.name}
            </Link>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: 'email',
        header: 'Email',
        cell: ({ row }) =>
          row.original.email ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-fg-2">
              <Mail className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span className="truncate">{row.original.email}</span>
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: 'phone',
        header: 'Phone',
        cell: ({ row }) =>
          row.original.phone || row.original.mobile ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-fg-2">
              <Phone className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              {row.original.phone || row.original.mobile}
            </span>
          ) : (
            <span className="text-muted">—</span>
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
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c.firstName} ${c.lastName}`}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={
                  deletedOnly
                    ? can('contacts.delete')
                      ? [{ label: 'Restore contact', icon: <RotateCcw className="h-4 w-4" />, onClick: () => void restoreContact(c) }]
                      : []
                    : [
                        ...(can('contacts.update') ? [{ label: 'Edit contact', icon: <Pencil className="h-4 w-4" />, onClick: () => { setEditing(c as unknown as ContactFormRecord); setFormOpen(true); } }] : []),
                        ...(can('contacts.delete') ? [{ label: 'Delete contact', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(c) }] : []),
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

  return (
    <div>
      <PageHeader
        icon={<Users className="h-5 w-5" />}
        title="Contacts"
        description="The people behind your deals — organized by company and linked to every email, call, quote and opportunity."
        actions={
          <>
            <ImportExportButtons module="contacts" query={{ ...filters }} onImported={refresh} />
            {can('contacts.create') ? (
              <Button
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                New contact
              </Button>
            ) : null}
          </>
        }
      />

      {deletedOnly ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning">
          <span>You are viewing deleted contacts. Restore a contact to return it to your active list.</span>
          <Button variant="secondary" size="sm" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setDeletedOnly(false)}>
            Back to active contacts
          </Button>
        </div>
      ) : null}

      <div className="mb-4">
        <Tabs
          ariaLabel="Contact views"
          value={deletedOnly ? 'deleted' : 'active'}
          onChange={(v) => {
            setDeletedOnly(v === 'deleted');
            setSelectedIds(new Set());
          }}
          items={[
            { value: 'active', label: 'Active contacts' },
            { value: 'deleted', label: 'Deleted' },
          ]}
        />
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search name, email, phone, job title or company…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by company" value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="w-[190px]">
            <option value="">All companies</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="w-[170px]">
            <option value="">All owners</option>
            <option value="me">My contacts</option>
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
                setOwnerId('');
                setCompanyId('');
                setDeletedOnly(false);
              }}
            >
              Clear filters ({activeFilterCount})
            </Button>
          ) : null}
        </div>
        {companyId && companyName ? (
          <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-muted">
            Filtered to company <span className="font-semibold text-fg-2">{companyName}</span>
            <button type="button" onClick={() => setCompanyId('')} className="rounded-full p-0.5 hover:bg-surface-3 hover:text-fg" aria-label="Clear company filter">
              <X className="h-3.5 w-3.5" />
            </button>
          </p>
        ) : null}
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
              {can('contacts.delete') ? (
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
          <DataTable<ContactRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            onRowClick={(r) => router.push(`/contacts/${r.id}`)}
            selectedIds={selectedIds}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{activeFilterCount > 0 || search ? 'No contacts match your filters' : deletedOnly ? 'No deleted contacts' : 'No contacts yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {activeFilterCount > 0 || search ? 'Try adjusting the search or clearing filters.' : 'Add your first contact or import a list to get started.'}
                </p>
                {can('contacts.create') && !deletedOnly && !search && activeFilterCount === 0 ? (
                  <Button
                    className="mt-4"
                    leftIcon={<Plus className="h-4 w-4" />}
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    New contact
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <ContactFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        contact={editing}
        defaults={companyId ? { companyId } : undefined}
        onSaved={(saved) => {
          refresh();
          if (!editing && saved?.id) router.push(`/contacts/${saved.id}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeContact}
        loading={actionBusy === confirmDelete?.id}
        title="Delete this contact?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete ? `${confirmDelete.firstName} ${confirmDelete.lastName} (${confirmDelete.contactNumber})` : 'This contact'}</span> will be moved to deleted. Related deals, quotes and activities are kept. You can restore it later from the Deleted tab.
          </>
        }
        confirmLabel="Delete contact"
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        onConfirm={async () => {
          await runBulk('delete');
          setConfirmBulkDelete(false);
        }}
        loading={bulkBusy}
        title={`Delete ${selectedIds.size} contact${selectedIds.size === 1 ? '' : 's'}?`}
        message="The selected contacts will be moved to deleted. You can restore them later from the Deleted tab."
        confirmLabel="Delete contacts"
      />

      <Modal
        open={bulkModal === 'assign'}
        onClose={() => setBulkModal(null)}
        title="Assign owner"
        description={`Reassign ${selectedIds.size} selected contact${selectedIds.size === 1 ? '' : 's'}.`}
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
        <Field label="Owner" htmlFor="contact-bulk-owner">
          <Select id="contact-bulk-owner" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)}>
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
        description={`Add a tag to ${selectedIds.size} selected contact${selectedIds.size === 1 ? '' : 's'}.`}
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
        <Field label="Tag name" htmlFor="contact-bulk-tag" hint="A new tag is created automatically if it doesn't exist yet.">
          <Input id="contact-bulk-tag" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} maxLength={40} placeholder="e.g. VIP" />
        </Field>
      </Modal>
    </div>
  );
}
