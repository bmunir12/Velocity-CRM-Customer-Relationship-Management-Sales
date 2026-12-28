'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { TagInput, useDirectory } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import {
  CustomFieldInputs,
  FormError,
  FormGrid,
  OwnerSelect,
  cleanCustomFields,
  useCustomFields,
  useLookups,
  useRecordOptions,
  type CustomFieldValues,
  type LookupGroups,
  type Option,
} from '@/components/app/form';
import { api, ApiClientError, errorMessage } from '@/lib/client/api';
import { dateInputValue } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import {
  COMPANY_SIZES,
  DEAL_TYPES,
  INDUSTRIES,
  LEAD_RATINGS,
  LEAD_RATING_LABELS,
  LEAD_SOURCES,
  LEAD_STATUSES,
  PRIORITIES,
  PRIORITY_LABELS,
} from '@/lib/constants';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function applyApiError(err: unknown, setErrors: (e: Record<string, string>) => void, setFormError: (m: string | null) => void, fallback: string) {
  if (err instanceof ApiClientError) {
    setErrors(err.errors ?? {});
    setFormError(err.errors && Object.keys(err.errors).length > 0 && err.errors._form ? err.errors._form : err.message);
  } else {
    setFormError(errorMessage(err) || fallback);
  }
}

function lookupOptions(groups: LookupGroups | null, key: keyof LookupGroups, fallback: readonly string[]): Option[] {
  const list = groups?.[key] ?? [];
  if (list.length > 0) return list.map((l) => ({ value: l.name, label: l.name }));
  return fallback.map((v) => ({ value: v, label: v }));
}

function useTagSuggestions() {
  const { data } = useApi<Array<{ id: string; name: string }>>('/tags');
  return React.useMemo(() => (data ?? []).map((t) => t.name), [data]);
}

function initialCustomFields(record?: { customFields?: Record<string, any> | null } | null): CustomFieldValues {
  return { ...(record?.customFields ?? {}) };
}

function tagNames(record?: { tags?: Array<{ name: string }> | null } | null): string[] {
  return (record?.tags ?? []).map((t) => t.name);
}

