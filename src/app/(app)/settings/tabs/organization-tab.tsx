'use client';

import * as React from 'react';
import { toast } from 'sonner';
import {
  Building2,
  CalendarDays,
  Clock,
  Coins,
  Globe,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, Field, Input, Select, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api } from '@/lib/client/api';
import { CURRENCIES, DATE_FORMATS, TIMEZONES } from '@/lib/constants';
import { useApi } from '@/lib/client/hooks';
import type { SettingsTabProps } from '../settings-client';
import { Panel, UsageStat } from './shared';

interface OrgRecord {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  industry: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  currency: string;
  timezone: string;
  dateFormat: string;
  fiscalYearStart: number;
  scoringWarmThreshold: number;
  scoringHotThreshold: number;
  isDemo?: boolean;
}

interface OrgUsage {
  members: number;
  activeMembers: number;
  leads: number;
  contacts: number;
  companies: number;
  deals: number;
  pipelines: number;
  customFields: number;
}

interface OrgResponse {
  organization: OrgRecord;
  usage: OrgUsage;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const INDUSTRY_SUGGESTIONS = [
  'Software & SaaS',
  'Information Technology',
  'Financial Services',
  'Healthcare',
  'Manufacturing',
  'Retail & E-commerce',
  'Professional Services',
  'Telecommunications',
  'Education',
  'Real Estate',
  'Logistics',
  'Media & Entertainment',
];

interface FormState {
  name: string;
  logoUrl: string;
  email: string;
  phone: string;
  website: string;
  industry: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  currency: string;
  timezone: string;
  dateFormat: string;
  fiscalYearStart: string;
  scoringWarmThreshold: string;
  scoringHotThreshold: string;
}

function fromOrg(org: OrgRecord): FormState {
  return {
    name: org.name ?? '',
    logoUrl: org.logoUrl ?? '',
    email: org.email ?? '',
    phone: org.phone ?? '',
    website: org.website ?? '',
    industry: org.industry ?? '',
    addressLine1: org.addressLine1 ?? '',
    addressLine2: org.addressLine2 ?? '',
    city: org.city ?? '',
    state: org.state ?? '',
    country: org.country ?? '',
    postalCode: org.postalCode ?? '',
    currency: org.currency ?? 'USD',
    timezone: org.timezone ?? 'UTC',
    dateFormat: org.dateFormat ?? 'MMM d, yyyy',
    fiscalYearStart: String(org.fiscalYearStart ?? 1),
    scoringWarmThreshold: String(org.scoringWarmThreshold ?? 30),
    scoringHotThreshold: String(org.scoringHotThreshold ?? 60),
  };
}

export default function OrganizationTab({ onNavigate }: SettingsTabProps) {
  const { can, refreshMe } = useAuth();
  const orgRes = useApi<OrgResponse>('/organization');
  const org = orgRes.data?.organization;
  const usage = orgRes.data?.usage;
  const canEdit = can('settings.update');

  const [form, setForm] = React.useState<FormState | null>(null);
  const [baseline, setBaseline] = React.useState<string>('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!org) return;
    const next = fromOrg(org);
    setForm(next);
    setBaseline(JSON.stringify(next));
  }, [org?.id, org?.name, org?.currency, org?.timezone, org?.dateFormat, org?.fiscalYearStart, org?.scoringWarmThreshold, org?.scoringHotThreshold]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setErrors((e) => (e[key as string] ? { ...e, [key as string]: '' } : e));
  };

  const dirty = Boolean(form) && JSON.stringify(form) !== baseline;

  const currencyOptions = React.useMemo(() => {
    const list = [...CURRENCIES];
    if (form && !list.some((c) => c.code === form.currency)) list.push({ code: form.currency, label: form.currency, symbol: form.currency });
    return list;
  }, [form]);

