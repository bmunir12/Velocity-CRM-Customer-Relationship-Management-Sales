'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, CheckCircle2, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { AuthCard, AuthShell, FormAlert } from '@/components/auth/auth-shell';
import { Button, Checkbox, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';

interface LoginResponse {
  twoFactorRequired: boolean;
  challengeToken?: string;
  hasOrganization?: boolean;
  organization?: { name: string } | null;
}

const DEMO_ACCOUNTS = [
  { label: 'Owner', email: 'owner@velocitycrm.test' },
  { label: 'Sales Manager', email: 'manager@velocitycrm.test' },
  { label: 'Sales Rep', email: 'rep@velocitycrm.test' },
];

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [remember, setRemember] = React.useState(true);
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [resetDone, setResetDone] = React.useState(false);
  const [registered, setRegistered] = React.useState(false);

  React.useEffect(() => {
    setResetDone(params.get('reset') === '1');
    setRegistered(params.get('registered') === '1');
  }, [params]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrors({});
    const local: Record<string, string> = {};
    if (!email.trim()) local.email = 'Enter your email address.';
    if (!password) local.password = 'Enter your password.';
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setBusy(true);
    try {
      const res = await api<LoginResponse>('/auth/login', { method: 'POST', body: { email: email.trim(), password, rememberMe: remember } });
      if (res.twoFactorRequired && res.challengeToken) {
        const target = `/two-factor?token=${encodeURIComponent(res.challengeToken)}${remember ? '&remember=1' : ''}${next ? `&next=${encodeURIComponent(next)}` : ''}`;
        router.push(target);
        return;
      }
      toast.success(res.organization ? `Welcome back! Signed in to ${res.organization.name}.` : 'Signed in successfully.');
      const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
      router.replace(safeNext);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      const e = err as { errors?: Record<string, string> };
      if (e.errors) setErrors(e.errors);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to your workspace to pick up where you left off."
      footer={
        <>
          New to Velocity CRM?{' '}
          <Link href="/register" className="font-semibold text-primary hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <AuthCard>
        <form onSubmit={submit} noValidate className="space-y-4">
          {resetDone ? <FormAlert tone="success">Your password has been updated. Sign in with your new password.</FormAlert> : null}
          {registered ? <FormAlert tone="success">Your account is ready. Sign in to open your workspace.</FormAlert> : null}
          {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
          <Field label="Work email" htmlFor="login-email" error={errors.email} required>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                className="!pl-9"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                invalid={Boolean(errors.email)}
                disabled={busy}
                autoFocus
              />
            </div>
          </Field>
          <Field label="Password" htmlFor="login-password" error={errors.password} required>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <Input
                id="login-password"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                className="!pl-9 !pr-11"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                invalid={Boolean(errors.password)}
                disabled={busy}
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
          <div className="flex items-center justify-between gap-3">
            <Checkbox checked={remember} onChange={setRemember} label="Keep me signed in" disabled={busy} />
            <Link href="/forgot-password" className="text-[13px] font-semibold text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <Button type="submit" className="w-full" loading={busy} rightIcon={<ArrowRight className="h-4 w-4" />}>
            Sign in
          </Button>
        </form>
      </AuthCard>

      {process.env.NODE_ENV !== 'production' ? (
        <div className="mt-5 rounded-[14px] border border-dashed border-border-strong bg-surface-2/60 p-4">
          <p className="text-[12px] font-bold uppercase tracking-wider text-muted">Demo accounts · password Demo@12345</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => {
                  setEmail(a.email);
                  setPassword('Demo@12345');
                  setErrors({});
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-fg-2 transition-colors hover:border-primary hover:text-primary"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> {a.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-muted">Click a role to fill the form, then press Sign in.</p>
        </div>
      ) : null}
    </AuthShell>
  );
}
