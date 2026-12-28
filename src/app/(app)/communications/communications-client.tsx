'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Mail,
  PenLine,
  Send,
  Settings2,
  Signature,
  XCircle,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, Field, Input, Modal, SearchInput, Select, Skeleton, Tabs, Textarea } from '@/components/ui';
import { DataTable, ErrorBlock, PageHeader, ServerPagination, type ColumnDef } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { RelationFields, useCrmRelations } from '@/components/app/relation-fields';
import { applyApiError } from '@/components/app/crm-forms';
import { SignaturesPanel, SmtpSettingsPanel, TemplatesPanel, type EmailSignatureRecord, type EmailSettingsResponse, type EmailTemplateRecord } from '@/components/app/email-manage';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi, useDebounced, useList } from '@/lib/client/hooks';

type TabKey = 'send' | 'history' | 'templates' | 'signatures' | 'settings';

interface EmailRow {
  id: string;
  to: string;
  cc: string | null;
  bcc: string | null;
  subject: string;
  status: string;
  error: string | null;
  messageId: string | null;
  sentAt: string | null;
  createdAt: string;
  userId?: string;
  user?: { id: string; firstName: string; lastName: string; email?: string; avatarUrl?: string | null } | null;
  contact?: { id: string; firstName: string; lastName: string; email: string | null } | null;
  company?: { id: string; name: string } | null;
  lead?: { id: string; firstName: string; lastName: string } | null;
  deal?: { id: string; name: string } | null;
  quote?: { id: string; quoteNumber: string; title: string } | null;
  bodyHtml?: string;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function textToHtml(text: string) {
  return `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#10172A">${escapeHtml(text).replace(/\r?\n/g, '<br/>')}</div>`;
}

function emailStatusTone(status: string): 'success' | 'danger' | 'warning' | 'muted' {
  if (status === 'SENT') return 'success';
  if (status === 'FAILED') return 'danger';
  if (status === 'QUEUED') return 'warning';
  return 'muted';
}

function EmailStatusBadge({ status }: { status: string }) {
  const tone = emailStatusTone(status);
  return (
    <Badge tone={tone}>
      {status === 'SENT' ? <CheckCircle2 className="mr-1 h-3 w-3" /> : status === 'FAILED' ? <XCircle className="mr-1 h-3 w-3" /> : status === 'QUEUED' ? <Clock className="mr-1 h-3 w-3" /> : null}
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </Badge>
  );
}

export default function CommunicationsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useAuth();

  const tabParam = searchParams.get('tab') as TabKey | null;
  const tab: TabKey = tabParam && ['send', 'history', 'templates', 'signatures', 'settings'].includes(tabParam) ? tabParam : 'history';
  const setTab = (next: string) => {
    router.replace(`/communications?tab=${next}`, { scroll: false });
  };

  const settingsRes = useApi<EmailSettingsResponse>('/email-settings');
  const settings = settingsRes.data;
  const configured = Boolean(settings?.status.configured);
  const canSend = can('communications.send');
  const canManage = can('communications.manage');