  const formTimezone = form?.timezone;
  const timezoneOptions = React.useMemo(() => {
    const set = new Set<string>(TIMEZONES as readonly string[]);
    if (formTimezone) set.add(formTimezone);
    return Array.from(set);
  }, [formTimezone]);

  const dateFormatOptions = React.useMemo(() => {
    const list = [...DATE_FORMATS];
    if (form && !list.some((d) => d.value === form.dateFormat)) list.push({ value: form.dateFormat, label: form.dateFormat });
    return list;
  }, [form]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setFormError(null);
    setErrors({});
    const warm = Number(form.scoringWarmThreshold);
    const hot = Number(form.scoringHotThreshold);
    if (!Number.isFinite(warm) || !Number.isFinite(hot)) {
      setErrors({ scoringWarmThreshold: 'Enter whole numbers for the thresholds.', scoringHotThreshold: 'Enter whole numbers for the thresholds.' });
      setFormError('Scoring thresholds must be numbers.');
      return;
    }
    if (warm >= hot) {
      setErrors({ scoringHotThreshold: 'Must be greater than the Warm threshold.' });
      setFormError('The Hot threshold must be greater than the Warm threshold.');
      return;
    }
    setSaving(true);
    try {
      await api('/organization', {
        method: 'PATCH',
        body: {
          name: form.name.trim(),
          logoUrl: form.logoUrl.trim() || null,
          email: form.email.trim() || null,
          phone: form.phone.trim() || null,
          website: form.website.trim() || null,
          industry: form.industry.trim() || null,
          addressLine1: form.addressLine1.trim() || null,
          addressLine2: form.addressLine2.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          country: form.country.trim() || null,
          postalCode: form.postalCode.trim() || null,
          currency: form.currency,
          timezone: form.timezone,
          dateFormat: form.dateFormat,
          fiscalYearStart: Number(form.fiscalYearStart),
          scoringWarmThreshold: warm,
          scoringHotThreshold: hot,
        },
      });
      toast.success('Organization settings saved.');
      setBaseline(JSON.stringify(form));
      orgRes.refresh();
      void refreshMe();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save organization settings.');
    } finally {
      setSaving(false);
    }
  };

