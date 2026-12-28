'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeft, Check, Eye, EyeOff, KeyRound } from 'lucide-react';
import { AuthCard, AuthShell, FormAlert } from '@/components/auth/auth-shell';
import { Button, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';

function checks(pw: string) {
  return [
    { label: 'At least 8 characters', ok: pw.length >= 8 },
    { label: 'Contains a number', ok: /\d/.test(pw) },
    { label: 'Upper and lower case', ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
  ];
}

export function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get('token') || '';
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const missing = token.length < 10;
  const rules = checks(password);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrors({});
    const local: Record<string, string> = {};
    if (password.length < 8) local.password = 'Password must be at least 8 characters long.';
    else if (!/\d/.test(password)) local.password = 'Password must include at least one number.';
    if (confirm !== password) local.confirm = 'Passwords do not match.';
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      toast.success('Password updated. Sign in with your new password.');
      router.replace('/login?reset=1');
    } catch (err) {
      setError(errorMessage(err));
      const e2 = err as { errors?: Record<string, string> };
      if (e2.errors) setErrors(e2.errors);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Pick a strong password you haven't used before. You'll be signed out of all other devices."
      footer={
        <Link href="/login" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" /> Back to sign in
        </Link>
      }
    >
      <AuthCard>
        {missing ? (
          <div className="space-y-4">
            <FormAlert tone="warning">
              <p className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" /> This reset link is incomplete
              </p>
              <p className="mt-1">The reset token is missing or malformed. Request a new password reset email to continue.</p>
            </FormAlert>
            <Link
              href="/forgot-password"
              className="inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              Request a new reset link
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
            <Field label="New password" htmlFor="reset-password" error={errors.password} required>
              <div className="relative">
                <Input
                  id="reset-password"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="!pr-11"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  invalid={Boolean(errors.password)}
                  disabled={busy}
                  autoFocus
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
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {rules.map((c) => (
                  <li key={c.label} className={cn('flex items-center gap-1 text-[12px]', c.ok ? 'text-success' : 'text-muted')}>
                    <Check className={cn('h-3.5 w-3.5', c.ok ? 'opacity-100' : 'opacity-30')} aria-hidden="true" />
                    {c.label}
                  </li>
                ))}
              </ul>
            </Field>
            <Field label="Confirm new password" htmlFor="reset-confirm" error={errors.confirm} required>
              <Input
                id="reset-confirm"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                invalid={Boolean(errors.confirm)}
                disabled={busy}
              />
            </Field>
            <Button type="submit" className="w-full" loading={busy} leftIcon={<KeyRound className="h-4 w-4" />}>
              Update password
            </Button>
          </form>
        )}
      </AuthCard>
    </AuthShell>
  );
}
