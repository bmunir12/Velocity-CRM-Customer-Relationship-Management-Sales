'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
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
} from 'lucide-react';
import { Avatar, Badge, Button, Card, ConfirmDialog, DropdownMenu, Skeleton, Tabs } from '@/components/ui';
import { ErrorBlock, KeyValue, PageHeader, SectionCard } from '@/components/app/common';
import { AttachmentsPanel, CustomFieldsView, NotesPanel, TagList, TimelinePanel } from '@/components/app/record-detail';
import { ContactFormModal, type ContactFormRecord } from '@/components/app/crm-forms';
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

interface ContactDetail extends ContactFormRecord {
  contactNumber: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  owner?: UserLite | null;
  createdBy?: UserLite | null;
  company?: { id: string; name: string; industry: string | null; website: string | null } | null;
  convertedFromLead?: { id: string; leadNumber: string; firstName: string; lastName: string } | null;
  deals?: Array<{
    id: string;
    name: string;
    value: number;
    currency: string;
    expectedCloseDate: string | null;
    stage: { id: string; name: string; color: string; isWon: boolean; isLost: boolean };
    pipeline: { id: string; name: string };
  }>;
  quotes?: Array<{ id: string; quoteNumber: string; title: string; status: string; grandTotal: number; currency: string }>;
}

function personName(u?: UserLite | null): string {
  if (!u) return '—';
  return `${u.firstName} ${u.lastName}`.trim() || u.email;
}

