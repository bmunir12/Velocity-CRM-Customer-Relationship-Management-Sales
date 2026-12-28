'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Building2,
  FileText,
  History,
  Mail,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  StickyNote,
  Target,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { Avatar, Button, Card, ConfirmDialog, DropdownMenu, Skeleton, Tabs } from '@/components/ui';
import { ErrorBlock, KeyValue, PageHeader, SectionCard } from '@/components/app/common';
import { AttachmentsPanel, CustomFieldsView, NotesPanel, TagList, TimelinePanel } from '@/components/app/record-detail';
import { CompanyFormModal, type CompanyFormRecord } from '@/components/app/crm-forms';
import { StatusBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { formatCurrency, formatDate, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

interface UserLite {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl?: string | null;
}

interface CompanyDetail extends CompanyFormRecord {
  companyNumber: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  owner?: UserLite | null;
  createdBy?: UserLite | null;
  contacts?: Array<{ id: string; firstName: string; lastName: string; email: string | null; phone: string | null; jobTitle: string | null; owner?: UserLite | null }>;
  deals?: Array<{ id: string; name: string; value: number; currency: string; expectedCloseDate: string | null; stage: { id: string; name: string; color: string; isWon: boolean; isLost: boolean } }>;
  quotes?: Array<{ id: string; quoteNumber: string; title: string; status: string; grandTotal: number; currency: string }>;
  convertedFromLead?: { id: string; leadNumber: string; firstName: string; lastName: string; status: string } | null;
}

function personName(u?: UserLite | null): string {
  if (!u) return '—';
  return `${u.firstName} ${u.lastName}`.trim() || u.email;
}

export default function CompanyDetailClient({ id }: { id: string }) {
  const router = useRouter();
  const { me, can } = useAuth();
  const orgCurrency = me?.organization?.currency || 'USD';
  const { data: company, loading, error, refresh } = useApi<CompanyDetail>(`/companies/${id}`, { includeDeleted: true });
  const [tab, setTab] = React.useState('overview');
  const [editOpen, setEditOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (loading && !company) {
    return (
      <div>
        <Skeleton className="mb-3 h-5 w-28" />
        <Skeleton className="mb-6 h-9 w-72" />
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

  if (error || !company) {
    return (
      <div>
        <Link href="/companies" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to companies
        </Link>
        <Card>
          <ErrorBlock message={error || 'Company not found.'} onRetry={refresh} />
        </Card>
      </div>
    );
  }

  const deleted = Boolean(company.deletedAt);
  const contacts = company.contacts ?? [];
  const deals = company.deals ?? [];
  const quotes = company.quotes ?? [];
  const currency = orgCurrency;

  const removeCompany = async () => {
    setBusy(true);
    try {
      await api(`/companies/${id}`, { method: 'DELETE' });
      toast.success('Company moved to deleted.');
      setConfirmDelete(false);
      router.push('/companies');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const restoreCompany = async () => {
    setBusy(true);
    try {
      await api(`/companies/${id}/restore`, { method: 'POST' });
      toast.success('Company restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const websiteHref = company.website ? (/^https?:\/\//i.test(company.website) ? company.website : `https://${company.website}`) : null;

  return (
    <div>
      <Link href="/companies" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" /> Back to companies
      </Link>

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>{company.name}</span>
            {company.industry ? <span className="rounded-full border border-primary/25 bg-primary-soft px-2.5 py-0.5 text-[12px] font-semibold text-primary">{company.industry}</span> : null}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-fg-2">{company.companyNumber}</span>
            {company.size ? (<><span aria-hidden="true">·</span><span>{company.size} employees</span></>) : null}
            {websiteHref ? (
              <>
                <span aria-hidden="true">·</span>
                <a href={websiteHref} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{company.website}</a>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>Added {relativeTime(company.createdAt)}</span>
          </span>
        }
        actions={
          deleted ? (
            can('companies.delete') ? (
              <Button leftIcon={<RotateCcw className="h-4 w-4" />} loading={busy} onClick={() => void restoreCompany()}>
                Restore company
              </Button>
            ) : null
          ) : (
            <>
              {can('companies.update') ? (
                <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>
                  Edit
                </Button>
              ) : null}
              {can('deals.create') ? (
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => router.push(`/deals?new=1&companyId=${company.id}`)}>
                  New deal
                </Button>
              ) : null}
              <DropdownMenu
                trigger={
                  <Button variant="secondary" size="icon" aria-label="More company actions">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={[
                  ...(can('contacts.create') ? [{ label: 'Add a contact', icon: <UserPlus className="h-4 w-4" />, onClick: () => router.push(`/contacts?new=1&companyId=${company.id}`) }] : []),
                  ...(can('quotes.create') ? [{ label: 'Create a quote', icon: <FileText className="h-4 w-4" />, onClick: () => router.push(`/quotes?new=1&companyId=${company.id}`) }] : []),
                  ...(can('activities.create') ? [{ label: 'Log an activity', icon: <Phone className="h-4 w-4" />, onClick: () => router.push(`/activities?new=1&companyId=${company.id}&type=CALL`) }] : []),
                  ...(can('tasks.create') ? [{ label: 'Create a task', icon: <Target className="h-4 w-4" />, onClick: () => router.push(`/tasks?new=1&companyId=${company.id}`) }] : []),
                  ...(can('communications.send') ? [{ label: 'Send an email', icon: <Mail className="h-4 w-4" />, onClick: () => router.push(`/communications?tab=send&companyId=${company.id}`) }] : []),
                  ...(can('companies.delete')
                    ? [{ label: 'Delete company', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(true) }]
                    : []),
                ]}
              />
            </>
          )
        }
      />

      {deleted ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <span>This company was deleted{company.deletedAt ? ` ${formatDate(company.deletedAt)}` : ''}. It is hidden from active lists until restored.</span>
          {can('companies.delete') ? (
            <Button variant="secondary" size="sm" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} loading={busy} onClick={() => void restoreCompany()}>
              Restore
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 overflow-hidden">
          <Tabs
            className="px-4"
            ariaLabel="Company sections"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'overview', label: 'Overview' },
              { value: 'contacts', label: 'Contacts', count: contacts.length },
              { value: 'deals', label: 'Deals', count: deals.length },
              { value: 'quotes', label: 'Quotes', count: quotes.length },
              { value: 'timeline', label: 'Timeline', icon: <History className="h-4 w-4" /> },
              { value: 'notes', label: 'Notes', icon: <StickyNote className="h-4 w-4" /> },
              { value: 'attachments', label: 'Attachments', icon: <Paperclip className="h-4 w-4" /> },
            ]}
          />
          <div className="p-5">
            {tab === 'overview' ? (
              <div className="space-y-6">
                {company.description ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Description</h3>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-2">{company.description}</p>
                  </div>
                ) : null}
                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Company information</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Industry">{company.industry || null}</KeyValue>
                    <KeyValue label="Company size">{company.size ? `${company.size} employees` : null}</KeyValue>
                    <KeyValue label="Annual revenue">
                      {company.annualRevenue !== null && company.annualRevenue !== undefined ? formatCurrency(company.annualRevenue, currency, { decimals: 0 }) : null}
                    </KeyValue>
                    <KeyValue label="Tax / VAT number">{company.taxNumber || null}</KeyValue>
                    <KeyValue label="Phone">{company.phone || null}</KeyValue>
                    <KeyValue label="Email">
                      {company.email ? (
                        <a href={`mailto:${company.email}`} className="text-primary hover:underline">{company.email}</a>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Website">
                      {websiteHref ? (
                        <a href={websiteHref} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{company.website}</a>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Owner">
                      {company.owner ? (
                        <span className="inline-flex items-center gap-2">
                          <Avatar name={personName(company.owner)} src={company.owner.avatarUrl} size="xs" />
                          {personName(company.owner)}
                        </span>
                      ) : (
                        'Unassigned'
                      )}
                    </KeyValue>
                  </dl>
                </div>
                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Address</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Address">{company.address || null}</KeyValue>
                    <KeyValue label="City">{company.city || null}</KeyValue>
                    <KeyValue label="State / Province">{company.state || null}</KeyValue>
                    <KeyValue label="Country">{company.country || null}</KeyValue>
                  </dl>
                </div>
                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Record</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Created">
                      {formatDateTime(company.createdAt)}
                      {company.createdBy ? ` by ${personName(company.createdBy)}` : ''}
                    </KeyValue>
                    <KeyValue label="Last updated">{formatDateTime(company.updatedAt)}</KeyValue>
                    <KeyValue label="Source">
                      {company.convertedFromLead ? (
                        <Link href={`/leads/${company.convertedFromLead.id}`} className="text-primary hover:underline">
                          Converted from lead {company.convertedFromLead.leadNumber}
                        </Link>
                      ) : (
                        'Added directly'
                      )}
                    </KeyValue>
                  </dl>
                </div>
              </div>
            ) : null}

            {tab === 'contacts' ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">{contacts.length === 0 ? 'No contacts linked to this company yet.' : `${contacts.length} contact${contacts.length === 1 ? '' : 's'} at this company.`}</p>
                  {!deleted && can('contacts.create') ? (
                    <Button variant="secondary" size="sm" leftIcon={<UserPlus className="h-3.5 w-3.5" />} onClick={() => router.push(`/contacts?new=1&companyId=${company.id}`)}>
                      Add contact
                    </Button>
                  ) : null}
                </div>
                {contacts.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-border-strong px-4 py-10 text-center">
                    <Users className="mx-auto mb-2 h-6 w-6 text-muted" />
                    <p className="text-sm font-semibold text-fg">No contacts yet</p>
                    <p className="mt-1 text-[13px] text-muted">Add the people you work with at {company.name}.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-border overflow-hidden rounded-[12px] border border-border">
                    {contacts.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-3 bg-surface px-3.5 py-3 hover:bg-surface-2/60">
                        <Avatar name={`${c.firstName} ${c.lastName}`} size="sm" />
                        <div className="min-w-0 flex-1">
                          <Link href={`/contacts/${c.id}`} className="block truncate text-[13.5px] font-semibold text-fg hover:text-primary hover:underline">
                            {c.firstName} {c.lastName}
                          </Link>
                          <p className="truncate text-[12px] text-muted">{[c.jobTitle, c.email, c.phone].filter(Boolean).join(' · ') || 'No contact details'}</p>
                        </div>
                        {c.owner ? (
                          <span className="hidden items-center gap-1.5 text-[12.5px] text-muted sm:inline-flex">
                            <Avatar name={personName(c.owner)} src={c.owner.avatarUrl} size="xs" /> {personName(c.owner)}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {tab === 'deals' ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">{deals.length === 0 ? 'No deals linked to this company yet.' : `${deals.length} deal${deals.length === 1 ? '' : 's'} for this company.`}</p>
                  {!deleted && can('deals.create') ? (
                    <Button variant="secondary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => router.push(`/deals?new=1&companyId=${company.id}`)}>
                      New deal
                    </Button>
                  ) : null}
                </div>
                {deals.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-border-strong px-4 py-10 text-center">
                    <Target className="mx-auto mb-2 h-6 w-6 text-muted" />
                    <p className="text-sm font-semibold text-fg">No deals yet</p>
                    <p className="mt-1 text-[13px] text-muted">Create a deal to start tracking revenue from {company.name}.</p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {deals.map((d) => (
                      <li key={d.id}>
                        <Link href={`/deals/${d.id}`} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-border bg-surface-2/60 px-3.5 py-3 transition-colors hover:border-primary/40 hover:bg-primary-soft/40">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-semibold text-fg">{d.name}</p>
                            <p className="mt-0.5 text-[12px] text-muted">{d.expectedCloseDate ? `Expected close ${formatDate(d.expectedCloseDate)}` : 'No close date set'}</p>
                          </div>
                          <StatusBadge status={d.stage.name} color={d.stage.color} />
                          <span className="w-24 shrink-0 text-right text-[13.5px] font-bold tabular-nums text-fg">{formatCurrency(d.value, d.currency, { decimals: 0 })}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {tab === 'quotes' ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">{quotes.length === 0 ? 'No quotes prepared for this company yet.' : `${quotes.length} quote${quotes.length === 1 ? '' : 's'} for this company.`}</p>
                  {!deleted && can('quotes.create') ? (
                    <Button variant="secondary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => router.push(`/quotes?new=1&companyId=${company.id}`)}>
                      Create quote
                    </Button>
                  ) : null}
                </div>
                {quotes.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-border-strong px-4 py-10 text-center">
                    <FileText className="mx-auto mb-2 h-6 w-6 text-muted" />
                    <p className="text-sm font-semibold text-fg">No quotes yet</p>
                    <p className="mt-1 text-[13px] text-muted">Prepare a quote with line items and share a PDF with {company.name}.</p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {quotes.map((qt) => (
                      <li key={qt.id}>
                        <Link href={`/quotes?open=${qt.id}`} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-border bg-surface-2/60 px-3.5 py-3 transition-colors hover:border-primary/40 hover:bg-primary-soft/40">
                          <FileText className="h-4 w-4 shrink-0 text-primary" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-semibold text-fg">{qt.title}</p>
                            <p className="text-[12px] text-muted">{qt.quoteNumber}</p>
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

            {tab === 'timeline' ? <TimelinePanel entity="company" id={company.id} /> : null}
            {tab === 'notes' ? <NotesPanel entity="company" id={company.id} canWrite={!deleted && can('companies.update')} /> : null}
            {tab === 'attachments' ? <AttachmentsPanel entity="company" id={company.id} canWrite={!deleted && can('companies.update')} /> : null}
          </div>
        </Card>

        <div className="space-y-5">
          <SectionCard title="At a glance">
            <dl className="grid grid-cols-3 gap-2.5">
              <div className="rounded-[11px] border border-border bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[12px] text-muted">Contacts</dt>
                <dd className="text-[18px] font-bold text-fg">{contacts.length}</dd>
              </div>
              <div className="rounded-[11px] border border-border bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[12px] text-muted">Deals</dt>
                <dd className="text-[18px] font-bold text-fg">{deals.length}</dd>
              </div>
              <div className="rounded-[11px] border border-border bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[12px] text-muted">Quotes</dt>
                <dd className="text-[18px] font-bold text-fg">{quotes.length}</dd>
              </div>
            </dl>
            <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-muted">
              <Building2 className="h-3.5 w-3.5" /> {[company.city, company.country].filter(Boolean).join(', ') || 'No location recorded'}
            </p>
          </SectionCard>

          <SectionCard title="Tags &amp; custom fields">
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Tags</p>
                <TagList tags={company.tags} />
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Custom fields</p>
                <CustomFieldsView module="COMPANY" values={company.customFields} />
              </div>
            </div>
          </SectionCard>
        </div>
      </div>

      <CompanyFormModal open={editOpen} onClose={() => setEditOpen(false)} company={company} onSaved={() => refresh()} />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={removeCompany}
        loading={busy}
        title="Delete this company?"
        message={
          <>
            <span className="font-semibold text-fg">{company.name} ({company.companyNumber})</span> will be moved to deleted. Its contacts, deals and quotes are kept. You can restore it later from the Deleted tab on the companies page.
          </>
        }
        confirmLabel="Delete company"
      />
    </div>
  );
}
