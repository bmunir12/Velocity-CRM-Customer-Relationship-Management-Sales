'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  History,
  Mail,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  RotateCcw,
  Sparkles,
  StickyNote,
  Target,
  Trash2,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DropdownMenu,
  Field,
  Input,
  Modal,
  Progress,
  Select,
  Skeleton,
  Tabs,
} from '@/components/ui';
import { ErrorBlock, KeyValue, PageHeader, SectionCard } from '@/components/app/common';
import { AttachmentsPanel, NotesPanel, TimelinePanel, TagList, CustomFieldsView } from '@/components/app/record-detail';
import { LeadFormModal, applyApiError, type LeadFormRecord } from '@/components/app/crm-forms';
import { FormError, FormGrid } from '@/components/app/form';
import { LeadRatingBadge, StatusBadge } from '@/components/app/crm-bits';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { dateInputValue, formatCurrency, formatDate, formatDateTime, relativeTime, titleCase } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

interface UserLite {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl?: string | null;
}

interface LeadDetail extends LeadFormRecord {
  leadNumber: string;
  status: string;
  rating: string;
  score: number;
  ownerId: string | null;
  teamId: string | null;
  estimatedBudget: number | null;
  expectedPurchaseDate: string | null;
  description: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  convertedAt: string | null;
  convertedContactId: string | null;
  convertedCompanyId: string | null;
  convertedDealId: string | null;
  owner?: UserLite | null;
  team?: { id: string; name: string } | null;
  createdBy?: UserLite | null;
  convertedBy?: UserLite | null;
  convertedContact?: { id: string; firstName: string; lastName: string; email: string | null } | null;
  convertedCompany?: { id: string; name: string } | null;
  convertedDeal?: { id: string; name: string; value: number; currency: string; stage?: { id: string; name: string; color: string } | null } | null;
}

interface ScoreFactor {
  ruleId: string;
  name: string;
  field: string;
  operator: string;
  value: string | null;
  points: number;
  matched: boolean;
}

interface ScoreBreakdown {
  score: number;
  rating: string;
  factors: ScoreFactor[];
  engagement: { emailEngagement: number; interactions: number; meetings: number; activityCount: number };
  thresholds: { warm: number; hot: number };
}

interface PipelineLite {
  id: string;
  name: string;
  isDefault: boolean;
  stages: Array<{ id: string; name: string; probability: number; isWon: boolean; isLost: boolean }>;
}

function personName(u?: UserLite | null): string {
  if (!u) return '—';
  return `${u.firstName} ${u.lastName}`.trim() || u.email;
}

const OPERATOR_LABELS: Record<string, string> = {
  equals: 'equals',
  not_equals: 'does not equal',
  contains: 'contains',
  greater_than: 'is greater than',
  less_than: 'is less than',
  is_empty: 'is empty',
  not_empty: 'is not empty',
};