  return (
    <div>
      <PageHeader
        icon={<Mail className="h-5 w-5" />}
        title="Communications"
        description="Send tracked email through your own SMTP server, review delivery history, and manage templates, signatures and sender settings."
        actions={
          tab !== 'send' && canSend ? (
            <Button leftIcon={<PenLine className="h-4 w-4" />} onClick={() => setTab('send')}>
              Compose email
            </Button>
          ) : null
        }
      />

      {/* Delivery status banner */}
      {settingsRes.loading && !settings ? (
        <Skeleton className="mb-5 h-[60px] w-full rounded-[14px]" />
      ) : settingsRes.error && !settings ? (
        <Card className="mb-5">
          <ErrorBlock message={settingsRes.error} onRetry={settingsRes.refresh} />
        </Card>
      ) : (
        <div
          className={cn(
            'mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border px-4 py-3',
            configured ? 'border-success/30 bg-success-soft/60' : 'border-warning/40 bg-warning-soft/70',
          )}
          role="status"
        >
          <div className="flex items-start gap-2.5">
            {configured ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />}
            <div>
              <p className={cn('text-[13.5px] font-bold', configured ? 'text-fg' : 'text-fg')}>{configured ? 'Email delivery is active' : 'Email delivery is not configured'}</p>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-fg-2">
                {configured ? (
                  <>
                    Sending via <span className="font-semibold">{settings?.status.host}</span> as <span className="font-semibold">{settings?.status.fromName} &lt;{settings?.status.fromEmail}&gt;</span>
                    {settings?.status.source === 'environment' ? ' — configured through server environment variables.' : ' — using this workspace’s SMTP settings.'}
                  </>
                ) : (
                  'No SMTP server is configured, so emails cannot be delivered yet. Velocity CRM never fakes delivery: configure SMTP in Email settings to start sending.'
                )}
              </p>
            </div>
          </div>
          {tab !== 'settings' && (canManage || can('settings.update')) ? (
            <Button variant={configured ? 'secondary' : 'primary'} size="sm" leftIcon={<Settings2 className="h-4 w-4" />} onClick={() => setTab('settings')}>
              {configured ? 'Email settings' : 'Configure SMTP'}
            </Button>
          ) : null}
        </div>
      )}

      <div className="mb-5">
        <Tabs
          ariaLabel="Communications sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'history', label: 'Email history', icon: <Clock className="h-4 w-4" /> },
            ...(canSend ? [{ value: 'send', label: 'Compose', icon: <PenLine className="h-4 w-4" /> }] : []),
            { value: 'templates', label: 'Templates', icon: <FileText className="h-4 w-4" /> },
            { value: 'signatures', label: 'Signatures', icon: <Signature className="h-4 w-4" /> },
            { value: 'settings', label: 'Email settings', icon: <Settings2 className="h-4 w-4" /> },
          ]}
        />
      </div>

      {tab === 'history' ? (
        <EmailHistory onCompose={() => setTab('send')} canSend={canSend} />
      ) : tab === 'send' ? (
        <Composer configured={configured} onGoHistory={() => setTab('history')} />
      ) : tab === 'templates' ? (
        <TemplatesPanel canManage={canManage} />
      ) : tab === 'signatures' ? (
        <SignaturesPanel />
      ) : (
        <SmtpSettingsPanel canEdit={canManage || can('settings.update')} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Email history
// ---------------------------------------------------------------------------

function EmailHistory({ onCompose, canSend }: { onCompose: () => void; canSend: boolean }) {
  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 300);
  const [status, setStatus] = React.useState('');
  const [mine, setMine] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [detailId, setDetailId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setPage(1);
  }, [q, status, mine]);

  const { rows, meta, loading, error, refresh } = useList<EmailRow>('/emails', {
    q: q.trim() || undefined,
    status: status || undefined,
    mine: mine ? 'true' : undefined,
    page,
    pageSize: 20,
  });

  const columns = React.useMemo<ColumnDef<EmailRow, any>[]>(
    () => [
      {
        id: 'to',
        header: 'Recipient',
        cell: ({ row }) => {
          const e = row.original;
          return (
            <div className="min-w-0 max-w-[220px]">
              <p className="truncate font-semibold text-fg">{e.to}</p>
              {e.cc ? <p className="truncate text-[12px] text-muted">Cc: {e.cc}</p> : null}
            </div>
          );
        },
      },
      {
        id: 'subject',
        header: 'Subject',
        cell: ({ row }) => {
          const e = row.original;
          const rels: Array<{ href: string; label: string }> = [];
          if (e.lead) rels.push({ href: `/leads/${e.lead.id}`, label: `${e.lead.firstName} ${e.lead.lastName}` });
          if (e.contact) rels.push({ href: `/contacts/${e.contact.id}`, label: `${e.contact.firstName} ${e.contact.lastName}` });
          if (e.company) rels.push({ href: `/companies/${e.company.id}`, label: e.company.name });
          if (e.deal) rels.push({ href: `/deals/${e.deal.id}`, label: e.deal.name });
          if (e.quote) rels.push({ href: `/quotes?open=${e.quote.id}`, label: e.quote.quoteNumber });
          return (
            <div className="min-w-0 max-w-[360px]">
              <p className="truncate font-semibold text-fg">{e.subject}</p>
              {e.error ? <p className="truncate text-[12px] font-medium text-danger">{e.error}</p> : null}
              {rels.length > 0 ? (
                <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12px]">
                  {rels.map((r) => (
                    <Link key={r.href} href={r.href} onClick={(ev) => ev.stopPropagation()} className="truncate font-medium text-primary hover:underline">
                      {r.label}
                    </Link>
                  ))}
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <EmailStatusBadge status={row.original.status} />,
      },
      {
        id: 'user',
        header: 'Sent by',
        cell: ({ row }) => {
          const u = row.original.user;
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
        id: 'date',
        header: 'Date',
        cell: ({ row }) => {
          const e = row.original;
          const when = e.sentAt || e.createdAt;
          return (
            <div className="whitespace-nowrap">
              <p className="text-[13px] text-fg-2">{formatDateTime(when)}</p>
              <p className="text-[12px] text-muted">{relativeTime(when)}</p>
            </div>
          );
        },
      },
    ],
    [],
  );

  return (
    <div>
      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by subject, recipient or message body…" className="min-w-[220px] flex-1" />
          <Select aria-label="Filter by delivery status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-[160px]">
            <option value="">All statuses</option>
            <option value="SENT">Sent</option>
            <option value="FAILED">Failed</option>
            <option value="QUEUED">Queued</option>
          </Select>
          <Button variant={mine ? 'subtle' : 'ghost'} size="sm" onClick={() => setMine((m) => !m)} aria-pressed={mine}>
            Sent by me
          </Button>
        </div>
      </Card>

      {error && rows.length === 0 ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : (
        <>
          <DataTable<EmailRow>
            columns={columns}
            data={rows}
            loading={loading}
            getRowId={(r) => r.id}
            onRowClick={(r) => setDetailId(r.id)}
            empty={
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-fg">{search || status || mine ? 'No emails match your filters' : 'No emails yet'}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {search || status || mine ? 'Try a different search or clear the filters.' : 'Emails you send from Velocity CRM — and their real delivery status — will be listed here.'}
                </p>
                {canSend && !search && !status && !mine ? (
                  <Button className="mt-4" leftIcon={<PenLine className="h-4 w-4" />} onClick={onCompose}>
                    Compose email
                  </Button>
                ) : null}
              </div>
            }
          />
          <ServerPagination meta={meta} onPage={setPage} className="mt-4" />
        </>
      )}

      <EmailDetailModal id={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}

function EmailDetailModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, loading, error, refresh } = useApi<EmailRow>(id ? `/emails/${id}` : null, undefined, { enabled: Boolean(id) });
  const rels: Array<{ href: string; label: string }> = [];
  if (data?.lead) rels.push({ href: `/leads/${data.lead.id}`, label: `Lead: ${data.lead.firstName} ${data.lead.lastName}` });
  if (data?.contact) rels.push({ href: `/contacts/${data.contact.id}`, label: `Contact: ${data.contact.firstName} ${data.contact.lastName}` });
  if (data?.company) rels.push({ href: `/companies/${data.company.id}`, label: `Company: ${data.company.name}` });
  if (data?.deal) rels.push({ href: `/deals/${data.deal.id}`, label: `Deal: ${data.deal.name}` });
  if (data?.quote) rels.push({ href: `/quotes?open=${data.quote.id}`, label: `Quote: ${data.quote.quoteNumber}` });

  return (
    <Modal
      open={Boolean(id)}
      onClose={onClose}
      size="xl"
      title={data?.subject || 'Email'}
      description={data ? `To ${data.to}${data.cc ? ` · Cc ${data.cc}` : ''}${data.bcc ? ` · Bcc ${data.bcc}` : ''}` : undefined}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {loading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-[280px] w-full" />
        </div>
      ) : error && !data ? (
        <ErrorBlock message={error} onRetry={refresh} />
      ) : data ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <EmailStatusBadge status={data.status} />
            {data.user ? (
              <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-2">
                <Avatar name={`${data.user.firstName} ${data.user.lastName}`} src={data.user.avatarUrl} size="xs" /> {`${data.user.firstName} ${data.user.lastName}`.trim()}
              </span>
            ) : null}
            <span className="text-[12.5px] text-muted">· {data.sentAt ? `Sent ${formatDateTime(data.sentAt)}` : `Created ${formatDateTime(data.createdAt)}`}</span>
            {data.messageId ? <span className="text-[12px] text-muted">· Message-ID {data.messageId}</span> : null}
          </div>

          {data.error ? (
            <div className="flex items-start gap-2 rounded-[12px] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">Delivery failed</p>
                <p className="mt-0.5 break-words">{data.error}</p>
              </div>
            </div>
          ) : null}

          {rels.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {rels.map((r) => (
                <Link key={r.href} href={r.href} className="inline-flex items-center rounded-full border border-border bg-surface px-3 py-1 text-[12px] font-semibold text-fg-2 hover:border-primary/40 hover:text-primary">
                  {r.label}
                </Link>
              ))}
            </div>
          ) : null}

          <div>
            <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Message</h3>
            <iframe title="Email message content" sandbox="" srcDoc={data.bodyHtml ?? ''} className="h-[320px] w-full rounded-[12px] border border-border bg-white" />
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

const COMPOSER_FORM_ID = 'email-composer-form';

function Composer({ configured, onGoHistory }: { configured: boolean; onGoHistory: () => void }) {
  const searchParams = useSearchParams();
  const { me } = useAuth();
  const relations = useCrmRelations(true);
  const templatesRes = useApi<EmailTemplateRecord[]>('/email-templates');
  const sigsRes = useApi<EmailSignatureRecord[]>('/email-signatures');
  const templates = React.useMemo(() => templatesRes.data ?? [], [templatesRes.data]);
  const signatures = React.useMemo(() => sigsRes.data ?? [], [sigsRes.data]);

  const [values, setValues] = React.useState<Record<string, any>>({
    to: '',
    cc: '',
    bcc: '',
    subject: '',
    body: '',
    leadId: '',
    contactId: '',
    companyId: '',
    dealId: '',
    templateId: '',
    signatureId: '',
  });
  const [showCcBcc, setShowCcBcc] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);

  // Prefill from query params (from lead/deal/company/contact "Send email" buttons)
  React.useEffect(() => {
    const leadId = searchParams.get('leadId') || '';
    const contactId = searchParams.get('contactId') || '';
    const companyId = searchParams.get('companyId') || '';
    const dealId = searchParams.get('dealId') || '';
    if (leadId || contactId || companyId || dealId) {
      setValues((v) => ({
        ...v,
        leadId: leadId || v.leadId,
        contactId: contactId || v.contactId,
        companyId: companyId || v.companyId,
        dealId: dealId || v.dealId,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Default signature selected once signatures load
  React.useEffect(() => {
    if (values.signatureId || signatures.length === 0) return;
    const def = signatures.find((s) => s.isDefault) ?? signatures[0];
    if (def) setValues((v) => ({ ...v, signatureId: v.signatureId || def.id }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signatures]);

  // Prefill recipient email when a lead or contact is chosen and "To" is empty
  const contactId = values.contactId as string;
  const leadId = values.leadId as string;
  const contactLookup = useApi<{ email?: string | null }>(contactId ? `/contacts/${contactId}` : null, undefined, { enabled: Boolean(contactId) });
  const leadLookup = useApi<{ email?: string | null }>(leadId ? `/leads/${leadId}` : null, undefined, { enabled: Boolean(leadId) });
  React.useEffect(() => {
    const email = contactLookup.data?.email || leadLookup.data?.email;
    if (email) setValues((v) => (v.to ? v : { ...v, to: email }));
  }, [contactLookup.data, leadLookup.data]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const applyTemplate = (id: string) => {
    set('templateId', id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setValues((v) => ({ ...v, subject: t.subject, body: t.body }));
  };

  const selectedSignature = signatures.find((s) => s.id === values.signatureId) ?? null;
  const bodyWithSig = [values.body?.trim(), selectedSignature ? `\n\n--\n${selectedSignature.body}` : ''].join('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configured) {
      setFormError('Email delivery is not configured. Configure SMTP in Email settings before sending.');
      return;
    }
    setSending(true);
    setFormError(null);
    setErrors({});
    const payload = {
      to: values.to,
      cc: values.cc || null,
      bcc: values.bcc || null,
      subject: values.subject,
      bodyHtml: textToHtml(bodyWithSig),
      leadId: values.leadId || null,
      contactId: values.contactId || null,
      companyId: values.companyId || null,
      dealId: values.dealId || null,
      quoteId: null,
    };
    try {
      const res = await api<{ email: EmailRow; delivered: boolean; message: string }>('/emails/send', { method: 'POST', body: payload });
      if (res.delivered) {
        toast.success('Email sent.');
        setValues((v) => ({ ...v, to: '', cc: '', bcc: '', subject: '', body: '', templateId: '' }));
        setShowCcBcc(false);
      } else {
        toast.error(res.message || 'The email could not be delivered.');
        setFormError(res.message || 'The email could not be delivered. It was recorded as failed in Email history.');
      }
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to send email.');
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const previewHtml = textToHtml(bodyWithSig || 'Your message preview will appear here…');

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-fg">
            <PenLine className="h-4 w-4 text-primary" /> Compose email
          </h2>
          <p className="mt-0.5 text-[12.5px] text-muted">Sent through your configured SMTP server. The real delivery result is recorded in Email history.</p>
        </div>
        <form id={COMPOSER_FORM_ID} onSubmit={submit} noValidate className="p-5">
          <FormError message={formError} />
          {!configured ? (
            <div className="mb-4 flex items-start gap-2.5 rounded-[12px] border border-warning/40 bg-warning-soft px-3.5 py-3 text-[12.5px] text-fg-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>
                <span className="font-bold text-fg">Email delivery is not configured.</span> You can draft your message now, but sending is disabled until an administrator configures SMTP in Email settings.
              </div>
            </div>
          ) : null}

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="To" htmlFor="email-to" required error={errors.to} hint="A single recipient email address.">
                <Input id="email-to" type="email" value={values.to} onChange={(e) => set('to', e.target.value)} placeholder="recipient@company.com" autoComplete="off" />
              </Field>
              <div className="flex items-end pb-1">
                <button type="button" onClick={() => setShowCcBcc((s) => !s)} className="text-[12.5px] font-semibold text-primary hover:underline">
                  {showCcBcc ? 'Hide Cc / Bcc' : '+ Add Cc / Bcc'}
                </button>
              </div>
              {showCcBcc ? (
                <>
                  <Field label="Cc" htmlFor="email-cc" error={errors.cc} hint="Comma-separated addresses (optional).">
                    <Input id="email-cc" value={values.cc} onChange={(e) => set('cc', e.target.value)} placeholder="colleague@company.com" />
                  </Field>
                  <Field label="Bcc" htmlFor="email-bcc" error={errors.bcc} hint="Comma-separated addresses (optional).">
                    <Input id="email-bcc" value={values.bcc} onChange={(e) => set('bcc', e.target.value)} placeholder="archive@company.com" />
                  </Field>
                </>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Template" htmlFor="email-template" hint={templates.length === 0 ? 'No templates yet — create one in the Templates tab.' : 'Choosing a template fills the subject and body.'}>
                <Select id="email-template" value={values.templateId} onChange={(e) => applyTemplate(e.target.value)}>
                  <option value="">Start from scratch</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.category ? ` · ${t.category}` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Signature" htmlFor="email-signature" hint={signatures.length === 0 ? 'No signatures yet — add one in the Signatures tab.' : 'Appended below your message.'}>
                <Select id="email-signature" value={values.signatureId} onChange={(e) => set('signatureId', e.target.value)}>
                  <option value="">No signature</option>
                  {signatures.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.isDefault ? ' (default)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <Field label="Subject" htmlFor="email-subject" required error={errors.subject}>
              <Input id="email-subject" value={values.subject} onChange={(e) => set('subject', e.target.value)} placeholder="e.g. Proposal for Acme Corp rollout" maxLength={250} />
            </Field>

            <Field label="Message" htmlFor="email-body" required error={errors.body} hint="Plain text — line breaks are preserved. Your signature is appended automatically.">
              <Textarea id="email-body" rows={11} value={values.body} onChange={(e) => set('body', e.target.value)} placeholder="Hi Jane," />
            </Field>

            <div>
              <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Link to CRM record (optional)</h3>
              <FormGrid>
                <RelationFields idPrefix="email" values={values} set={set} errors={errors} relations={relations} />
              </FormGrid>
              <p className="mt-2 text-[12px] text-muted">Linked emails appear on the record&apos;s timeline and count toward lead engagement scoring.</p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Button type="submit" loading={sending} disabled={!configured || sending} leftIcon={<Send className="h-4 w-4" />}>
              Send email
            </Button>
            <Button type="button" variant="secondary" onClick={onGoHistory}>
              View history
            </Button>
            <span className="ml-auto text-[12px] text-muted">
              {me?.user?.email ? `Sending as ${me.user.firstName} ${me.user.lastName}` : ''}
            </span>
          </div>
        </form>
      </Card>

      <div className="space-y-5">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h3 className="text-[13px] font-bold text-fg">Message preview</h3>
            {selectedSignature ? <Badge tone="primary">Signature: {selectedSignature.name}</Badge> : null}
          </div>
          <div className="bg-surface-2/50 p-4">
            <div className="mb-3 rounded-[12px] border border-border bg-surface px-3.5 py-2.5 text-[12.5px]">
              <p className="text-muted">
                <span className="font-semibold text-fg-2">To:</span> {values.to || '—'}
              </p>
              {values.cc ? (
                <p className="text-muted">
                  <span className="font-semibold text-fg-2">Cc:</span> {values.cc}
                </p>
              ) : null}
              {values.bcc ? (
                <p className="text-muted">
                  <span className="font-semibold text-fg-2">Bcc:</span> {values.bcc}
                </p>
              ) : null}
              <p className="mt-0.5 text-muted">
                <span className="font-semibold text-fg-2">Subject:</span> {values.subject || '—'}
              </p>
            </div>
            <iframe title="Message preview" sandbox="" srcDoc={previewHtml} className="h-[360px] w-full rounded-[12px] border border-border bg-white" />
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="text-[13px] font-bold text-fg">How delivery works</h3>
          <ul className="mt-2 space-y-2 text-[12.5px] leading-relaxed text-muted">
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> Messages are sent immediately through your SMTP server; a message is only marked <span className="font-semibold text-fg-2">Sent</span> when the server accepts it.
            </li>
            <li className="flex gap-2">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" /> If delivery fails, the email is recorded as <span className="font-semibold text-fg-2">Failed</span> along with the real error from the mail server — nothing is silently discarded or faked.
            </li>
            <li className="flex gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-info" /> Every send is written to the audit log and to Email history, and linked emails appear on CRM record timelines.
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