  if (orgRes.loading && !orgRes.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-[420px] w-full rounded-[16px]" />
        <Skeleton className="h-[160px] w-full rounded-[16px]" />
      </div>
    );
  }
  if (orgRes.error && !orgRes.data) {
    return (
      <Card>
        <ErrorBlock message={orgRes.error} onRetry={orgRes.refresh} />
      </Card>
    );
  }
  if (!form || !org) return null;

  return (
    <div className="space-y-4">
      {/* Usage */}
      {usage ? (
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-bold text-fg">Workspace usage</h3>
              <p className="mt-0.5 text-[12.5px] text-muted">Live record counts for {org.name}. Deleted records are excluded.</p>
            </div>
            <Badge tone="muted">Plan: self-hosted</Badge>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <UsageStat label="Leads" value={usage.leads} />
            <UsageStat label="Contacts" value={usage.contacts} />
            <UsageStat label="Companies" value={usage.companies} />
            <UsageStat label="Deals" value={usage.deals} />
            <UsageStat label="Members" value={`${usage.activeMembers} / ${usage.members}`} />
            <UsageStat label="Pipelines" value={usage.pipelines} />
            <UsageStat label="Custom fields" value={usage.customFields} />
            <UsageStat label="Workspace slug" value={<span className="text-[13px]">{org.slug}</span>} />
          </div>
        </Card>
      ) : null}

      <form onSubmit={save} noValidate className="space-y-4">
        <FormError message={formError} />

        <Panel
          icon={<Building2 className="h-4 w-4" />}
          title="Company profile"
          description="Shown on quotes, PDF documents, emails and throughout the workspace."
        >
          <FormGrid>
            <Field label="Organization name" htmlFor="org-name" required error={errors.name}>
              <Input id="org-name" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} disabled={!canEdit} />
            </Field>
            <Field label="Industry" htmlFor="org-industry" error={errors.industry} hint="Pick a suggestion or type your own.">
              <Input id="org-industry" list="org-industry-list" value={form.industry} onChange={(e) => set('industry', e.target.value)} maxLength={80} disabled={!canEdit} placeholder="e.g. Software & SaaS" />
              <datalist id="org-industry-list">
                {INDUSTRY_SUGGESTIONS.map((i) => (
                  <option key={i} value={i} />
                ))}
              </datalist>
            </Field>
            <Field label="Billing / contact email" htmlFor="org-email" error={errors.email}>
              <Input id="org-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} disabled={!canEdit} placeholder="billing@company.com" />
            </Field>
            <Field label="Phone" htmlFor="org-phone" error={errors.phone}>
              <Input id="org-phone" type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} maxLength={40} disabled={!canEdit} placeholder="+1 (555) 010-2030" />
            </Field>
            <Field label="Website" htmlFor="org-website" error={errors.website} className="sm:col-span-2">
              <Input id="org-website" value={form.website} onChange={(e) => set('website', e.target.value)} maxLength={200} disabled={!canEdit} placeholder="https://company.com" />
            </Field>

            <div className="sm:col-span-2">
              <div className="mb-2 flex items-center gap-2 border-b border-border pb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                <ImageIcon className="h-3.5 w-3.5" /> Logo
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[14px] border border-border bg-surface-2">
                  {form.logoUrl.trim() ? (
                    <img src={form.logoUrl.trim()} alt="Organization logo preview" className="h-full w-full object-contain" />
                  ) : (
                    <Avatar name={form.name || 'Org'} size="md" />
                  )}
                </span>
                <div className="min-w-[220px] flex-1">
                  <Field label="Logo image URL" htmlFor="org-logo" error={errors.logoUrl} hint="Paste a public https image link or a small data URI (PNG, JPG, SVG, WebP).">
                    <Input id="org-logo" value={form.logoUrl} onChange={(e) => set('logoUrl', e.target.value)} disabled={!canEdit} placeholder="https://company.com/logo.png" />
                  </Field>
                </div>
                {form.logoUrl && canEdit ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => set('logoUrl', '')}>
                    Remove logo
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="sm:col-span-2">
              <div className="mb-2 flex items-center gap-2 border-b border-border pb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
                <MapPin className="h-3.5 w-3.5" /> Business address
              </div>
            </div>
            <Field label="Address line 1" htmlFor="org-addr1" error={errors.addressLine1}>
              <Input id="org-addr1" value={form.addressLine1} onChange={(e) => set('addressLine1', e.target.value)} maxLength={200} disabled={!canEdit} />
            </Field>
            <Field label="Address line 2" htmlFor="org-addr2" error={errors.addressLine2}>
              <Input id="org-addr2" value={form.addressLine2} onChange={(e) => set('addressLine2', e.target.value)} maxLength={200} disabled={!canEdit} />
            </Field>
            <Field label="City" htmlFor="org-city" error={errors.city}>
              <Input id="org-city" value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={100} disabled={!canEdit} />
            </Field>
            <Field label="State / Province" htmlFor="org-state" error={errors.state}>
              <Input id="org-state" value={form.state} onChange={(e) => set('state', e.target.value)} maxLength={100} disabled={!canEdit} />
            </Field>
            <Field label="Postal code" htmlFor="org-postal" error={errors.postalCode}>
              <Input id="org-postal" value={form.postalCode} onChange={(e) => set('postalCode', e.target.value)} maxLength={30} disabled={!canEdit} />
            </Field>
            <Field label="Country" htmlFor="org-country" error={errors.country}>
              <Input id="org-country" value={form.country} onChange={(e) => set('country', e.target.value)} maxLength={100} disabled={!canEdit} />
            </Field>
          </FormGrid>
        </Panel>

        <Panel
          icon={<Coins className="h-4 w-4" />}
          title="Localization & finance"
          description="Currency is used for deal values, quotes, targets and reports. Timezone and date formats affect how dates are displayed and reminders scheduled."
        >
          <FormGrid>
            <Field label="Currency" htmlFor="org-currency" error={errors.currency} hint="Applies to every money value across the workspace.">
              <Select id="org-currency" value={form.currency} onChange={(e) => set('currency', e.target.value)} disabled={!canEdit}>
                {currencyOptions.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Timezone" htmlFor="org-tz" error={errors.timezone} hint="Default timezone for the workspace and scheduled jobs.">
              <Select id="org-tz" value={form.timezone} onChange={(e) => set('timezone', e.target.value)} disabled={!canEdit}>
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date format" htmlFor="org-datefmt" error={errors.dateFormat} hint="Example shown on the right.">
              <Select id="org-datefmt" value={form.dateFormat} onChange={(e) => set('dateFormat', e.target.value)} disabled={!canEdit}>
                {dateFormatOptions.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.value} — {d.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fiscal year starts" htmlFor="org-fy" error={errors.fiscalYearStart} hint="Used by fiscal-period reports.">
              <Select id="org-fy" value={form.fiscalYearStart} onChange={(e) => set('fiscalYearStart', e.target.value)} disabled={!canEdit}>
                {MONTHS.map((m, i) => (
                  <option key={m} value={String(i + 1)}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
          </FormGrid>
        </Panel>

        <Panel
          icon={<Sparkles className="h-4 w-4" />}
          title="Lead scoring thresholds"
          description="Lead scores are calculated from your scoring rules. Leads at or above the Hot threshold are rated Hot, and at or above the Warm threshold are rated Warm."
          actions={
            <Button type="button" variant="ghost" size="sm" leftIcon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => onNavigate('scoring')}>
              Manage scoring rules
            </Button>
          }
        >
          <FormGrid>
            <Field label="Warm lead threshold" htmlFor="org-warm" error={errors.scoringWarmThreshold} hint="Minimum score to be rated Warm.">
              <Input id="org-warm" type="number" min={0} step={1} value={form.scoringWarmThreshold} onChange={(e) => set('scoringWarmThreshold', e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label="Hot lead threshold" htmlFor="org-hot" error={errors.scoringHotThreshold} hint="Minimum score to be rated Hot — must be higher than Warm.">
              <Input id="org-hot" type="number" min={1} step={1} value={form.scoringHotThreshold} onChange={(e) => set('scoringHotThreshold', e.target.value)} disabled={!canEdit} />
            </Field>
          </FormGrid>
          <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-muted">
            <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Changing thresholds re-rates leads the next time their score is recalculated. Use <span className="font-semibold text-fg-2">Recompute all scores</span> on the Lead scoring tab to apply them immediately.
          </p>
        </Panel>

        {canEdit ? (
          <div className="sticky bottom-3 z-[2] flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
            <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
              {dirty ? (
                <span className="font-semibold text-warning">You have unsaved changes.</span>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5" /> All changes are saved.
                </>
              )}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                disabled={!dirty || saving}
                onClick={() => {
                  if (!org) return;
                  setForm(fromOrg(org));
                  setBaseline(JSON.stringify(fromOrg(org)));
                  setErrors({});
                  setFormError(null);
                }}
              >
                Discard
              </Button>
              <Button type="submit" leftIcon={<Save className="h-4 w-4" />} loading={saving} disabled={!dirty}>
                Save organization
              </Button>
            </div>
          </div>
        ) : (
          <p className="flex items-center justify-between gap-2 rounded-[12px] border border-border bg-surface-2/60 px-3.5 py-2.5 text-[12.5px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5" /> You can view organization settings but need the <span className="font-semibold text-fg-2">settings.update</span> permission to change them.
            </span>
          </p>
        )}
      </form>
    </div>
  );
}