function ConvertModal({ open, onClose, lead, onConverted }: { open: boolean; onClose: () => void; lead: LeadDetail; onConverted: (result: any) => void }) {
  const { me } = useAuth();
  const currency = lead.convertedDeal?.currency || me?.organization?.currency || 'USD';
  const pipelinesRes = useApi<PipelineLite[]>('/pipelines', undefined, { enabled: open });
  const pipelines = React.useMemo(() => pipelinesRes.data ?? [], [pipelinesRes.data]);
  const contactsRes = useApi<{ data?: any[] } | any[]>('/contacts', { pageSize: 100 }, { enabled: open });
  const companiesRes = useApi<{ data?: any[] } | any[]>('/companies', { pageSize: 100 }, { enabled: open });
  const contactOptions: any[] = Array.isArray(contactsRes.data) ? contactsRes.data : contactsRes.data?.data ?? [];
  const companyOptions: any[] = Array.isArray(companiesRes.data) ? companiesRes.data : companiesRes.data?.data ?? [];

  const [values, setValues] = React.useState<Record<string, any>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    const defaultPipeline = pipelines.find((p) => p.isDefault) ?? pipelines[0];
    setValues({
      createDeal: true,
      dealName: `${lead.companyName || `${lead.firstName} ${lead.lastName}`.trim()} — New Opportunity`,
      dealValue: lead.estimatedBudget ?? '',
      pipelineId: defaultPipeline?.id ?? '',
      stageId: defaultPipeline?.stages[0]?.id ?? '',
      expectedCloseDate: dateInputValue(lead.expectedPurchaseDate ?? lead.expectedPurchaseDate),
      contactId: '',
      companyId: '',
      contactEmail: lead.email ?? '',
      contactPhone: lead.phone ?? '',
      companyWebsite: lead.website ?? '',
      companyIndustry: lead.industry ?? '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lead.id, pipelines.length]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const stages = pipelines.find((p) => p.id === values.pipelineId)?.stages ?? [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const body: Record<string, any> = {
      createDeal: Boolean(values.createDeal),
      contactId: values.contactId || null,
      companyId: values.companyId || null,
    };
    if (!values.contactId) {
      body.contact = {
        firstName: lead.firstName,
        lastName: lead.lastName,
        email: values.contactEmail || null,
        phone: values.contactPhone || null,
        jobTitle: lead.jobTitle || null,
      };
    }
    if (!values.companyId && lead.companyName) {
      body.company = {
        name: lead.companyName,
        website: values.companyWebsite || null,
        industry: values.companyIndustry || null,
        phone: lead.phone || null,
      };
    }
    if (values.createDeal) {
      body.dealName = values.dealName || null;
      body.dealValue = values.dealValue === '' || values.dealValue === null ? null : Number(values.dealValue);
      body.dealPipelineId = values.pipelineId || null;
      body.dealStageId = values.stageId || null;
      body.expectedCloseDate = values.expectedCloseDate || null;
    }
    try {
      const res = await api(`/leads/${lead.id}/convert`, { method: 'POST', body });
      toast.success('Lead converted successfully.');
      onConverted(res);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to convert lead.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Convert lead"
      description="Turn this lead into a contact and company, and optionally open a deal in your pipeline."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="convert-lead-form" loading={saving} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
            Convert lead
          </Button>
        </>
      }
    >
      <form id="convert-lead-form" onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-5">
          <div>
            <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Contact &amp; company</h3>
            <FormGrid>
              <Field label="Existing contact (optional)" htmlFor="convert-contactId" hint="Leave empty to create a new contact from this lead." error={errors.contactId}>
                <Select id="convert-contactId" value={values.contactId ?? ''} onChange={(e) => set('contactId', e.target.value)}>
                  <option value="">Create new contact from lead</option>
                  {contactOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.firstName} {c.lastName}
                      {c.email ? ` · ${c.email}` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Existing company (optional)" htmlFor="convert-companyId" hint="Leave empty to match or create the company from the lead." error={errors.companyId}>
                <Select id="convert-companyId" value={values.companyId ?? ''} onChange={(e) => set('companyId', e.target.value)}>
                  <option value="">{lead.companyName ? `Match or create “${lead.companyName}”` : 'No company'}</option>
                  {companyOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {!values.contactId ? (
                <>
                  <Field label="Contact email" htmlFor="convert-contactEmail" error={errors['contact.email']}>
                    <Input id="convert-contactEmail" type="email" value={values.contactEmail ?? ''} onChange={(e) => set('contactEmail', e.target.value)} />
                  </Field>
                  <Field label="Contact phone" htmlFor="convert-contactPhone" error={errors['contact.phone']}>
                    <Input id="convert-contactPhone" type="tel" value={values.contactPhone ?? ''} onChange={(e) => set('contactPhone', e.target.value)} />
                  </Field>
                </>
              ) : null}
              {!values.companyId && lead.companyName ? (
                <>
                  <Field label="Company website" htmlFor="convert-companyWebsite" error={errors['company.website']}>
                    <Input id="convert-companyWebsite" value={values.companyWebsite ?? ''} onChange={(e) => set('companyWebsite', e.target.value)} placeholder="https://" />
                  </Field>
                  <Field label="Company industry" htmlFor="convert-companyIndustry" error={errors['company.industry']}>
                    <Input id="convert-companyIndustry" value={values.companyIndustry ?? ''} onChange={(e) => set('companyIndustry', e.target.value)} />
                  </Field>
                </>
              ) : null}
            </FormGrid>
          </div>

          <div>
            <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-[12px] font-bold uppercase tracking-wide text-muted">Deal</h3>
              <Checkbox checked={Boolean(values.createDeal)} onChange={(c) => set('createDeal', c)} label="Create a deal for this lead" />
            </div>
            {values.createDeal ? (
              <FormGrid>
                <Field label="Deal name" htmlFor="convert-dealName" error={errors.dealName} className="sm:col-span-2">
                  <Input id="convert-dealName" value={values.dealName ?? ''} onChange={(e) => set('dealName', e.target.value)} maxLength={150} />
                </Field>
                <Field label="Pipeline" htmlFor="convert-pipelineId" error={errors.dealPipelineId}>
                  <Select
                    id="convert-pipelineId"
                    value={values.pipelineId ?? ''}
                    onChange={(e) => {
                      const p = pipelines.find((x) => x.id === e.target.value);
                      setValues((v) => ({ ...v, pipelineId: e.target.value, stageId: p?.stages[0]?.id ?? '' }));
                    }}
                  >
                    <option value="">Default pipeline</option>
                    {pipelines.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.isDefault ? ' (default)' : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Stage" htmlFor="convert-stageId" error={errors.dealStageId}>
                  <Select id="convert-stageId" value={values.stageId ?? ''} onChange={(e) => set('stageId', e.target.value)}>
                    <option value="">First stage</option>
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Deal value" htmlFor="convert-dealValue" error={errors.dealValue}>
                  <Input id="convert-dealValue" type="number" min={0} step="any" value={values.dealValue ?? ''} onChange={(e) => set('dealValue', e.target.value)} />
                </Field>
                <Field label="Expected close date" htmlFor="convert-expectedCloseDate" error={errors.expectedCloseDate}>
                  <Input id="convert-expectedCloseDate" type="date" value={values.expectedCloseDate ?? ''} onChange={(e) => set('expectedCloseDate', e.target.value)} />
                </Field>
              </FormGrid>
            ) : (
              <p className="text-[13px] text-muted">Only the contact{lead.companyName ? ' and company' : ''} will be created. You can always add a deal later.</p>
            )}
          </div>
          <p className="text-[12.5px] text-muted">Deal values are shown in {currency}. The lead will be marked as Converted and linked to the new records.</p>
        </div>
      </form>
    </Modal>
  );
}

export default function LeadDetailClient({ id }: { id: string }) {
  const router = useRouter();
  const { can } = useAuth();
  const { data: lead, loading, error, refresh } = useApi<LeadDetail>(`/leads/${id}`, { includeDeleted: true });
  const scoreRes = useApi<ScoreBreakdown>(`/leads/${id}/score`, undefined, { enabled: Boolean(lead && !lead.deletedAt) });
  const [tab, setTab] = React.useState('overview');
  const [editOpen, setEditOpen] = React.useState(false);
  const [convertOpen, setConvertOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [convertedLinks, setConvertedLinks] = React.useState<{ contactId: string | null; companyId: string | null; dealId: string | null } | null>(null);

  if (loading && !lead) {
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

  if (error || !lead) {
    return (
      <div>
        <Link href="/leads" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to leads
        </Link>
        <Card>
          <ErrorBlock message={error || 'Lead not found.'} onRetry={refresh} />
        </Card>
      </div>
    );
  }

  const deleted = Boolean(lead.deletedAt);
  const currency = lead.convertedDeal?.currency || 'USD';
  const isConverted = lead.status === 'Converted' || Boolean(lead.convertedContactId || lead.convertedCompanyId || lead.convertedDealId);
  const canConvert = !deleted && !isConverted && can('leads.update');
  const score = scoreRes.data;
  const warm = score?.thresholds.warm ?? 30;
  const hot = score?.thresholds.hot ?? 60;
  const nextThreshold = lead.score >= hot ? null : lead.score >= warm ? hot : warm;

  const removeLead = async () => {
    setBusy(true);
    try {
      await api(`/leads/${id}`, { method: 'DELETE' });
      toast.success('Lead moved to deleted.');
      setConfirmDelete(false);
      router.push('/leads');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const restoreLead = async () => {
    setBusy(true);
    try {
      await api(`/leads/${id}/restore`, { method: 'POST' });
      toast.success('Lead restored.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const shownContactId = convertedLinks?.contactId ?? lead.convertedContactId ?? lead.convertedContact?.id ?? null;
  const shownCompanyId = convertedLinks?.companyId ?? lead.convertedCompanyId ?? lead.convertedCompany?.id ?? null;
  const shownDealId = convertedLinks?.dealId ?? lead.convertedDealId ?? lead.convertedDeal?.id ?? null;

  return (
    <div>
      <Link href="/leads" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" /> Back to leads
      </Link>

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>{lead.firstName} {lead.lastName}</span>
            <StatusBadge status={lead.status} />
            <LeadRatingBadge rating={lead.rating} />
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-fg-2">{lead.leadNumber}</span>
            {lead.companyName ? (<><span aria-hidden="true">·</span><span>{lead.companyName}</span></>) : null}
            {lead.jobTitle ? (<><span aria-hidden="true">·</span><span>{lead.jobTitle}</span></>) : null}
            <span aria-hidden="true">·</span>
            <span>Created {relativeTime(lead.createdAt)}</span>
          </span>
        }
        actions={
          <>
            {deleted ? (
              can('leads.delete') ? (
                <Button leftIcon={<RotateCcw className="h-4 w-4" />} loading={busy} onClick={() => void restoreLead()}>
                  Restore lead
                </Button>
              ) : null
            ) : (
              <>
                {can('leads.update') ? (
                  <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>
                    Edit
                  </Button>
                ) : null}
                {canConvert ? (
                  <Button leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setConvertOpen(true)}>
                    Convert lead
                  </Button>
                ) : null}
                <DropdownMenu
                  trigger={
                    <Button variant="secondary" size="icon" aria-label="More lead actions">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  }
                  items={[
                    { label: 'Log an activity', icon: <Phone className="h-4 w-4" />, onClick: () => router.push(`/activities?new=1&leadId=${lead.id}&type=CALL`) },
                    { label: 'Create a task', icon: <Target className="h-4 w-4" />, onClick: () => router.push(`/tasks?new=1&leadId=${lead.id}`) },
                    { label: 'Send an email', icon: <Mail className="h-4 w-4" />, onClick: () => router.push(`/communications?tab=send&leadId=${lead.id}`) },
                    ...(can('leads.delete')
                      ? [{ label: 'Delete lead', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmDelete(true) }]
                      : []),
                  ]}
                />
              </>
            )}
          </>
        }
      />

      {deleted ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <span>
            This lead was deleted{lead.deletedAt ? ` ${formatDate(lead.deletedAt)}` : ''}. It is hidden from active lists and reporting until restored.
          </span>
          {can('leads.delete') ? (
            <Button variant="secondary" size="sm" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} loading={busy} onClick={() => void restoreLead()}>
              Restore
            </Button>
          ) : null}
        </div>
      ) : null}

      {isConverted ? (
        <div className="mb-4 rounded-[14px] border border-success/30 bg-success-soft px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
              <div>
                <p className="text-[13.5px] font-bold text-fg">This lead has been converted</p>
                <p className="text-[12.5px] text-fg-2">
                  {lead.convertedAt ? `Converted ${formatDateTime(lead.convertedAt)}` : 'Converted'}
                  {lead.convertedBy ? ` by ${personName(lead.convertedBy)}` : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {shownContactId ? (
                <Link href={`/contacts/${shownContactId}`} className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-fg hover:border-primary hover:text-primary">
                  <UserRound className="h-3.5 w-3.5" /> Contact
                </Link>
              ) : null}
              {shownCompanyId ? (
                <Link href={`/companies/${shownCompanyId}`} className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-fg hover:border-primary hover:text-primary">
                  <Building2 className="h-3.5 w-3.5" /> {lead.convertedCompany?.name || 'Company'}
                </Link>
              ) : null}
              {shownDealId ? (
                <Link href={`/deals/${shownDealId}`} className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-fg hover:border-primary hover:text-primary">
                  <Target className="h-3.5 w-3.5" /> {lead.convertedDeal?.name || 'Deal'} <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main column */}
        <Card className="min-w-0 overflow-hidden">
          <Tabs
            className="px-4"
            ariaLabel="Lead sections"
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
                {lead.description ? (
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">Description</h3>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-2">{lead.description}</p>
                  </div>
                ) : null}

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Contact details</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Email">
                      {lead.email ? (
                        <a href={`mailto:${lead.email}`} className="text-primary hover:underline">{lead.email}</a>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Phone">{lead.phone || null}</KeyValue>
                    <KeyValue label="Mobile">{lead.mobile || null}</KeyValue>
                    <KeyValue label="Job title">{lead.jobTitle || null}</KeyValue>
                    <KeyValue label="Website">
                      {lead.website ? (
                        <a href={/^https?:\/\//i.test(lead.website) ? lead.website : `https://${lead.website}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                          {lead.website}
                        </a>
                      ) : null}
                    </KeyValue>
                    <KeyValue label="Industry">{lead.industry || null}</KeyValue>
                  </dl>
                </div>

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Company</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Company name">{lead.companyName || null}</KeyValue>
                    <KeyValue label="Address">{lead.address || null}</KeyValue>
                    <KeyValue label="City">{lead.city || null}</KeyValue>
                    <KeyValue label="State / Province">{lead.state || null}</KeyValue>
                    <KeyValue label="Country">{lead.country || null}</KeyValue>
                  </dl>
                </div>

                <div>
                  <h3 className="mb-3 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Qualification</h3>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    <KeyValue label="Status"><StatusBadge status={lead.status} /></KeyValue>
                    <KeyValue label="Rating"><LeadRatingBadge rating={lead.rating} /></KeyValue>
                    <KeyValue label="Lead source">{lead.source || null}</KeyValue>
                    <KeyValue label="Estimated budget">
                      {lead.estimatedBudget !== null && lead.estimatedBudget !== undefined ? formatCurrency(lead.estimatedBudget, currency, { decimals: 0 }) : null}
                    </KeyValue>
                    <KeyValue label="Expected purchase date">{lead.expectedPurchaseDate ? formatDate(lead.expectedPurchaseDate) : null}</KeyValue>
                    <KeyValue label="Owner">
                      {lead.owner ? (
                        <span className="inline-flex items-center gap-2">
                          <Avatar name={personName(lead.owner)} src={lead.owner.avatarUrl} size="xs" />
                          {personName(lead.owner)}
                        </span>
                      ) : (
                        'Unassigned'
                      )}
                    </KeyValue>
                    <KeyValue label="Team">{lead.team?.name || null}</KeyValue>
                    <KeyValue label="Created">
                      {formatDateTime(lead.createdAt)}
                      {lead.createdBy ? ` by ${personName(lead.createdBy)}` : ''}
                    </KeyValue>
                    <KeyValue label="Last updated">{formatDateTime(lead.updatedAt)}</KeyValue>
                  </dl>
                </div>
              </div>
            ) : null}

            {tab === 'timeline' ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">Everything that has happened on this lead, newest first.</p>
                  <div className="flex flex-wrap gap-2">
                    {!deleted ? (
                      <>
                        <Button variant="secondary" size="sm" leftIcon={<Phone className="h-3.5 w-3.5" />} onClick={() => router.push(`/activities?new=1&leadId=${lead.id}&type=CALL`)}>
                          Log activity
                        </Button>
                        <Button variant="secondary" size="sm" leftIcon={<Target className="h-3.5 w-3.5" />} onClick={() => router.push(`/tasks?new=1&leadId=${lead.id}`)}>
                          Add task
                        </Button>
                        <Button variant="secondary" size="sm" leftIcon={<Mail className="h-3.5 w-3.5" />} onClick={() => router.push(`/communications?tab=send&leadId=${lead.id}`)}>
                          Send email
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                <TimelinePanel entity="lead" id={lead.id} />
              </div>
            ) : null}

            {tab === 'notes' ? <NotesPanel entity="lead" id={lead.id} canWrite={!deleted && can('leads.update')} /> : null}

            {tab === 'attachments' ? <AttachmentsPanel entity="lead" id={lead.id} canWrite={!deleted && can('leads.update')} /> : null}
          </div>
        </Card>

        {/* Sidebar */}
        <div className="space-y-5">
          {!deleted ? (
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-[15px] font-bold text-fg">
                    <Sparkles className="h-4 w-4 text-primary" /> Lead score
                  </h3>
                  <p className="mt-0.5 text-[12.5px] text-muted">Calculated from active scoring rules and real engagement.</p>
                </div>
                <div className="text-right">
                  <p className="font-display text-[28px] font-extrabold leading-none text-fg">{lead.score}</p>
                  <p className="mt-1 text-[12px] text-muted">points</p>
                </div>
              </div>
              <div className="mt-3">
                <div className="mb-1.5 flex items-center justify-between text-[12px] text-muted">
                  <span>Warm at {warm}</span>
                  <span>Hot at {hot}</span>
                </div>
                <div className="relative">
                  <Progress value={Math.min(lead.score, Math.max(hot, 1))} max={Math.max(hot, 1)} aria-label="Lead score progress" barClassName={lead.score >= hot ? 'bg-danger' : lead.score >= warm ? 'bg-warning' : 'bg-primary'} />
                </div>
                <p className="mt-2 text-[12.5px] text-fg-2">
                  {nextThreshold !== null ? (
                    <>Current rating: <span className="font-semibold"><LeadRatingBadge rating={lead.rating} /></span>. {Math.max(0, nextThreshold - lead.score)} more point{Math.max(0, nextThreshold - lead.score) === 1 ? '' : 's'} to reach {nextThreshold >= hot ? 'Hot' : 'Warm'}.</>
                  ) : (
                    <>Current rating: <LeadRatingBadge rating={lead.rating} /> — the highest tier.</>
                  )}
                </p>
              </div>

              <div className="mt-4">
                <h4 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Scoring factors</h4>
                {scoreRes.loading && !score ? (
                  <div className="space-y-2">
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-full" />
                  </div>
                ) : scoreRes.error ? (
                  <ErrorBlock message={scoreRes.error} onRetry={scoreRes.refresh} className="!py-4" />
                ) : !score || score.factors.length === 0 ? (
                  <p className="rounded-[10px] bg-surface-2 px-3 py-2.5 text-[12.5px] text-muted">
                    No scoring rules are configured yet. {can('scoring.manage') ? <Link href="/settings?tab=scoring" className="font-semibold text-primary hover:underline">Add scoring rules</Link> : null}
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {score.factors.map((f) => (
                      <li key={f.ruleId} className="flex items-start justify-between gap-3 rounded-[10px] border border-border bg-surface-2/60 px-3 py-2">
                        <div className="flex min-w-0 items-start gap-2">
                          <span className={f.matched ? 'mt-0.5 text-success' : 'mt-0.5 text-muted'}>{f.matched ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <X className="h-3.5 w-3.5" />}</span>
                          <div className="min-w-0">
                            <p className={f.matched ? 'text-[12.5px] font-semibold text-fg' : 'text-[12.5px] text-muted'}>{f.name}</p>
                            <p className="text-[12px] text-muted">{titleCase(f.field)} {OPERATOR_LABELS[f.operator] || f.operator}{f.value ? ` ${f.value}` : ''}</p>
                          </div>
                        </div>
                        <span className={f.matched ? 'shrink-0 text-[12.5px] font-bold text-success' : 'shrink-0 text-[12.5px] font-medium text-muted'}>
                          {f.matched && f.points > 0 ? '+' : ''}{f.points}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {score ? (
                <div className="mt-4">
                  <h4 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Engagement</h4>
                  <dl className="grid grid-cols-2 gap-2">
                    {[
                      ['Emails sent', score.engagement.emailEngagement],
                      ['Interactions', score.engagement.interactions],
                      ['Meetings held', score.engagement.meetings],
                      ['Activities', score.engagement.activityCount],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="rounded-[10px] border border-border bg-surface-2/60 px-3 py-2">
                        <dt className="text-[12px] text-muted">{label}</dt>
                        <dd className="text-[15px] font-bold text-fg">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}
            </Card>
          ) : null}

          <SectionCard title="Tags &amp; custom fields">
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Tags</p>
                <TagList tags={lead.tags} />
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Custom fields</p>
                <CustomFieldsView module="LEAD" values={lead.customFields} />
              </div>
            </div>
          </SectionCard>

          {lead.convertedDeal ? (
            <SectionCard title="Converted deal">
              <div className="space-y-2.5">
                <p className="text-sm font-semibold text-fg">{lead.convertedDeal.name}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="primary">{formatCurrency(lead.convertedDeal.value, lead.convertedDeal.currency)}</Badge>
                  {lead.convertedDeal.stage ? <Badge color={lead.convertedDeal.stage.color}>{lead.convertedDeal.stage.name}</Badge> : null}
                </div>
                <Link href={`/deals/${lead.convertedDeal.id}`} className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline">
                  Open deal <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </SectionCard>
          ) : null}
        </div>
      </div>

      <LeadFormModal open={editOpen} onClose={() => setEditOpen(false)} lead={lead} onSaved={() => { refresh(); scoreRes.refresh(); }} />
      {canConvert ? <ConvertModal open={convertOpen} onClose={() => setConvertOpen(false)} lead={lead} onConverted={(res) => { setConvertedLinks({ contactId: res.contactId ?? null, companyId: res.companyId ?? null, dealId: res.dealId ?? null }); refresh(); scoreRes.refresh(); }} /> : null}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={removeLead}
        loading={busy}
        title="Delete this lead?"
        message={
          <>
            <span className="font-semibold text-fg">{lead.firstName} {lead.lastName} ({lead.leadNumber})</span> will be moved to deleted. You can restore it later from the Deleted view on the leads page.
          </>
        }
        confirmLabel="Delete lead"
      />
    </div>
  );
}
