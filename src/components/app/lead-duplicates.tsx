'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Copy, GitMerge, Search } from 'lucide-react';
import { Badge, Button, Checkbox, ConfirmDialog, EmptyState, Field, Input, Modal, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDate } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

interface DuplicateLead {
  id: string;
  leadNumber: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  companyName: string | null;
  status: string;
  score: number;
  createdAt: string;
}

const FIELDS: Array<{ key: 'email' | 'phone' | 'firstName' | 'lastName' | 'companyName'; label: string; placeholder: string; type?: string }> = [
  { key: 'email', label: 'Email', placeholder: 'name@company.com', type: 'email' },
  { key: 'phone', label: 'Phone', placeholder: '+1 555 0100' },
  { key: 'firstName', label: 'First name', placeholder: 'First name (pair with last name)' },
  { key: 'lastName', label: 'Last name', placeholder: 'Last name' },
  { key: 'companyName', label: 'Company', placeholder: 'Company name' },
];

/** Finds potential duplicate leads by email, phone, name or company and merges them into a chosen primary. */
export function DuplicatesDialog({ open, onClose, onMerged }: { open: boolean; onClose: () => void; onMerged?: () => void }) {
  const [criteria, setCriteria] = React.useState<Record<string, string>>({ email: '', phone: '', firstName: '', lastName: '', companyName: '' });
  const [query, setQuery] = React.useState<Record<string, string> | null>(null);
  const [primaryId, setPrimaryId] = React.useState<string | null>(null);
  const [dupIds, setDupIds] = React.useState<Set<string>>(new Set());
  const [confirming, setConfirming] = React.useState(false);
  const [merging, setMerging] = React.useState(false);
  const [criteriaError, setCriteriaError] = React.useState<string | null>(null);

  const { data, loading, error, refresh } = useApi<DuplicateLead[]>('/leads/duplicates', query ?? undefined, { enabled: open && Boolean(query) });
  const rows = React.useMemo(() => data ?? [], [data]);

  React.useEffect(() => {
    if (!open) return;
    setCriteria({ email: '', phone: '', firstName: '', lastName: '', companyName: '' });
    setQuery(null);
    setPrimaryId(null);
    setDupIds(new Set());
    setCriteriaError(null);
  }, [open]);

  React.useEffect(() => {
    if (rows.length === 0) {
      setPrimaryId(null);
      setDupIds(new Set());
      return;
    }
    if (!primaryId || !rows.some((r) => r.id === primaryId)) setPrimaryId(rows[0].id);
    setDupIds((prev) => {
      const ids = new Set(rows.map((r) => r.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(criteria)) {
      if (v.trim()) cleaned[k] = v.trim();
    }
    if (Object.keys(cleaned).length === 0) {
      setCriteriaError('Enter at least one value to search for duplicates.');
      return;
    }
    if ((cleaned.firstName && !cleaned.lastName) || (!cleaned.firstName && cleaned.lastName)) {
      setCriteriaError('Enter both first and last name to match by name.');
      return;
    }
    setCriteriaError(null);
    setPrimaryId(null);
    setDupIds(new Set());
    setQuery(cleaned);
  };

  const toggleDup = (id: string, checked: boolean) => {
    setDupIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const duplicates = rows.filter((r) => r.id !== primaryId && dupIds.has(r.id));

  const merge = async () => {
    if (!primaryId || duplicates.length === 0) return;
    setMerging(true);
    try {
      await api('/leads/merge', { method: 'POST', body: { primaryId, duplicateIds: duplicates.map((d) => d.id) } });
      toast.success(`Merged ${duplicates.length} duplicate${duplicates.length === 1 ? '' : 's'} into the primary lead.`);
      setConfirming(false);
      setDupIds(new Set());
      refresh();
      onMerged?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setMerging(false);
    }
  };

  const primary = rows.find((r) => r.id === primaryId) ?? null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="2xl"
        title="Find & merge duplicate leads"
        description="Search by shared email, phone, name or company. Choose the record to keep, then select the duplicates to merge into it."
        footer={
          <>
            <Button variant="secondary" onClick={onClose} disabled={merging}>
              Close
            </Button>
            <Button
              leftIcon={<GitMerge className="h-4 w-4" />}
              disabled={!primaryId || duplicates.length === 0}
              loading={merging}
              onClick={() => setConfirming(true)}
            >
              Merge {duplicates.length > 0 ? `${duplicates.length} duplicate${duplicates.length === 1 ? '' : 's'}` : 'duplicates'}
            </Button>
          </>
        }
      >
        <form onSubmit={search} className="mb-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <Field key={f.key} label={f.label} htmlFor={`dup-${f.key}`}>
                <Input
                  id={`dup-${f.key}`}
                  type={f.type ?? 'text'}
                  value={criteria[f.key] ?? ''}
                  placeholder={f.placeholder}
                  onChange={(e) => setCriteria((c) => ({ ...c, [f.key]: e.target.value }))}
                />
              </Field>
            ))}
            <div className="flex items-end">
              <Button type="submit" leftIcon={<Search className="h-4 w-4" />} className="w-full">
                Find duplicates
              </Button>
            </div>
          </div>
          {criteriaError ? (
            <p className="mt-2 text-[12.5px] font-medium text-danger" role="alert">
              {criteriaError}
            </p>
          ) : null}
        </form>

        {!query ? (
          <EmptyState icon={<Copy className="h-6 w-6" />} title="Search for matching leads" description="Enter an email, phone number or company name above. Matching is case-insensitive and excludes deleted leads." />
        ) : error ? (
          <ErrorBlock message={error} onRetry={refresh} />
        ) : loading && !data ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : rows.length <= 1 ? (
          <EmptyState
            icon={<Copy className="h-6 w-6" />}
            title={rows.length === 1 ? 'Only one matching lead found' : 'No duplicate leads found'}
            description={rows.length === 1 ? 'Duplicates need at least two matching leads. Try broadening your search.' : 'No leads match those details. Try a different value.'}
          />
        ) : (
          <div>
            <p className="mb-2 text-[12.5px] text-muted">
              Found <span className="font-semibold text-fg-2">{rows.length}</span> matching leads. Select the primary record to keep — everything else you tick will be merged into it and removed from active leads.
            </p>
            <div className="vc-scroll overflow-x-auto rounded-[12px] border border-border">
              <table className="vc-table w-full min-w-[720px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[88px]">Primary</th>
                    <th scope="col" className="w-[44px]">
                      <span className="sr-only">Merge</span>
                    </th>
                    <th scope="col">Lead</th>
                    <th scope="col">Contact</th>
                    <th scope="col">Company</th>
                    <th scope="col">Status</th>
                    <th scope="col">Score</th>
                    <th scope="col">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const isPrimary = r.id === primaryId;
                    return (
                      <tr key={r.id} className={cn(isPrimary && 'bg-primary-soft/40')}>
                        <td>
                          <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-fg-2">
                            <input
                              type="radio"
                              name="primary-lead"
                              checked={isPrimary}
                              onChange={() => {
                                setPrimaryId(r.id);
                                setDupIds((prev) => {
                                  const next = new Set(prev);
                                  next.delete(r.id);
                                  return next;
                                });
                              }}
                              className="h-4 w-4 accent-[var(--primary)]"
                            />
                            {isPrimary ? 'Keep' : 'Choose'}
                          </label>
                        </td>
                        <td>
                          <Checkbox
                            checked={!isPrimary && dupIds.has(r.id)}
                            disabled={isPrimary}
                            onChange={(c) => toggleDup(r.id, c)}
                            ariaLabel={`Merge ${r.firstName} ${r.lastName} into primary`}
                          />
                        </td>
                        <td>
                          <p className="font-semibold text-fg">
                            {r.firstName} {r.lastName}
                          </p>
                          <p className="text-[12px] text-muted">{r.leadNumber}</p>
                        </td>
                        <td>
                          <p className="text-[13px] text-fg-2">{r.email || '—'}</p>
                          <p className="text-[12px] text-muted">{r.phone || r.mobile || ''}</p>
                        </td>
                        <td className="text-[13px] text-fg-2">{r.companyName || '—'}</td>
                        <td>
                          <Badge tone="primary">{r.status}</Badge>
                        </td>
                        <td className="text-[13px] font-semibold text-fg">{r.score}</td>
                        <td className="text-[13px] text-muted">{formatDate(r.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {primary ? (
              <p className="mt-3 rounded-[10px] border border-border bg-surface-2/60 px-3.5 py-2.5 text-[12.5px] text-fg-2">
                Keeping <span className="font-semibold text-fg">{primary.firstName} {primary.lastName}</span> ({primary.leadNumber}). Missing fields are filled from duplicates, tags and activities are combined, and duplicates are soft-deleted with a merge note.
              </p>
            ) : null}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={merge}
        loading={merging}
        tone="primary"
        title="Merge duplicate leads?"
        message={
          <>
            {duplicates.length} duplicate{duplicates.length === 1 ? '' : 's'} will be merged into{' '}
            <span className="font-semibold text-fg">{primary ? `${primary.firstName} ${primary.lastName} (${primary.leadNumber})` : 'the primary lead'}</span>. Activities, tasks, notes, attachments, emails and deals are re-linked to the primary lead. Merged duplicates are soft-deleted and can be restored from the deleted view.
          </>
        }
        confirmLabel="Merge leads"
      />
    </>
  );
}
