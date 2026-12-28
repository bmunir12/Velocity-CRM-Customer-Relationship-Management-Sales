'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, Building2, CheckCircle2, Clock, Eye, EyeOff, Mail, ShieldCheck, UserPlus } from 'lucide-react';
import { AuthCard, AuthShell, FormAlert } from '@/components/auth/auth-shell';
import { Button, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';
import { formatDate } from '@/lib/client/format';

interface InviteInfo {
  valid: boolean;
  reason?: string;
  email?: string;
  organizationName?: string;
  roleName?: string;
  invitedByName?: string | null;
  expiresAt?: string;
  existingUser?: boolean;
}

export function AcceptInvitationForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get('token') || '';
  const [info, setInfo] = React.useState<InviteInfo | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (token.length < 10) {
      setInfo({ valid: false, reason: 'This invitation link is missing its token.' });
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api<InviteInfo>('/invitations/validate', { query: { token } })
      .then((res) => {
        if (!cancelled) setInfo(res);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const finish = () => {
    toast.success(`You've joined ${info?.organizationName || 'the workspace'}!`);
    router.replace('/dashboard');
    router.refresh();
  };

  const acceptAsExisting = async () => {
    setError(null);
    setBusy(true);
    try {
      await api('/invitations/accept', { method: 'POST', body: { token } });
      finish();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrors({});
    const local: Record<string, string> = {};
    if (!firstName.trim()) local.firstName = 'First name is required.';
    if (!lastName.trim()) local.lastName = 'Last name is required.';
    if (password.length < 8) local.password = 'Password must be at least 8 characters long.';
    else if (!/\d/.test(password)) local.password = 'Password must include at least one number.';
    if (confirm !== password) local.confirm = 'Passwords do not match.';
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setBusy(true);
    try {
      await api('/invitations/accept', { method: 'POST', body: { token, firstName: firstName.trim(), lastName: lastName.trim(), password } });
      finish();
    } catch (err) {
      setError(errorMessage(err));
      const e2 = err as { errors?: Record<string, string> };
      if (e2.errors) setErrors(e2.errors);
    } finally {
      setBusy(false);
    }
  };

  const signInHref = `/login?next=${encodeURIComponent(`/accept-invitation?token=${token}`)}`;

  return (
    <AuthShell
      title={loading ? 'Checking your invitation…' : info?.valid ? `Join ${info.organizationName}` : 'Invitation'}
      subtitle={
        info?.valid
          ? `${info.invitedByName ? `${info.invitedByName} invited` : 'You have been invited'} to collaborate as ${info.roleName}.`
          : 'Secure workspace invitations for Velocity CRM.'
      }
      footer={
        <Link href="/login" className="font-semibold text-primary hover:underline">
          Already have an account? Sign in
        </Link>
      }
    >
      <AuthCard>
        {loading ? (
          <div className="flex flex-col items-center py-8 text-center" role="status">
            <span className="mb-3 h-7 w-7 animate-spin rounded-full border-[3px] border-primary/25 border-t-primary" />
            <p className="text-[13px] text-muted">Validating your invitation…</p>
          </div>
        ) : loadError ? (
          <FormAlert tone="danger">{loadError}</FormAlert>
        ) : info && !info.valid ? (
          <div className="flex flex-col items-center py-2 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-warning-soft text-warning">
              <Clock className="h-7 w-7" />
            </div>
            <h2 className="font-display text-lg font-extrabold text-fg">This invitation isn&apos;t available</h2>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{info.reason || 'This invitation link is no longer valid.'}</p>
            <p className="mt-3 text-[13px] text-muted">Ask your workspace administrator to resend the invitation.</p>
            <Link href="/login" className="mt-5 inline-flex h-[42px] items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover">
              Go to sign in
            </Link>
          </div>
        ) : info?.valid ? (
          <div className="space-y-5">
            <div className="rounded-[14px] border border-border bg-surface-2 p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-[#7657F6] to-[#22D3EE] font-display text-lg font-extrabold text-white">
                  {(info.organizationName || 'V').slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[15px] font-bold text-fg">
                    <Building2 className="h-4 w-4 text-primary" /> {info.organizationName}
                  </p>
                  <dl className="mt-2 grid gap-1.5 text-[13px]">
                    <div className="flex items-center gap-2 text-muted">
                      <Mail className="h-3.5 w-3.5" /> Invited email: <span className="font-semibold text-fg-2">{info.email}</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted">
                      <ShieldCheck className="h-3.5 w-3.5" /> Role: <span className="font-semibold text-fg-2">{info.roleName}</span>
                    </div>
                    {info.expiresAt ? (
                      <div className="flex items-center gap-2 text-muted">
                        <Clock className="h-3.5 w-3.5" /> Expires: <span className="font-semibold text-fg-2">{formatDate(info.expiresAt, { time: true })}</span>
                      </div>
                    ) : null}
                  </dl>
                </div>
              </div>
            </div>

            {error ? <FormAlert tone="danger">{error}</FormAlert> : null}

            {info.existingUser ? (
              <div className="space-y-4">
                <FormAlert tone="info">
                  An account already exists for <strong>{info.email}</strong>. Sign in with that account to accept this invitation.
                </FormAlert>
                <Link
                  href={signInHref}
                  className="inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
                >
                  Sign in to accept <ArrowRight className="h-4 w-4" />
                </Link>
                <button type="button" onClick={() => void acceptAsExisting()} disabled={busy} className="w-full text-center text-[13px] font-semibold text-primary hover:underline disabled:opacity-60">
                  {busy ? 'Joining…' : "I'm already signed in — join this workspace now"}
                </button>
              </div>
            ) : (
              <form onSubmit={submitNew} noValidate className="space-y-4">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-fg-2">
                  <UserPlus className="h-4 w-4 text-primary" /> Create your account to join
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="First name" htmlFor="invite-first" error={errors.firstName} required>
                    <Input id="invite-first" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} invalid={Boolean(errors.firstName)} autoFocus />
                  </Field>
                  <Field label="Last name" htmlFor="invite-last" error={errors.lastName} required>
                    <Input id="invite-last" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} invalid={Boolean(errors.lastName)} />
                  </Field>
                </div>
                <Field label="Password" htmlFor="invite-password" error={errors.password} required hint="At least 8 characters and includes a number.">
                  <div className="relative">
                    <Input
                      id="invite-password"
                      type={show ? 'text' : 'password'}
                      autoComplete="new-password"
                      className="!pr-11"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      invalid={Boolean(errors.password)}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
                      aria-label={show ? 'Hide password' : 'Show password'}
                      aria-pressed={show}
                    >
                      {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </Field>
                <Field label="Confirm password" htmlFor="invite-confirm" error={errors.confirm} required>
                  <Input id="invite-confirm" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={Boolean(errors.confirm)} />
                </Field>
                <Button type="submit" className="w-full" loading={busy} rightIcon={<CheckCircle2 className="h-4 w-4" />}>
                  Accept invitation & create account
                </Button>
              </form>
            )}
          </div>
        ) : null}
      </AuthCard>
    </AuthShell>
  );
}
