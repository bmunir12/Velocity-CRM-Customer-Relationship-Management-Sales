'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Clock, KeyRound, Lock, Save, ShieldCheck, Timer, UserX } from 'lucide-react';
import { Button, Card, Field, Input, Skeleton, Switch } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api } from '@/lib/client/api';
import { useApi } from '@/lib/client/hooks';
import { Panel } from './shared';

interface SecuritySettings {
  sessionDurationHours: number;
  passwordMinLength: number;
  passwordRequireNumber: boolean;
  passwordRequireMixedCase: boolean;
  maxLoginAttempts: number;
  lockoutMinutes: number;
}

export default function SecurityTab() {
  const { can } = useAuth();
  const canEdit = can('settings.update');
  const res = useApi<SecuritySettings>('/organization/security');
  const saved = res.data;

  const [form, setForm] = React.useState<SecuritySettings | null>(null);
  const [baseline, setBaseline] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!saved) return;
    const next: SecuritySettings = { ...saved };
    setForm(next);
    setBaseline(JSON.stringify(next));
  }, [saved?.sessionDurationHours, saved?.passwordMinLength, saved?.passwordRequireNumber, saved?.passwordRequireMixedCase, saved?.maxLoginAttempts, saved?.lockoutMinutes]); // eslint-disable-line react-hooks/exhaustive-deps

  if (res.loading && !res.data) return <Skeleton className="h-[460px] w-full rounded-[16px]" />;
  if (res.error && !res.data) {
    return (
      <Card>
        <ErrorBlock message={res.error} onRetry={res.refresh} />
      </Card>
    );
  }
  if (!form || !saved) return null;

  const dirty = JSON.stringify(form) !== baseline;

  const set = <K extends keyof SecuritySettings>(key: K, value: SecuritySettings[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setErrors((e) => (e[key as string] ? { ...e, [key as string]: '' } : e));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    setSaving(true);
    try {
      await api('/organization/security', { method: 'PATCH', body: form });
      toast.success('Security policies saved. New sign-ins and password changes use the updated rules.');
      setBaseline(JSON.stringify(form));
      res.refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save security settings.');
    } finally {
      setSaving(false);
    }
  };

  const example = [
    'a'.repeat(Math.max(0, form.passwordMinLength - 3)),
    form.passwordRequireMixedCase ? 'A' : 'a',
    'b',
    form.passwordRequireNumber ? '7' : 'c',
  ].join('');

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError message={formError} />

      <Panel
        icon={<KeyRound className="h-4 w-4" />}
        title="Password policy"
        description="These rules are enforced whenever a member sets or changes a password — including on registration and invitation acceptance."
      >
        <FormGrid>
          <Field label="Minimum password length" htmlFor="sec-minlen" required error={errors.passwordMinLength} hint="Between 8 and 64 characters.">
            <Input
              id="sec-minlen"
              type="number"
              min={8}
              max={64}
              value={form.passwordMinLength}
              onChange={(e) => set('passwordMinLength', Number(e.target.value))}
              disabled={!canEdit}
            />
          </Field>
          <div className="space-y-2.5 sm:pt-6">
            <div className="flex items-start justify-between gap-3 rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5">
              <div>
                <p className="text-[13px] font-semibold text-fg">Require a number</p>
                <p className="text-[12px] text-muted">At least one digit (0–9).</p>
              </div>
              <Switch checked={form.passwordRequireNumber} onChange={(v) => set('passwordRequireNumber', v)} disabled={!canEdit} ariaLabel="Require a number in passwords" />
            </div>
            <div className="flex items-start justify-between gap-3 rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5">
              <div>
                <p className="text-[13px] font-semibold text-fg">Require mixed case</p>
                <p className="text-[12px] text-muted">At least one uppercase and one lowercase letter.</p>
              </div>
              <Switch checked={form.passwordRequireMixedCase} onChange={(v) => set('passwordRequireMixedCase', v)} disabled={!canEdit} ariaLabel="Require mixed case in passwords" />
            </div>
          </div>
        </FormGrid>
        <div className="mt-3 rounded-[10px] border border-border bg-surface-2/50 px-3.5 py-2.5 text-[12.5px] text-fg-2">
          <span className="font-semibold text-fg">Example password that passes: </span>
          <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[12px] text-primary">{example || 'SecurePass1'}</code>
          <span className="text-muted"> — length {form.passwordMinLength}{form.passwordRequireMixedCase ? ', mixed case' : ''}{form.passwordRequireNumber ? ', contains a number' : ''}.</span>
        </div>
      </Panel>

      <Panel
        icon={<Lock className="h-4 w-4" />}
        title="Sessions & sign-in protection"
        description="Control how long a sign-in lasts and how repeated failed password attempts are handled."
      >
        <FormGrid>
          <Field label="Session lifetime (hours)" htmlFor="sec-session" required error={errors.sessionDurationHours} hint="Between 1 and 720 hours (30 days). Existing sessions keep their original expiry.">
            <Input
              id="sec-session"
              type="number"
              min={1}
              max={720}
              value={form.sessionDurationHours}
              onChange={(e) => set('sessionDurationHours', Number(e.target.value))}
              disabled={!canEdit}
            />
          </Field>
          <Field label="Max failed sign-in attempts" htmlFor="sec-maxattempts" required error={errors.maxLoginAttempts} hint="Between 3 and 20. Accounts lock temporarily after this many wrong passwords.">
            <Input
              id="sec-maxattempts"
              type="number"
              min={3}
              max={20}
              value={form.maxLoginAttempts}
              onChange={(e) => set('maxLoginAttempts', Number(e.target.value))}
              disabled={!canEdit}
            />
          </Field>
          <Field label="Lockout duration (minutes)" htmlFor="sec-lockout" required error={errors.lockoutMinutes} hint="Between 1 and 240 minutes.">
            <Input
              id="sec-lockout"
              type="number"
              min={1}
              max={240}
              value={form.lockoutMinutes}
              onChange={(e) => set('lockoutMinutes', Number(e.target.value))}
              disabled={!canEdit}
            />
          </Field>
        </FormGrid>
      </Panel>

      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-info-soft text-info">
              <Timer className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[13px] font-bold text-fg">Sessions last {form.sessionDurationHours}h</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">Expired sessions are rejected automatically and the user must sign in again.</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-warning-soft text-warning">
              <UserX className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[13px] font-bold text-fg">Locked after {form.maxLoginAttempts} failures</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">The account is locked for {form.lockoutMinutes} minute{form.lockoutMinutes === 1 ? '' : 's'} before sign-in can be tried again.</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-success-soft text-success">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[13px] font-bold text-fg">Two-factor available</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">Each member can enable TOTP two-factor authentication from their own Profile &amp; security tab.</p>
            </div>
          </div>
        </div>
      </Card>

      {canEdit ? (
        <div className="sticky bottom-3 z-[2] flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
          <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
            {dirty ? <span className="font-semibold text-warning">You have unsaved changes.</span> : <><Clock className="h-3.5 w-3.5" /> All changes are saved.</>}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={!dirty || saving}
              onClick={() => {
                setForm({ ...saved });
                setBaseline(JSON.stringify(saved));
                setErrors({});
                setFormError(null);
              }}
            >
              Discard
            </Button>
            <Button type="submit" leftIcon={<Save className="h-4 w-4" />} loading={saving} disabled={!dirty}>
              Save security policies
            </Button>
          </div>
        </div>
      ) : (
        <p className="rounded-[12px] border border-border bg-surface-2/60 px-3.5 py-2.5 text-[12.5px] text-muted">
          You can view security policies but need the <span className="font-semibold text-fg-2">settings.update</span> permission to change them.
        </p>
      )}
    </form>
  );
}