export default function ContactDetailClient({ id }: { id: string }) {
  const router = useRouter();
  const { can } = useAuth();
  const { data: contact, loading, error, refresh } = useApi<ContactDetail>(`/contacts/${id}`, { includeDeleted: true });
  const [tab, setTab] = React.useState('overview');
  const [editOpen, setEditOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (loading && !contact) {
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

  if (error || !contact) {
    return (
      <div>
        <Link href="/contacts" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to contacts
        </Link>
        <Card>
          <ErrorBlock message={error || 'Contact not found.'} onRetry={refresh} />
        </Card>
      </div>
    );
  }

  const deleted = Boolean(contact.deletedAt);

  const removeContact = async () => {
    setBusy(true);
    try {
      await api(`/contacts/${id}`, { method: 'DELETE' });
      toast.success('Contact moved to deleted.');
      setConfirmDelete(false);
      router.push('/contacts');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const restoreContact = async () => {
    setBusy(true);
    try {
      await api(`/contacts/${id}/restore`, { method: 'POST' });
      toast.success('Contact restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deals = contact.deals ?? [];
  const quotes = contact.quotes ?? [];
  const openDeals = deals.filter((d) => !d.stage.isWon && !d.stage.isLost);

  return (
    <div>
      <Link href="/contacts" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" /> Back to contacts
      </Link>

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>{contact.firstName} {contact.lastName}</span>
            {contact.company ? (
              <Badge tone="primary" className="text-[12px]">{contact.company.name}</Badge>
            ) : null}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-fg-2">{contact.contactNumber}</span>
            {contact.jobTitle ? (<><span aria-hidden="true">·</span><span>{contact.jobTitle}</span></>) : null}
            {contact.department ? (<><span aria-hidden="true">·</span><span>{contact.department}</span></>) : null}
            <span aria-hidden="true">·</span>
            <span>Added {relativeTime(contact.createdAt)}</span>
          </span>
        }
        actions={
          deleted ? (
            can('contacts.delete') ? (
              <Button leftIcon={<RotateCcw className="h-4 w-4" />} loading={busy} onClick={() => void restoreContact()}>
                Restore contact
              </Button>
            ) : null
          ) : (
            <>
              {can('contacts.update') ? (
                <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>
                  Edit
                </Button>
              ) : null}
              {can('deals.create') ? (
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => router.push(`/deals?new=1&contactId=${contact.id}${contact.companyId ? `&companyId=${contact.companyId}` : ''}`)}>
                  New deal
                </Button>
              ) : null}
              <DropdownMenu
                trigger={
                  <Button variant="secondary" size="icon" aria-label="More contact actions">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
                items={[
                  ...(can('activities.create') ? [{ label: 'Log an activity', icon: <Phone className="h-4 w-4" />, onClick: () => router.push(`/activities?new=1&contactId=${contact.id}&type=CALL`) }] : []),
                  ...(can('tasks.create') ? [{ label: 'Create a task', icon: <Target className="h-4 w-4" />, onClick: () => router.push(`/tasks?new=1&contactId=${contact.id}`) }] : []),
                  ...(can('communications.send') ? [{ label: 'Send an email', icon: <Mail className="h-4 w-4" />, onClick: () => router.push(`/communications?tab=send&contactId=${contact.id}`) }] : []),
                  ...(can('contacts.delete')
                    ? [{ label: 'Delete contact', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(true) }]
                    : []),
                ]}
              />
            </>
          )
        }
      />

      {deleted ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <span>This contact was deleted{contact.deletedAt ? ` ${formatDate(contact.deletedAt)}` : ''}. It is hidden from active lists until restored.</span>
          {can('contacts.delete') ? (
            <Button variant="secondary" size="sm" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} loading={busy} onClick={() => void restoreContact()}>
              Restore
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 overflow-hidden">
          <Tabs
            className="px-4"
            ariaLabel="Contact sections"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'overview', label: 'Overview' },
              { value: 'timeline', label: 'Timeline', icon: <History className="h-4 w-4" /> },
              { value: 'notes', label: 'Notes', icon: <StickyNote className="h-4 w-4" /> },
              { value: 'attachments', label: 'Attachments', icon: <Paperclip className="h-4 w-4" /> },
            ]}
          />
          <div className="p-5">
            {tab === 'overview' ? (
              <div className="space-y-6">
                {contact.description ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Description</h3>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-2">{contact.description}</p>
                  </div>
                ) : null}

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Contact details</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Email">
                      {contact.email ? (
                        <a href={`mailto:${contact.email}`} className="text-primary hover:underline">{contact.email}</a>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Secondary email">{contact.secondaryEmail || null}</KeyValue>
                    <KeyValue label="Phone">{contact.phone || null}</KeyValue>
                    <KeyValue label="Mobile">{contact.mobile || null}</KeyValue>
                    <KeyValue label="Job title">{contact.jobTitle || null}</KeyValue>
                    <KeyValue label="Department">{contact.department || null}</KeyValue>
                    <KeyValue label="LinkedIn">
                      {contact.linkedin ? (
                        <a href={/^https?:\/\//i.test(contact.linkedin) ? contact.linkedin : `https://${contact.linkedin}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                          {contact.linkedin}
                        </a>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Website">
                      {contact.website ? (
                        <a href={/^https?:\/\//i.test(contact.website) ? contact.website : `https://${contact.website}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                          {contact.website}
                        </a>
                      ) : null}
                    </KeyValue>
                  </dl>
                </div>

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Company &amp; address</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Company">
                      {contact.company ? (
                        <Link href={`/companies/${contact.company.id}`} className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
                          <Building2 className="h-3.5 w-3.5" /> {contact.company.name}
                        </Link>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Address">{contact.address || null}</KeyValue>
                    <KeyValue label="City">{contact.city || null}</KeyValue>
                    <KeyValue label="State / Province">{contact.state || null}</KeyValue>
                    <KeyValue label="Country">{contact.country || null}</KeyValue>
                  </dl>
                </div>

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Record</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Owner">
                      {contact.owner ? (
                        <span className="inline-flex items-center gap-2">
                          <Avatar name={personName(contact.owner)} src={contact.owner.avatarUrl} size="xs" />
                          {personName(contact.owner)}
                        </span>
                      ) : (
                        'Unassigned'
                      )}
                    </KeyValue>
                    <KeyValue label="Created">
                      {formatDateTime(contact.createdAt)}
                      {contact.createdBy ? ` by ${personName(contact.createdBy)}` : ''}
                    </KeyValue>
                    <KeyValue label="Last updated">{formatDateTime(contact.updatedAt)}</KeyValue>
                    <KeyValue label="Source">
                      {contact.convertedFromLead ? (
                        <Link href={`/leads/${contact.convertedFromLead.id}`} className="text-primary hover:underline">
                          Converted from lead {contact.convertedFromLead.leadNumber}
                        </Link>
                      ) : (
                        'Added directly'
                      )}
                    </KeyValue>
                  </dl>
                </div>
              </div>
            ) : null}

            {tab === 'timeline' ? <TimelinePanel entity="contact" id={contact.id} /> : null}
            {tab === 'notes' ? <NotesPanel entity="contact" id={contact.id} canWrite={!deleted && can('contacts.update')} /> : null}
            {tab === 'attachments' ? <AttachmentsPanel entity="contact" id={contact.id} canWrite={!deleted && can('contacts.update')} /> : null}
          </div>
        </Card>

        <div className="space-y-5">
          <SectionCard
            title="Company"
            actions={
              contact.company ? (
                <Link href={`/companies/${contact.company.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
                  View <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : undefined
            }
          >
            {contact.company ? (
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
                  <Briefcase className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <Link href={`/companies/${contact.company.id}`} className="block truncate text-sm font-bold text-fg hover:text-primary hover:underline">
                    {contact.company.name}
                  </Link>
                  <p className="text-[12.5px] text-muted">{[contact.company.industry, contact.company.website].filter(Boolean).join(' · ') || 'No industry recorded'}</p>
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-muted">
                This contact isn&apos;t linked to a company yet. {can('contacts.update') ? <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setEditOpen(true)}>Edit contact</button> : null} to link one.
              </p>
            )}
          </SectionCard>

          <SectionCard title={`Deals (${deals.length})`} description={openDeals.length > 0 ? `${openDeals.length} open` : undefined}>
            {deals.length === 0 ? (
              <p className="text-[13px] text-muted">No deals are linked to this contact yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {deals.map((d) => (
                  <li key={d.id}>
                    <Link href={`/deals/${d.id}`} className="block rounded-[11px] border border-border bg-surface-2/60 px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary-soft/40">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg">{d.name}</p>
                        <span className="shrink-0 text-[13px] font-bold tabular-nums text-fg">{formatCurrency(d.value, d.currency, { decimals: 0 })}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <StatusBadge status={d.stage.name} color={d.stage.color} />
                        <span className="text-[12px] text-muted">{d.expectedCloseDate ? `Closes ${formatDate(d.expectedCloseDate)}` : d.pipeline.name}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={`Quotes (${quotes.length})`}>
            {quotes.length === 0 ? (
              <p className="text-[13px] text-muted">No quotes have been prepared for this contact.</p>
            ) : (
              <ul className="space-y-2">
                {quotes.map((qt) => (
                  <li key={qt.id}>
                    <Link href={`/quotes?open=${qt.id}`} className="flex items-center gap-2.5 rounded-[11px] border border-border bg-surface-2/60 px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary-soft/40">
                      <FileText className="h-4 w-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-fg">{qt.title}</p>
                        <p className="text-[12px] text-muted">{qt.quoteNumber}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[12.5px] font-bold tabular-nums text-fg">{formatCurrency(qt.grandTotal, qt.currency, { decimals: 0 })}</p>
                        <StatusBadge status={qt.status} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title="Tags &amp; custom fields">
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Tags</p>
                <TagList tags={contact.tags} />
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Custom fields</p>
                <CustomFieldsView module="CONTACT" values={contact.customFields} />
              </div>
            </div>
          </SectionCard>
        </div>
      </div>

      <ContactFormModal open={editOpen} onClose={() => setEditOpen(false)} contact={contact} onSaved={() => refresh()} />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={removeContact}
        loading={busy}
        title="Delete this contact?"
        message={
          <>
            <span className="font-semibold text-fg">{contact.firstName} {contact.lastName} ({contact.contactNumber})</span> will be moved to deleted. Related deals, quotes and activities are kept. You can restore it later from the Deleted tab on the contacts page.
          </>
        }
        confirmLabel="Delete contact"
      />
    </div>
  );
}
