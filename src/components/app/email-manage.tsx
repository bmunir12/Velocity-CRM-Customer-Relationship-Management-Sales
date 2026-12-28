'use client';

import * as React from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Mail,
  Pencil,
  Plus,
  Save,
  Send,
  Server,
  ShieldCheck,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Card, Checkbox, ConfirmDialog, EmptyState, Field, Input, Modal, Skeleton, Textarea } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface EmailTemplateRecord {
  id: string;
  name: string;
  subject: string;
  body: string;
  category: string | null;
  updatedAt?: string;
  createdAt?: string;
}

export interface EmailSignatureRecord {
  id: string;
  name: string;
  body: string;
  isDefault: boolean;
  createdAt?: string;
}

export interface SmtpConfigRecord {
  id: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromName: string;
  fromEmail: string;
  isEnabled: boolean;
  hasPassword: boolean;
  lastTestedAt: string | null;
  lastTestStatus: string | null;
  lastTestMessage: string | null;
  updatedAt: string;
}

export interface EmailSettingsResponse {
  config: SmtpConfigRecord | null;
  status: {
    configured: boolean;
    source: string | null;
    fromName: string | null;
    fromEmail: string | null;
    host: string | null;
  };
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const TEMPLATE_FORM_ID = 'email-template-form';

export function TemplatesPanel({ canManage }: { canManage: boolean }) {
  const { data, loading, error, refresh } = useApi<EmailTemplateRecord[]>('/email-templates');
  const templates = data ?? [];
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<EmailTemplateRecord | null>(null);
  const [values, setValues] = React.useState({ name: '', subject: '', body: '', category: '' });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<EmailTemplateRecord | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const openCreate = () => {
    setEditing(null);
    setValues({ name: '', subject: '', body: '', category: '' });
    setErrors({});
    setFormError(null);
    setOpen(true);
  };

  const openEdit = (t: EmailTemplateRecord) => {
    setEditing(t);
    setValues({ name: t.name, subject: t.subject, body: t.body, category: t.category ?? '' });
    setErrors({});
    setFormError(null);
    setOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload = { name: values.name, subject: values.subject, body: values.body, category: values.category.trim() || null };
    try {
      if (editing) await api(`/email-templates/${editing.id}`, { method: 'PATCH', body: payload });
      else await api('/email-templates', { method: 'POST', body: payload });
      toast.success(editing ? 'Template updated.' : 'Template created.');
      setOpen(false);
      refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save template.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api(`/email-templates/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Template deleted.');
      setConfirmDelete(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-fg">Email templates</h2>
          <p className="mt-0.5 text-[12.5px] text-muted">Reusable subject lines and message bodies your team can insert into any email from the composer.</p>
        </div>
        {canManage ? (
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
            New template
          </Button>
        ) : null}
      </div>

      {loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[190px] w-full rounded-[16px]" />
          ))}
        </div>
      ) : error && !data ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : templates.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title="No templates yet"
            description={canManage ? 'Create templates for introductions, follow-ups, proposals and more so everyone on the team sends consistent messages.' : 'Templates created by your team will appear here.'}
            action={
              canManage ? (
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                  New template
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <Card key={t.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-[14px] font-bold text-fg">{t.name}</h3>
                  <p className="mt-0.5 truncate text-[12.5px] text-muted">Subject: {t.subject}</p>
                </div>
                {t.category ? <Badge tone="primary" className="shrink-0">{t.category}</Badge> : null}
              </div>
              <p className="mt-2.5 line-clamp-4 flex-1 whitespace-pre-wrap rounded-[10px] border border-border bg-surface-2/60 p-2.5 text-[12.5px] leading-relaxed text-fg-2">{t.body}</p>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-[12px] text-muted">{t.updatedAt ? `Updated ${relativeTime(t.updatedAt)}` : ''}</span>
                {canManage ? (
                  <span className="flex items-center gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit template ${t.name}`} onClick={() => openEdit(t)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete template ${t.name}`} onClick={() => setConfirmDelete(t)} className="hover:!bg-danger-soft hover:!text-danger">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </span>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={editing ? 'Edit template' : 'New template'}
        description="Keep templates short and specific. You can pick one in the composer to prefill the subject and message."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form={TEMPLATE_FORM_ID} loading={saving}>
              {editing ? 'Save changes' : 'Create template'}
            </Button>
          </>
        }
      >
        <form id={TEMPLATE_FORM_ID} onSubmit={submit} noValidate>
          <FormError message={formError} />
          <FormGrid>
            <Field label="Template name" htmlFor="tpl-name" required error={errors.name}>
              <Input id="tpl-name" value={values.name} onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))} maxLength={100} placeholder="e.g. Discovery call follow-up" />
            </Field>
            <Field label="Category" htmlFor="tpl-category" error={errors.category} hint="Optional — e.g. Sales, Onboarding">
              <Input id="tpl-category" value={values.category} onChange={(e) => setValues((v) => ({ ...v, category: e.target.value }))} maxLength={60} placeholder="General" />
            </Field>
            <Field label="Subject" htmlFor="tpl-subject" required error={errors.subject} className="sm:col-span-2">
              <Input id="tpl-subject" value={values.subject} onChange={(e) => setValues((v) => ({ ...v, subject: e.target.value }))} maxLength={250} placeholder="e.g. Great speaking with you today" />
            </Field>
            <Field label="Body" htmlFor="tpl-body" required error={errors.body} className="sm:col-span-2" hint="Plain text. Line breaks are preserved when sent.">
              <Textarea id="tpl-body" rows={9} value={values.body} onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))} maxLength={20000} placeholder={'Hi there,\n\nThanks for your time today…'} />
            </Field>
          </FormGrid>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this template?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.name}</span> will be permanently deleted. Emails already sent are not affected.
          </>
        }
        confirmLabel="Delete template"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Signatures
// ---------------------------------------------------------------------------

const SIGNATURE_FORM_ID = 'email-signature-form';

export function SignaturesPanel() {
  const { data, loading, error, refresh } = useApi<EmailSignatureRecord[]>('/email-signatures');
  const signatures = data ?? [];
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<EmailSignatureRecord | null>(null);
  const [values, setValues] = React.useState({ name: '', body: '', isDefault: false });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<EmailSignatureRecord | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const openCreate = () => {
    setEditing(null);
    setValues({ name: '', body: '', isDefault: signatures.length === 0 });
    setErrors({});
    setFormError(null);
    setOpen(true);
  };

  const openEdit = (s: EmailSignatureRecord) => {
    setEditing(s);
    setValues({ name: s.name, body: s.body, isDefault: s.isDefault });
    setErrors({});
    setFormError(null);
    setOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    const payload = { name: values.name, body: values.body, isDefault: values.isDefault };
    try {
      if (editing) await api(`/email-signatures/${editing.id}`, { method: 'PATCH', body: payload });
      else await api('/email-signatures', { method: 'POST', body: payload });
      toast.success(editing ? 'Signature updated.' : 'Signature created.');
      setOpen(false);
      refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save signature.');
    } finally {
      setSaving(false);
    }
  };

  const makeDefault = async (s: EmailSignatureRecord) => {
    try {
      await api(`/email-signatures/${s.id}`, { method: 'PATCH', body: { isDefault: true } });
      toast.success(`“${s.name}” is now your default signature.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api(`/email-signatures/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Signature deleted.');
      setConfirmDelete(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-fg">Your signatures</h2>
          <p className="mt-0.5 text-[12.5px] text-muted">Signatures are personal to your account. Your default signature is appended automatically in the composer.</p>
        </div>
        <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
          New signature
        </Button>
      </div>

      {loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-[160px] w-full rounded-[16px]" />
          <Skeleton className="h-[160px] w-full rounded-[16px]" />
        </div>
      ) : error && !data ? (
        <Card>
          <ErrorBlock message={error} onRetry={refresh} />
        </Card>
      ) : signatures.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Mail className="h-6 w-6" />}
            title="No signatures yet"
            description="Add a signature with your name, title and contact details so every email you send looks professional."
            action={
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New signature
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {signatures.map((s) => (
            <Card key={s.id} className={cn('flex flex-col p-4', s.isDefault && 'border-primary/40 ring-1 ring-primary/15')}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="flex items-center gap-2 text-[14px] font-bold text-fg">
                  {s.name}
                  {s.isDefault ? (
                    <Badge tone="primary">
                      <Star className="mr-1 h-3 w-3 fill-current" /> Default
                    </Badge>
                  ) : null}
                </h3>
                <span className="flex items-center gap-1">
                  {!s.isDefault ? (
                    <Button variant="ghost" size="sm" onClick={() => void makeDefault(s)}>
                      Set default
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit signature ${s.name}`} onClick={() => openEdit(s)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete signature ${s.name}`} onClick={() => setConfirmDelete(s)} className="hover:!bg-danger-soft hover:!text-danger">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </span>
              </div>
              <p className="mt-2.5 flex-1 whitespace-pre-wrap rounded-[10px] border border-border bg-surface-2/60 p-3 text-[12.5px] leading-relaxed text-fg-2">{s.body}</p>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        title={editing ? 'Edit signature' : 'New signature'}
        description="Signatures are appended to the bottom of emails you compose."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form={SIGNATURE_FORM_ID} loading={saving}>
              {editing ? 'Save changes' : 'Create signature'}
            </Button>
          </>
        }
      >
        <form id={SIGNATURE_FORM_ID} onSubmit={submit} noValidate>
          <FormError message={formError} />
          <div className="space-y-3.5">
            <Field label="Signature name" htmlFor="sig-name" required error={errors.name}>
              <Input id="sig-name" value={values.name} onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))} maxLength={100} placeholder="e.g. Standard" />
            </Field>
            <Field label="Signature text" htmlFor="sig-body" required error={errors.body}>
              <Textarea id="sig-body" rows={5} value={values.body} onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))} maxLength={2000} placeholder={'Best regards,\nAlex Morgan\nAccount Executive · Velocity CRM\n+1 555 0100'} />
            </Field>
            <Checkbox checked={values.isDefault} onChange={(v) => setValues((prev) => ({ ...prev, isDefault: v }))} label="Use as my default signature" />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this signature?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.name}</span> will be permanently deleted.
          </>
        }
        confirmLabel="Delete signature"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// SMTP settings
// ---------------------------------------------------------------------------

const SMTP_FORM_ID = 'smtp-form';

export function SmtpSettingsPanel({ canEdit }: { canEdit: boolean }) {
  const { data, loading, error, refresh } = useApi<EmailSettingsResponse>('/email-settings');
  const cfg = data?.config ?? null;
  const status = data?.status;

  const [values, setValues] = React.useState({ host: '', port: '587', secure: false, username: '', password: '', fromName: '', fromEmail: '', isEnabled: true });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<{ ok: boolean; message: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [hydrated, setHydrated] = React.useState(false);

  React.useEffect(() => {
    if (!data || hydrated) return;
    if (data.config) {
      setValues({
        host: data.config.host,
        port: String(data.config.port),
        secure: data.config.secure,
        username: data.config.username,
        password: '',
        fromName: data.config.fromName,
        fromEmail: data.config.fromEmail,
        isEnabled: data.config.isEnabled,
      });
    }
    setHydrated(true);
  }, [data, hydrated]);

  const set = (key: string, value: any) => setValues((v) => ({ ...v, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setErrors({});
    setTestResult(null);
    const payload: Record<string, any> = {
      host: values.host,
      port: Number(values.port) || 587,
      secure: values.secure,
      username: values.username,
      password: values.password ? values.password : null,
      fromName: values.fromName,
      fromEmail: values.fromEmail,
      isEnabled: values.isEnabled,
    };
    try {
      await api('/email-settings', { method: 'PUT', body: payload });
      toast.success('SMTP settings saved. Use “Test connection” to verify them.');
      setHydrated(false);
      refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save SMTP settings.');
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api<{ ok: boolean; message: string }>('/email-settings/test', { method: 'POST' });
      setTestResult(res);
      if (res.ok) toast.success('SMTP connection succeeded.');
      else toast.error('SMTP connection failed.');
      refresh();
    } catch (err) {
      const msg = errorMessage(err);
      setTestResult({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setTesting(false);
    }
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await api('/email-settings', { method: 'DELETE' });
      toast.success('Saved SMTP configuration removed.');
      setConfirmRemove(false);
      setHydrated(false);
      setTestResult(null);
      setValues({ host: '', port: '587', secure: false, username: '', password: '', fromName: '', fromEmail: '', isEnabled: true });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoving(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-[92px] w-full rounded-[16px]" />
        <Skeleton className="h-[420px] w-full rounded-[18px]" />
      </div>
    );
  }
  if (error && !data) {
    return (
      <Card>
        <ErrorBlock message={error} onRetry={refresh} />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]', status?.configured ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>
              {status?.configured ? <CheckCircle2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
            </span>
            <div>
              <h2 className="text-[15px] font-bold text-fg">{status?.configured ? 'Email delivery is configured' : 'Email delivery is not configured'}</h2>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                {status?.configured ? (
                  <>
                    Sending through <span className="font-semibold text-fg-2">{status.host}</span> as <span className="font-semibold text-fg-2">{status.fromName} &lt;{status.fromEmail}&gt;</span>
                    {status.source === 'organization' ? ' (workspace SMTP settings below).' : status.source === 'environment' ? ' (SMTP environment variables on the server).' : '.'}
                  </>
                ) : (
                  'Velocity CRM sends email through a real SMTP server that you configure — messages are never faked. Until SMTP is configured, emails you try to send will be recorded as FAILED with an explanation.'
                )}
              </p>
            </div>
          </div>
          {cfg?.lastTestedAt ? (
            <div className="rounded-[12px] border border-border bg-surface-2/60 px-3 py-2 text-[12px]">
              <p className="font-bold uppercase tracking-wide text-muted">Last connection test</p>
              <p className={cn('mt-0.5 inline-flex items-center gap-1.5 font-semibold', cfg.lastTestStatus === 'SUCCESS' ? 'text-success' : 'text-danger')}>
                {cfg.lastTestStatus === 'SUCCESS' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                {cfg.lastTestStatus === 'SUCCESS' ? 'Success' : 'Failed'} · {relativeTime(cfg.lastTestedAt)}
              </p>
              {cfg.lastTestMessage ? <p className="mt-1 max-w-[320px] text-[12px] leading-snug text-muted">{cfg.lastTestMessage}</p> : null}
            </div>
          ) : null}
        </div>
      </Card>

      {!canEdit ? (
        <Card className="p-4 text-[13px] text-muted">You don&apos;t have permission to change email settings. Ask a workspace administrator or someone with the communications.manage permission.</Card>
      ) : (
        <Card className="p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold text-fg">
            <Server className="h-4 w-4 text-primary" /> SMTP server
          </h3>
          <p className="mb-4 mt-0.5 text-[12.5px] text-muted">Use the credentials from your email provider or transactional email service. The password is encrypted at rest and never returned to the browser.</p>
          <form id={SMTP_FORM_ID} onSubmit={submit} noValidate>
            <FormError message={formError} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="SMTP host" htmlFor="smtp-host" required error={errors.host} hint="e.g. smtp.sendgrid.net or smtp.gmail.com">
                <Input id="smtp-host" value={values.host} onChange={(e) => set('host', e.target.value)} placeholder="smtp.example.com" autoComplete="off" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Port" htmlFor="smtp-port" required error={errors.port}>
                  <Input id="smtp-port" type="number" min={1} max={65535} value={values.port} onChange={(e) => set('port', e.target.value)} placeholder="587" />
                </Field>
                <div className="flex items-end pb-2">
                  <Checkbox checked={values.secure} onChange={(v) => set('secure', v)} label="Use TLS (SMTPS)" />
                </div>
              </div>
              <Field label="Username" htmlFor="smtp-username" required error={errors.username}>
                <Input id="smtp-username" value={values.username} onChange={(e) => set('username', e.target.value)} autoComplete="off" placeholder="apikey or you@example.com" />
              </Field>
              <Field label="Password" htmlFor="smtp-password" error={errors.password} hint={cfg?.hasPassword ? 'A password is saved. Leave blank to keep it, or enter a new one to replace it.' : 'Required to authenticate with the SMTP server.'}>
                <Input id="smtp-password" type="password" value={values.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" placeholder={cfg?.hasPassword ? '•••••••• (saved)' : 'Enter password'} />
              </Field>
              <Field label="From name" htmlFor="smtp-fromName" required error={errors.fromName}>
                <Input id="smtp-fromName" value={values.fromName} onChange={(e) => set('fromName', e.target.value)} placeholder="e.g. Velocity Sales Team" maxLength={120} />
              </Field>
              <Field label="From email" htmlFor="smtp-fromEmail" required error={errors.fromEmail} hint="Many SMTP providers require a verified sender address.">
                <Input id="smtp-fromEmail" type="email" value={values.fromEmail} onChange={(e) => set('fromEmail', e.target.value)} placeholder="sales@yourdomain.com" />
              </Field>
              <div className="sm:col-span-2">
                <Checkbox checked={values.isEnabled} onChange={(v) => set('isEnabled', v)} label="Enable sending through this configuration" />
              </div>
            </div>

            {testResult ? (
              <div role="status" className={cn('mt-4 flex items-start gap-2.5 rounded-[12px] border px-3.5 py-3 text-[13px]', testResult.ok ? 'border-success/30 bg-success-soft text-success' : 'border-danger/30 bg-danger-soft text-danger')}>
                {testResult.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                <div>
                  <p className="font-bold">{testResult.ok ? 'Connection successful' : 'Connection failed'}</p>
                  <p className="mt-0.5 break-words leading-relaxed">{testResult.message}</p>
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button type="submit" loading={saving} leftIcon={<Save className="h-4 w-4" />}>
                Save settings
              </Button>
              <Button type="button" variant="secondary" loading={testing} disabled={saving || (!cfg && !values.host)} leftIcon={<ShieldCheck className="h-4 w-4" />} onClick={test}>
                Test connection
              </Button>
              {cfg ? (
                <Button type="button" variant="ghost" className="ml-auto !text-danger hover:!bg-danger-soft" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmRemove(true)} disabled={saving || removing}>
                  Remove saved configuration
                </Button>
              ) : null}
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-muted">
              <Send className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              “Test connection” verifies the <span className="font-semibold">saved</span> configuration by connecting to the SMTP server. Save your changes first.
            </p>
          </form>
        </Card>
      )}

      {cfg ? (
        <Card className="p-4 text-[12px] text-muted">
          <div className="grid gap-2 sm:grid-cols-3">
            <p>
              <span className="font-bold uppercase tracking-wide">Last updated</span>
              <br />
              {cfg.updatedAt ? formatDateTime(cfg.updatedAt) : '—'}
            </p>
            <p>
              <span className="font-bold uppercase tracking-wide">Encryption</span>
              <br />
              {cfg.secure ? `Implicit TLS (port ${cfg.port})` : `STARTTLS when offered (port ${cfg.port})`}
            </p>
            <p>
              <span className="font-bold uppercase tracking-wide">Stored password</span>
              <br />
              {cfg.hasPassword ? 'Encrypted at rest' : 'Not stored'}
            </p>
          </div>
        </Card>
      ) : null}

      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={remove}
        loading={removing}
        title="Remove saved SMTP configuration?"
        message="Emails will no longer be sent through these credentials. If the server has SMTP environment variables configured, those will be used instead; otherwise sending will fail until you configure SMTP again."
        confirmLabel="Remove configuration"
      />
    </div>
  );
}

export { Mail as MailIcon };