function FormFooter({ onClose, saving, formId, label }: { onClose: () => void; saving: boolean; formId: string; label: string }) {
  return (
    <>
      <Button variant="secondary" onClick={onClose} disabled={saving}>
        Cancel
      </Button>
      <Button type="submit" form={formId} loading={saving}>
        {label}
      </Button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Lead form
// ---------------------------------------------------------------------------

export interface LeadFormRecord {
  id: string;
  leadNumber?: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  companyName?: string | null;
  jobTitle?: string | null;
  website?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  industry?: string | null;
  source?: string | null;
  status?: string;
  rating?: string;
  ownerId?: string | null;
  teamId?: string | null;
  estimatedBudget?: number | null;
  expectedPurchaseDate?: string | null;
  description?: string | null;
  tags?: Array<{ id: string; name: string; color: string }>;
  customFields?: Record<string, any>;
}

const LEAD_FORM_ID = 'lead-form';

export function LeadFormModal({
  open,
  onClose,
  lead,
  onSaved,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  lead?: LeadFormRecord | null;
  onSaved: (lead: any) => void;
  defaults?: Partial<Record<string, any>>;
}) {
  const editing = Boolean(lead?.id);
  const { members, teams } = useDirectory();
  const lookups = useLookups();
  const tagSuggestions = useTagSuggestions();
  const customFields = useCustomFields('LEAD');
  const [values, setValues] = React.useState<Record<string, any>>({});
  const [tags, setTags] = React.useState<string[]>([]);
  const [cf, setCf] = React.useState<CustomFieldValues>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (lead?.id) {
      setValues({
        firstName: lead.firstName ?? '',
        lastName: lead.lastName ?? '',
        email: lead.email ?? '',
        phone: lead.phone ?? '',
        mobile: lead.mobile ?? '',
        companyName: lead.companyName ?? '',
        jobTitle: lead.jobTitle ?? '',
        website: lead.website ?? '',
        address: lead.address ?? '',
        city: lead.city ?? '',
        state: lead.state ?? '',
        country: lead.country ?? '',
        industry: lead.industry ?? '',
        source: lead.source ?? '',
        status: lead.status ?? LEAD_STATUSES[0],
        rating: lead.rating ?? 'COLD',
        ownerId: lead.ownerId ?? '',
        teamId: lead.teamId ?? '',
        estimatedBudget: lead.estimatedBudget ?? '',
        expectedPurchaseDate: dateInputValue(lead.expectedPurchaseDate),
        description: lead.description ?? '',
      });
      setTags(tagNames(lead));
      setCf(initialCustomFields(lead));
    } else {
      setValues({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        mobile: '',
        companyName: '',
        jobTitle: '',
        website: '',
        address: '',
        city: '',
        state: '',
        country: '',
        industry: '',
        source: '',
        status: (defaults?.status as string) ?? LEAD_STATUSES[0],
        rating: 'COLD',
        ownerId: (defaults?.ownerId as string) ?? '',
        teamId: '',
        estimatedBudget: '',
        expectedPurchaseDate: '',
        description: '',
      });
      setTags([]);
      setCf(customFields.length ? Object.fromEntries(customFields.filter((f) => f.defaultValue).map((f) => [f.name, f.defaultValue as string])) : {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lead]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload: Record<string, any> = {
      firstName: values.firstName,
      lastName: values.lastName,
      email: values.email || null,
      phone: values.phone || null,
      mobile: values.mobile || null,
      companyName: values.companyName || null,
      jobTitle: values.jobTitle || null,
      website: values.website || null,
      address: values.address || null,
      city: values.city || null,
      state: values.state || null,
      country: values.country || null,
      industry: values.industry || null,
      source: values.source || null,
      status: values.status || LEAD_STATUSES[0],
      rating: values.rating || 'COLD',
      ownerId: values.ownerId || null,
      teamId: values.teamId || null,
      estimatedBudget: values.estimatedBudget === '' || values.estimatedBudget === null ? null : Number(values.estimatedBudget),
      expectedPurchaseDate: values.expectedPurchaseDate || null,
      description: values.description || null,
      tags,
      customFields: cleanCustomFields(cf),
    };
    try {
      const saved = editing ? await api(`/leads/${lead!.id}`, { method: 'PATCH', body: payload }) : await api('/leads', { method: 'POST', body: payload });
      toast.success(editing ? 'Lead updated.' : `Lead ${(saved as any)?.leadNumber ? `${(saved as any).leadNumber} ` : ''}created.`);
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save lead.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit lead${lead?.leadNumber ? ` · ${lead.leadNumber}` : ''}` : 'New lead'}
      description={editing ? 'Update contact details, qualification and ownership.' : 'Capture a new prospect — the lead score is calculated automatically from your scoring rules.'}
      footer={<FormFooter onClose={onClose} saving={saving} formId={LEAD_FORM_ID} label={editing ? 'Save changes' : 'Create lead'} />}
    >
      <form id={LEAD_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-5">
          <div>
            <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Contact information</h3>
            <FormGrid>
              <Field label="First name" htmlFor="lead-firstName" required error={errors.firstName}>
                <Input id="lead-firstName" value={values.firstName ?? ''} onChange={(e) => set('firstName', e.target.value)} autoComplete="off" required maxLength={80} />
              </Field>
              <Field label="Last name" htmlFor="lead-lastName" required error={errors.lastName}>
                <Input id="lead-lastName" value={values.lastName ?? ''} onChange={(e) => set('lastName', e.target.value)} autoComplete="off" required maxLength={80} />
              </Field>
              <Field label="Email" htmlFor="lead-email" error={errors.email}>
                <Input id="lead-email" type="email" value={values.email ?? ''} onChange={(e) => set('email', e.target.value)} />
              </Field>
              <Field label="Phone" htmlFor="lead-phone" error={errors.phone}>
                <Input id="lead-phone" type="tel" value={values.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
              </Field>
              <Field label="Mobile" htmlFor="lead-mobile" error={errors.mobile}>
                <Input id="lead-mobile" type="tel" value={values.mobile ?? ''} onChange={(e) => set('mobile', e.target.value)} />
              </Field>
              <Field label="Job title" htmlFor="lead-jobTitle" error={errors.jobTitle}>
                <Input id="lead-jobTitle" value={values.jobTitle ?? ''} onChange={(e) => set('jobTitle', e.target.value)} />
              </Field>
            </FormGrid>
          </div>

          <div>
            <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Company</h3>
            <FormGrid>
              <Field label="Company name" htmlFor="lead-companyName" error={errors.companyName}>
                <Input id="lead-companyName" value={values.companyName ?? ''} onChange={(e) => set('companyName', e.target.value)} />
              </Field>
              <Field label="Website" htmlFor="lead-website" error={errors.website}>
                <Input id="lead-website" value={values.website ?? ''} onChange={(e) => set('website', e.target.value)} placeholder="https://" />
              </Field>
              <Field label="Industry" htmlFor="lead-industry" error={errors.industry}>
                <Select id="lead-industry" value={values.industry ?? ''} onChange={(e) => set('industry', e.target.value)}>
                  <option value="">Select industry…</option>
                  {lookupOptions(lookups, 'INDUSTRY', INDUSTRIES).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Lead source" htmlFor="lead-source" error={errors.source}>
                <Select id="lead-source" value={values.source ?? ''} onChange={(e) => set('source', e.target.value)}>
                  <option value="">Select source…</option>
                  {lookupOptions(lookups, 'LEAD_SOURCE', LEAD_SOURCES).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Address" htmlFor="lead-address" error={errors.address} className="sm:col-span-2">
                <Input id="lead-address" value={values.address ?? ''} onChange={(e) => set('address', e.target.value)} />
              </Field>
              <Field label="City" htmlFor="lead-city" error={errors.city}>
                <Input id="lead-city" value={values.city ?? ''} onChange={(e) => set('city', e.target.value)} />
              </Field>
              <Field label="State / Province" htmlFor="lead-state" error={errors.state}>
                <Input id="lead-state" value={values.state ?? ''} onChange={(e) => set('state', e.target.value)} />
              </Field>
              <Field label="Country" htmlFor="lead-country" error={errors.country}>
                <Input id="lead-country" value={values.country ?? ''} onChange={(e) => set('country', e.target.value)} />
              </Field>
            </FormGrid>
          </div>

          <div>
            <h3 className="mb-2.5 border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Qualification &amp; ownership</h3>
            <FormGrid>
              <Field label="Status" htmlFor="lead-status" error={errors.status}>
                <Select id="lead-status" value={values.status ?? LEAD_STATUSES[0]} onChange={(e) => set('status', e.target.value)}>
                  {lookupOptions(lookups, 'LEAD_STATUS', LEAD_STATUSES).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Rating" htmlFor="lead-rating" error={errors.rating}>
                <Select id="lead-rating" value={values.rating ?? 'COLD'} onChange={(e) => set('rating', e.target.value)}>
                  {LEAD_RATINGS.map((r) => (
                    <option key={r} value={r}>
                      {LEAD_RATING_LABELS[r]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Owner" htmlFor="lead-ownerId" error={errors.ownerId}>
                <OwnerSelect id="lead-ownerId" value={values.ownerId} onChange={(v) => set('ownerId', v ?? '')} members={members} />
              </Field>
              <Field label="Team" htmlFor="lead-teamId" error={errors.teamId}>
                <Select id="lead-teamId" value={values.teamId ?? ''} onChange={(e) => set('teamId', e.target.value)}>
                  <option value="">No team</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Estimated budget" htmlFor="lead-estimatedBudget" error={errors.estimatedBudget}>
                <Input id="lead-estimatedBudget" type="number" min={0} step="any" value={values.estimatedBudget ?? ''} onChange={(e) => set('estimatedBudget', e.target.value)} />
              </Field>
              <Field label="Expected purchase date" htmlFor="lead-expectedPurchaseDate" error={errors.expectedPurchaseDate}>
                <Input id="lead-expectedPurchaseDate" type="date" value={values.expectedPurchaseDate ?? ''} onChange={(e) => set('expectedPurchaseDate', e.target.value)} />
              </Field>
              <Field label="Description" htmlFor="lead-description" error={errors.description} className="sm:col-span-2">
                <Textarea id="lead-description" rows={3} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="Notes about their needs, timeline and decision process…" />
              </Field>
              <Field label="Tags" htmlFor="lead-tags" error={errors.tags} className="sm:col-span-2">
                <TagInput id="lead-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
              </Field>
            </FormGrid>
          </div>

          <CustomFieldInputs module="LEAD" values={cf} onChange={setCf} />
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Contact form
// ---------------------------------------------------------------------------

export interface ContactFormRecord {
  id: string;
  contactNumber?: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  secondaryEmail?: string | null;
  phone?: string | null;
  mobile?: string | null;
  jobTitle?: string | null;
  department?: string | null;
  companyId?: string | null;
  ownerId?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  linkedin?: string | null;
  website?: string | null;
  description?: string | null;
  tags?: Array<{ id: string; name: string; color: string }>;
  customFields?: Record<string, any>;
}

const CONTACT_FORM_ID = 'contact-form';

export function ContactFormModal({
  open,
  onClose,
  contact,
  onSaved,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  contact?: ContactFormRecord | null;
  onSaved: (contact: any) => void;
  defaults?: Partial<Record<string, any>>;
}) {
  const editing = Boolean(contact?.id);
  const { members } = useDirectory();
  const tagSuggestions = useTagSuggestions();
  const customFields = useCustomFields('CONTACT');
  const companies = useRecordOptions('/companies', (r) => ({ value: r.id, label: r.name }), open);
  const [values, setValues] = React.useState<Record<string, any>>({});
  const [tags, setTags] = React.useState<string[]>([]);
  const [cf, setCf] = React.useState<CustomFieldValues>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (contact?.id) {
      setValues({
        firstName: contact.firstName ?? '',
        lastName: contact.lastName ?? '',
        email: contact.email ?? '',
        secondaryEmail: contact.secondaryEmail ?? '',
        phone: contact.phone ?? '',
        mobile: contact.mobile ?? '',
        jobTitle: contact.jobTitle ?? '',
        department: contact.department ?? '',
        companyId: contact.companyId ?? '',
        ownerId: contact.ownerId ?? '',
        address: contact.address ?? '',
        city: contact.city ?? '',
        state: contact.state ?? '',
        country: contact.country ?? '',
        linkedin: contact.linkedin ?? '',
        website: contact.website ?? '',
        description: contact.description ?? '',
      });
      setTags(tagNames(contact));
      setCf(initialCustomFields(contact));
    } else {
      setValues({
        firstName: '',
        lastName: '',
        email: '',
        secondaryEmail: '',
        phone: '',
        mobile: '',
        jobTitle: '',
        department: '',
        companyId: (defaults?.companyId as string) ?? '',
        ownerId: (defaults?.ownerId as string) ?? '',
        address: '',
        city: '',
        state: '',
        country: '',
        linkedin: '',
        website: '',
        description: '',
      });
      setTags([]);
      setCf(customFields.length ? Object.fromEntries(customFields.filter((f) => f.defaultValue).map((f) => [f.name, f.defaultValue as string])) : {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contact]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload: Record<string, any> = {
      firstName: values.firstName,
      lastName: values.lastName,
      email: values.email || null,
      secondaryEmail: values.secondaryEmail || null,
      phone: values.phone || null,
      mobile: values.mobile || null,
      jobTitle: values.jobTitle || null,
      department: values.department || null,
      companyId: values.companyId || null,
      ownerId: values.ownerId || null,
      address: values.address || null,
      city: values.city || null,
      state: values.state || null,
      country: values.country || null,
      linkedin: values.linkedin || null,
      website: values.website || null,
      description: values.description || null,
      tags,
      customFields: cleanCustomFields(cf),
    };
    try {
      const saved = editing ? await api(`/contacts/${contact!.id}`, { method: 'PATCH', body: payload }) : await api('/contacts', { method: 'POST', body: payload });
      toast.success(editing ? 'Contact updated.' : 'Contact created.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save contact.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit contact${contact?.contactNumber ? ` · ${contact.contactNumber}` : ''}` : 'New contact'}
      description="People you do business with — link them to a company to keep the account timeline in one place."
      footer={<FormFooter onClose={onClose} saving={saving} formId={CONTACT_FORM_ID} label={editing ? 'Save changes' : 'Create contact'} />}
    >
      <form id={CONTACT_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-5">
          <FormGrid>
            <Field label="First name" htmlFor="contact-firstName" required error={errors.firstName}>
              <Input id="contact-firstName" value={values.firstName ?? ''} onChange={(e) => set('firstName', e.target.value)} required maxLength={80} />
            </Field>
            <Field label="Last name" htmlFor="contact-lastName" required error={errors.lastName}>
              <Input id="contact-lastName" value={values.lastName ?? ''} onChange={(e) => set('lastName', e.target.value)} required maxLength={80} />
            </Field>
            <Field label="Email" htmlFor="contact-email" error={errors.email}>
              <Input id="contact-email" type="email" value={values.email ?? ''} onChange={(e) => set('email', e.target.value)} />
            </Field>
            <Field label="Secondary email" htmlFor="contact-secondaryEmail" error={errors.secondaryEmail}>
              <Input id="contact-secondaryEmail" type="email" value={values.secondaryEmail ?? ''} onChange={(e) => set('secondaryEmail', e.target.value)} />
            </Field>
            <Field label="Phone" htmlFor="contact-phone" error={errors.phone}>
              <Input id="contact-phone" type="tel" value={values.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field label="Mobile" htmlFor="contact-mobile" error={errors.mobile}>
              <Input id="contact-mobile" type="tel" value={values.mobile ?? ''} onChange={(e) => set('mobile', e.target.value)} />
            </Field>
            <Field label="Job title" htmlFor="contact-jobTitle" error={errors.jobTitle}>
              <Input id="contact-jobTitle" value={values.jobTitle ?? ''} onChange={(e) => set('jobTitle', e.target.value)} />
            </Field>
            <Field label="Department" htmlFor="contact-department" error={errors.department}>
              <Input id="contact-department" value={values.department ?? ''} onChange={(e) => set('department', e.target.value)} />
            </Field>
            <Field label="Company" htmlFor="contact-companyId" error={errors.companyId}>
              <Select id="contact-companyId" value={values.companyId ?? ''} onChange={(e) => set('companyId', e.target.value)}>
                <option value="">No company</option>
                {companies.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Owner" htmlFor="contact-ownerId" error={errors.ownerId}>
              <OwnerSelect id="contact-ownerId" value={values.ownerId} onChange={(v) => set('ownerId', v ?? '')} members={members} />
            </Field>
            <Field label="LinkedIn" htmlFor="contact-linkedin" error={errors.linkedin}>
              <Input id="contact-linkedin" value={values.linkedin ?? ''} onChange={(e) => set('linkedin', e.target.value)} placeholder="https://linkedin.com/in/…" />
            </Field>
            <Field label="Website" htmlFor="contact-website" error={errors.website}>
              <Input id="contact-website" value={values.website ?? ''} onChange={(e) => set('website', e.target.value)} placeholder="https://" />
            </Field>
            <Field label="Address" htmlFor="contact-address" error={errors.address} className="sm:col-span-2">
              <Input id="contact-address" value={values.address ?? ''} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="City" htmlFor="contact-city" error={errors.city}>
              <Input id="contact-city" value={values.city ?? ''} onChange={(e) => set('city', e.target.value)} />
            </Field>
            <Field label="State / Province" htmlFor="contact-state" error={errors.state}>
              <Input id="contact-state" value={values.state ?? ''} onChange={(e) => set('state', e.target.value)} />
            </Field>
            <Field label="Country" htmlFor="contact-country" error={errors.country}>
              <Input id="contact-country" value={values.country ?? ''} onChange={(e) => set('country', e.target.value)} />
            </Field>
            <Field label="Tags" htmlFor="contact-tags" error={errors.tags}>
              <TagInput id="contact-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
            </Field>
            <Field label="Description" htmlFor="contact-description" error={errors.description} className="sm:col-span-2">
              <Textarea id="contact-description" rows={3} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} />
            </Field>
          </FormGrid>
          <CustomFieldInputs module="CONTACT" values={cf} onChange={setCf} />
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Company form
// ---------------------------------------------------------------------------

export interface CompanyFormRecord {
  id: string;
  companyNumber?: string;
  name: string;
  website?: string | null;
  industry?: string | null;
  size?: string | null;
  annualRevenue?: number | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  taxNumber?: string | null;
  ownerId?: string | null;
  description?: string | null;
  tags?: Array<{ id: string; name: string; color: string }>;
  customFields?: Record<string, any>;
}

const COMPANY_FORM_ID = 'company-form';

export function CompanyFormModal({
  open,
  onClose,
  company,
  onSaved,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  company?: CompanyFormRecord | null;
  onSaved: (company: any) => void;
  defaults?: Partial<Record<string, any>>;
}) {
  const editing = Boolean(company?.id);
  const { members } = useDirectory();
  const lookups = useLookups();
  const tagSuggestions = useTagSuggestions();
  const customFields = useCustomFields('COMPANY');
  const [values, setValues] = React.useState<Record<string, any>>({});
  const [tags, setTags] = React.useState<string[]>([]);
  const [cf, setCf] = React.useState<CustomFieldValues>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (company?.id) {
      setValues({
        name: company.name ?? '',
        website: company.website ?? '',
        industry: company.industry ?? '',
        size: company.size ?? '',
        annualRevenue: company.annualRevenue ?? '',
        phone: company.phone ?? '',
        email: company.email ?? '',
        address: company.address ?? '',
        city: company.city ?? '',
        state: company.state ?? '',
        country: company.country ?? '',
        taxNumber: company.taxNumber ?? '',
        ownerId: company.ownerId ?? '',
        description: company.description ?? '',
      });
      setTags(tagNames(company));
      setCf(initialCustomFields(company));
    } else {
      setValues({
        name: (defaults?.name as string) ?? '',
        website: '',
        industry: '',
        size: '',
        annualRevenue: '',
        phone: '',
        email: '',
        address: '',
        city: '',
        state: '',
        country: '',
        taxNumber: '',
        ownerId: (defaults?.ownerId as string) ?? '',
        description: '',
      });
      setTags([]);
      setCf(customFields.length ? Object.fromEntries(customFields.filter((f) => f.defaultValue).map((f) => [f.name, f.defaultValue as string])) : {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, company]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload: Record<string, any> = {
      name: values.name,
      website: values.website || null,
      industry: values.industry || null,
      size: values.size || null,
      annualRevenue: values.annualRevenue === '' || values.annualRevenue === null ? null : Number(values.annualRevenue),
      phone: values.phone || null,
      email: values.email || null,
      address: values.address || null,
      city: values.city || null,
      state: values.state || null,
      country: values.country || null,
      taxNumber: values.taxNumber || null,
      ownerId: values.ownerId || null,
      description: values.description || null,
      tags,
      customFields: cleanCustomFields(cf),
    };
    try {
      const saved = editing ? await api(`/companies/${company!.id}`, { method: 'PATCH', body: payload }) : await api('/companies', { method: 'POST', body: payload });
      toast.success(editing ? 'Company updated.' : 'Company created.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save company.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit company${company?.companyNumber ? ` · ${company.companyNumber}` : ''}` : 'New company'}
      description="Track the accounts you sell to, their contacts, deals and quotes."
      footer={<FormFooter onClose={onClose} saving={saving} formId={COMPANY_FORM_ID} label={editing ? 'Save changes' : 'Create company'} />}
    >
      <form id={COMPANY_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-5">
          <FormGrid>
            <Field label="Company name" htmlFor="company-name" required error={errors.name}>
              <Input id="company-name" value={values.name ?? ''} onChange={(e) => set('name', e.target.value)} required maxLength={150} />
            </Field>
            <Field label="Website" htmlFor="company-website" error={errors.website}>
              <Input id="company-website" value={values.website ?? ''} onChange={(e) => set('website', e.target.value)} placeholder="https://" />
            </Field>
            <Field label="Industry" htmlFor="company-industry" error={errors.industry}>
              <Select id="company-industry" value={values.industry ?? ''} onChange={(e) => set('industry', e.target.value)}>
                <option value="">Select industry…</option>
                {lookupOptions(lookups, 'INDUSTRY', INDUSTRIES).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Company size" htmlFor="company-size" error={errors.size}>
              <Select id="company-size" value={values.size ?? ''} onChange={(e) => set('size', e.target.value)}>
                <option value="">Select size…</option>
                {COMPANY_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s} employees
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Annual revenue" htmlFor="company-annualRevenue" error={errors.annualRevenue}>
              <Input id="company-annualRevenue" type="number" min={0} step="any" value={values.annualRevenue ?? ''} onChange={(e) => set('annualRevenue', e.target.value)} />
            </Field>
            <Field label="Phone" htmlFor="company-phone" error={errors.phone}>
              <Input id="company-phone" type="tel" value={values.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field label="Email" htmlFor="company-email" error={errors.email}>
              <Input id="company-email" type="email" value={values.email ?? ''} onChange={(e) => set('email', e.target.value)} />
            </Field>
            <Field label="Tax / VAT number" htmlFor="company-taxNumber" error={errors.taxNumber}>
              <Input id="company-taxNumber" value={values.taxNumber ?? ''} onChange={(e) => set('taxNumber', e.target.value)} />
            </Field>
            <Field label="Owner" htmlFor="company-ownerId" error={errors.ownerId}>
              <OwnerSelect id="company-ownerId" value={values.ownerId} onChange={(v) => set('ownerId', v ?? '')} members={members} />
            </Field>
            <Field label="Address" htmlFor="company-address" error={errors.address} className="sm:col-span-2">
              <Input id="company-address" value={values.address ?? ''} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="City" htmlFor="company-city" error={errors.city}>
              <Input id="company-city" value={values.city ?? ''} onChange={(e) => set('city', e.target.value)} />
            </Field>
            <Field label="State / Province" htmlFor="company-state" error={errors.state}>
              <Input id="company-state" value={values.state ?? ''} onChange={(e) => set('state', e.target.value)} />
            </Field>
            <Field label="Country" htmlFor="company-country" error={errors.country}>
              <Input id="company-country" value={values.country ?? ''} onChange={(e) => set('country', e.target.value)} />
            </Field>
            <Field label="Tags" htmlFor="company-tags" error={errors.tags}>
              <TagInput id="company-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
            </Field>
            <Field label="Description" htmlFor="company-description" error={errors.description} className="sm:col-span-2">
              <Textarea id="company-description" rows={3} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} />
            </Field>
          </FormGrid>
          <CustomFieldInputs module="COMPANY" values={cf} onChange={setCf} />
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Deal form
// ---------------------------------------------------------------------------

export interface DealFormRecord {
  id: string;
  dealNumber?: string;
  name: string;
  leadId?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  ownerId?: string | null;
  pipelineId?: string;
  stageId?: string;
  value?: number;
  currency?: string;
  probability?: number;
  expectedCloseDate?: string | null;
  source?: string | null;
  type?: string | null;
  priority?: string;
  description?: string | null;
  tags?: Array<{ id: string; name: string; color: string }>;
  customFields?: Record<string, any>;
  products?: Array<{ productId: string; quantity: number; unitPrice: number; discountPercent?: number; taxRate?: number }>;
}

interface PipelineLite {
  id: string;
  name: string;
  isDefault: boolean;
  stages: Array<{ id: string; name: string; color: string; probability: number; isWon: boolean; isLost: boolean }>;
}

interface ProductLite {
  id: string;
  name: string;
  sku: string;
  unitPrice: number;
  taxRate: number;
  currency?: string;
}

interface ProductLine {
  productId: string;
  quantity: number | string;
  unitPrice: number | string;
  discountPercent: number | string;
  taxRate: number | string;
}

const DEAL_FORM_ID = 'deal-form';

export function DealFormModal({
  open,
  onClose,
  deal,
  onSaved,
  defaults,
}: {
  open: boolean;
  onClose: () => void;
  deal?: DealFormRecord | null;
  onSaved: (deal: any) => void;
  defaults?: Partial<Record<string, any>>;
}) {
  const editing = Boolean(deal?.id);
  const { me } = useAuth();
  const orgCurrency = me?.organization?.currency || 'USD';
  const { members } = useDirectory();
  const lookups = useLookups();
  const tagSuggestions = useTagSuggestions();
  const customFields = useCustomFields('DEAL');
  const pipelinesRes = useApi<PipelineLite[]>('/pipelines', undefined, { enabled: open });
  const pipelines = React.useMemo(() => pipelinesRes.data ?? [], [pipelinesRes.data]);
  const products = useRecordOptions('/products', (r) => ({ value: r.id, label: `${r.name}${r.sku ? ` (${r.sku})` : ''}` }), open) as Option[];
  const productList = useApi<{ data?: ProductLite[] } | ProductLite[]>('/products', { pageSize: 100 }, { enabled: open });
  const catalog = React.useMemo<ProductLite[]>(() => {
    const d = productList.data;
    if (!d) return [];
    return Array.isArray(d) ? d : d.data ?? [];
  }, [productList.data]);
  const companyOptions = useRecordOptions('/companies', (r) => ({ value: r.id, label: r.name }), open);
  const contactOptions = useRecordOptions('/contacts', (r) => ({ value: r.id, label: `${r.firstName} ${r.lastName}`.trim() }), open);

  const [values, setValues] = React.useState<Record<string, any>>({});
  const [tags, setTags] = React.useState<string[]>([]);
  const [cf, setCf] = React.useState<CustomFieldValues>({});
  const [lines, setLines] = React.useState<ProductLine[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const stages = React.useMemo(() => pipelines.find((p) => p.id === values.pipelineId)?.stages ?? [], [pipelines, values.pipelineId]);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (deal?.id) {
      setValues({
        name: deal.name ?? '',
        companyId: deal.companyId ?? '',
        contactId: deal.contactId ?? '',
        ownerId: deal.ownerId ?? '',
        pipelineId: deal.pipelineId ?? '',
        stageId: deal.stageId ?? '',
        value: deal.value ?? 0,
        currency: deal.currency ?? orgCurrency,
        probability: deal.probability ?? 0,
        expectedCloseDate: dateInputValue(deal.expectedCloseDate),
        source: deal.source ?? '',
        type: deal.type ?? '',
        priority: deal.priority ?? 'MEDIUM',
        description: deal.description ?? '',
      });
      setTags(tagNames(deal));
      setCf(initialCustomFields(deal));
      setLines(
        (deal.products ?? []).map((p) => ({
          productId: p.productId,
          quantity: p.quantity,
          unitPrice: p.unitPrice,
          discountPercent: p.discountPercent ?? 0,
          taxRate: p.taxRate ?? 0,
        })),
      );
    } else {
      setValues({
        name: '',
        companyId: (defaults?.companyId as string) ?? '',
        contactId: (defaults?.contactId as string) ?? '',
        ownerId: (defaults?.ownerId as string) ?? '',
        pipelineId: (defaults?.pipelineId as string) ?? '',
        stageId: (defaults?.stageId as string) ?? '',
        value: defaults?.value ?? '',
        currency: orgCurrency,
        probability: '',
        expectedCloseDate: '',
        source: '',
        type: '',
        priority: 'MEDIUM',
        description: '',
      });
      setTags([]);
      setCf(customFields.length ? Object.fromEntries(customFields.filter((f) => f.defaultValue).map((f) => [f.name, f.defaultValue as string])) : {});
      setLines([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, deal]);

  // When creating, preselect the default pipeline once it loads.
  React.useEffect(() => {
    if (!open || editing) return;
    if (!values.pipelineId && pipelines.length > 0) {
      const p = pipelines.find((x) => x.isDefault) ?? pipelines[0];
      const firstStage = p.stages[0];
      setValues((v) => ({ ...v, pipelineId: p.id, stageId: v.stageId || firstStage?.id || '', probability: v.probability === '' || v.probability === undefined ? firstStage?.probability ?? 0 : v.probability }));
    }
  }, [open, editing, pipelines, values.pipelineId]);

  const set = (key: string, value: any) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const changePipeline = (pipelineId: string) => {
    const p = pipelines.find((x) => x.id === pipelineId);
    const stage = p?.stages[0];
    setValues((v) => ({ ...v, pipelineId, stageId: stage?.id ?? '', probability: stage?.probability ?? 0 }));
  };

  const changeStage = (stageId: string) => {
    const stage = stages.find((s) => s.id === stageId);
    setValues((v) => ({ ...v, stageId, probability: stage?.probability ?? v.probability }));
  };

  const addLine = () => setLines((l) => [...l, { productId: '', quantity: 1, unitPrice: 0, discountPercent: 0, taxRate: 0 }]);
  const updateLine = (idx: number, patch: Partial<ProductLine>) => setLines((l) => l.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  const pickProduct = (idx: number, productId: string) => {
    const prod = catalog.find((p) => p.id === productId);
    updateLine(idx, { productId, unitPrice: prod?.unitPrice ?? 0, taxRate: prod?.taxRate ?? 0 });
  };
  const removeLine = (idx: number) => setLines((l) => l.filter((_, i) => i !== idx));

  const linesTotal = lines.reduce((sum, l) => {
    const qty = Number(l.quantity) || 0;
    const price = Number(l.unitPrice) || 0;
    const disc = Number(l.discountPercent) || 0;
    const net = qty * price * (1 - disc / 100);
    return sum + net * (1 + (Number(l.taxRate) || 0) / 100);
  }, 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const cleanLines = lines
      .filter((l) => l.productId)
      .map((l) => ({
        productId: l.productId,
        quantity: Number(l.quantity) || 0,
        unitPrice: Number(l.unitPrice) || 0,
        discountPercent: Number(l.discountPercent) || 0,
        taxRate: Number(l.taxRate) || 0,
      }));
    const payload: Record<string, any> = {
      name: values.name,
      companyId: values.companyId || null,
      contactId: values.contactId || null,
      ownerId: values.ownerId || null,
      pipelineId: values.pipelineId || null,
      stageId: values.stageId || null,
      value: values.value === '' || values.value === null || values.value === undefined ? 0 : Number(values.value),
      currency: values.currency || orgCurrency,
      probability: values.probability === '' || values.probability === null ? undefined : Number(values.probability),
      expectedCloseDate: values.expectedCloseDate || null,
      source: values.source || null,
      type: values.type || null,
      priority: values.priority || 'MEDIUM',
      description: values.description || null,
      tags,
      customFields: cleanCustomFields(cf),
      products: cleanLines,
    };
    try {
      const saved = editing ? await api(`/deals/${deal!.id}`, { method: 'PATCH', body: payload }) : await api('/deals', { method: 'POST', body: payload });
      toast.success(editing ? 'Deal updated.' : 'Deal created.');
      onSaved(saved);
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save deal.');
    } finally {
      setSaving(false);
    }
  };

  const currency = values.currency || orgCurrency;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Edit deal${deal?.dealNumber ? ` · ${deal.dealNumber}` : ''}` : 'New deal'}
      description="Deals move through your pipeline stages — value, probability and close date drive forecasting."
      footer={<FormFooter onClose={onClose} saving={saving} formId={DEAL_FORM_ID} label={editing ? 'Save changes' : 'Create deal'} />}
    >
      <form id={DEAL_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="space-y-5">
          <FormGrid>
            <Field label="Deal name" htmlFor="deal-name" required error={errors.name} className="sm:col-span-2">
              <Input id="deal-name" value={values.name ?? ''} onChange={(e) => set('name', e.target.value)} required maxLength={150} placeholder="e.g. Acme Corp — Annual Platform License" />
            </Field>
            <Field label="Pipeline" htmlFor="deal-pipelineId" error={errors.pipelineId}>
              <Select id="deal-pipelineId" value={values.pipelineId ?? ''} onChange={(e) => changePipeline(e.target.value)}>
                <option value="">Select pipeline…</option>
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isDefault ? ' (default)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Stage" htmlFor="deal-stageId" error={errors.stageId}>
              <Select id="deal-stageId" value={values.stageId ?? ''} onChange={(e) => changeStage(e.target.value)}>
                <option value="">Select stage…</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.isWon ? ' (Won)' : s.isLost ? ' (Lost)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Deal value" htmlFor="deal-value" error={errors.value}>
              <Input id="deal-value" type="number" min={0} step="any" value={values.value ?? ''} onChange={(e) => set('value', e.target.value)} />
            </Field>
            <Field label="Probability (%)" htmlFor="deal-probability" error={errors.probability} hint="Defaults to the stage probability.">
              <Input id="deal-probability" type="number" min={0} max={100} step={1} value={values.probability ?? ''} onChange={(e) => set('probability', e.target.value)} />
            </Field>
            <Field label="Expected close date" htmlFor="deal-expectedCloseDate" error={errors.expectedCloseDate}>
              <Input id="deal-expectedCloseDate" type="date" value={values.expectedCloseDate ?? ''} onChange={(e) => set('expectedCloseDate', e.target.value)} />
            </Field>
            <Field label="Deal type" htmlFor="deal-type" error={errors.type}>
              <Select id="deal-type" value={values.type ?? ''} onChange={(e) => set('type', e.target.value)}>
                <option value="">Select type…</option>
                {DEAL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Source" htmlFor="deal-source" error={errors.source}>
              <Select id="deal-source" value={values.source ?? ''} onChange={(e) => set('source', e.target.value)}>
                <option value="">Select source…</option>
                {lookupOptions(lookups, 'LEAD_SOURCE', LEAD_SOURCES).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Priority" htmlFor="deal-priority" error={errors.priority}>
              <Select id="deal-priority" value={values.priority ?? 'MEDIUM'} onChange={(e) => set('priority', e.target.value)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Company" htmlFor="deal-companyId" error={errors.companyId}>
              <Select id="deal-companyId" value={values.companyId ?? ''} onChange={(e) => set('companyId', e.target.value)}>
                <option value="">No company</option>
                {companyOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Primary contact" htmlFor="deal-contactId" error={errors.contactId}>
              <Select id="deal-contactId" value={values.contactId ?? ''} onChange={(e) => set('contactId', e.target.value)}>
                <option value="">No contact</option>
                {contactOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Owner" htmlFor="deal-ownerId" error={errors.ownerId}>
              <OwnerSelect id="deal-ownerId" value={values.ownerId} onChange={(v) => set('ownerId', v ?? '')} members={members} />
            </Field>
            <Field label="Description" htmlFor="deal-description" error={errors.description} className="sm:col-span-2">
              <Textarea id="deal-description" rows={3} value={values.description ?? ''} onChange={(e) => set('description', e.target.value)} />
            </Field>
            <Field label="Tags" htmlFor="deal-tags" error={errors.tags} className="sm:col-span-2">
              <TagInput id="deal-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
            </Field>
          </FormGrid>

          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <h3 className="text-[12px] font-bold uppercase tracking-wide text-muted">Products</h3>
              <Button variant="secondary" size="xs" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={addLine} disabled={products.length === 0}>
                Add product
              </Button>
            </div>
            {products.length === 0 ? (
              <p className="text-[13px] text-muted">No products in your catalog yet. Add products under Products &amp; Services to attach them to deals.</p>
            ) : lines.length === 0 ? (
              <p className="text-[13px] text-muted">No products attached. You can attach catalog items to track what this deal includes.</p>
            ) : (
              <div className="space-y-2.5">
                {lines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-2 rounded-[12px] border border-border bg-surface-2/60 p-2.5 sm:grid-cols-[minmax(0,2fr)_70px_100px_80px_80px_36px] sm:items-end">
                    <Field label="Product" htmlFor={`deal-line-product-${idx}`}>
                      <Select id={`deal-line-product-${idx}`} value={line.productId} onChange={(e) => pickProduct(idx, e.target.value)}>
                        <option value="">Select product…</option>
                        {products.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Qty" htmlFor={`deal-line-qty-${idx}`}>
                      <Input id={`deal-line-qty-${idx}`} type="number" min={0.01} step="any" value={line.quantity} onChange={(e) => updateLine(idx, { quantity: e.target.value })} />
                    </Field>
                    <Field label="Unit price" htmlFor={`deal-line-price-${idx}`}>
                      <Input id={`deal-line-price-${idx}`} type="number" min={0} step="any" value={line.unitPrice} onChange={(e) => updateLine(idx, { unitPrice: e.target.value })} />
                    </Field>
                    <Field label="Disc %" htmlFor={`deal-line-disc-${idx}`}>
                      <Input id={`deal-line-disc-${idx}`} type="number" min={0} max={100} step="any" value={line.discountPercent} onChange={(e) => updateLine(idx, { discountPercent: e.target.value })} />
                    </Field>
                    <Field label="Tax %" htmlFor={`deal-line-tax-${idx}`}>
                      <Input id={`deal-line-tax-${idx}`} type="number" min={0} max={100} step="any" value={line.taxRate} onChange={(e) => updateLine(idx, { taxRate: e.target.value })} />
                    </Field>
                    <Button variant="ghost" size="icon-sm" onClick={() => removeLine(idx)} aria-label="Remove product line" className="hover:!bg-danger-soft hover:!text-danger">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <p className="text-right text-[13px] font-semibold text-fg-2">
                  Products total: <span className="text-fg">{linesTotal.toLocaleString('en-US', { style: 'currency', currency, maximumFractionDigits: 2 })}</span>
                </p>
              </div>
            )}
          </div>

          <CustomFieldInputs module="DEAL" values={cf} onChange={setCf} />
        </div>
      </form>
    </Modal>
  );
}

export { applyApiError, lookupOptions, tagNames, useTagSuggestions };
