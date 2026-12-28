'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { AuthCard, AuthShell, FormAlert } from '@/components/auth/auth-shell';
import { Button, Checkbox, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';

export function TwoFactorForm() {
  const params = useSearchParams();
  const router = useRouter();
  const challengeToken = params.get('token') || '';
  const next = params.get('next');
  const initialRemember = params.get('remember') === '1';
  const [mode, setMode] = React.useState<'totp' | 'recovery'>('totp');
  const [code, setCode] = React.useState('');
  const [recoveryCode, setRecoveryCode] = React.useState('');
  const [remember, setRemember] = React.useState(initialRemember);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const missing = challengeToken.length < 10;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'totp' && !/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    if (mode === 'recovery' && recoveryCode.trim().length < 6) {
      setError('Enter one of your recovery codes.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'totp') {
        await api('/auth/2fa/verify', { method: 'POST', body: { challengeToken, code: code.trim(), rememberMe: remember } });
      } else {
        await api('/auth/2fa/recovery', { method: 'POST', body: { challengeToken, recoveryCode: recoveryCode.trim(), rememberMe: remember } });
      }
      toast.success('Identity confirmed. Welcome back!');
      const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
      router.replace(safeNext);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Two-factor verification"
      subtitle="Your account is protected with two-factor authentication. Confirm it's really you to continue."
      footer={
        <Link href="/login" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" /> Use a different account
        </Link>
      }
    >
      <AuthCard>
        {missing ? (
          <FormAlert tone="warning">
            This verification session is missing. Please{' '}
            <Link href="/login" className="font-semibold underline">
              sign in again
            </Link>{' '}
            to receive a new prompt.
          </FormAlert>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            <div className="flex items-center gap-3 rounded-[12px] border border-border bg-surface-2 px-3.5 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <p className="text-[13px] leading-snug text-fg-2">
                {mode === 'totp' ? 'Open your authenticator app and enter the current 6-digit code.' : 'Enter one of the single-use recovery codes you saved when enabling two-factor authentication.'}
              </p>
            </div>

            {error ? <FormAlert tone="danger">{error}</FormAlert> : null}

            {mode === 'totp' ? (
              <Field label="Authentication code" htmlFor="totp-code" required hint="Codes refresh every 30 seconds.">
                <Input
                  id="totp-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="!h-12 text-center font-display text-[22px] font-bold tracking-[0.5em]"
                  placeholder="000000"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={busy}
                  autoFocus
                />
              </Field>
            ) : (
              <Field label="Recovery code" htmlFor="recovery-code" required hint="Each recovery code can only be used once.">
                <Input
                  id="recovery-code"
                  autoComplete="off"
                  className="font-mono"
                  placeholder="XXXX-XXXX"
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  disabled={busy}
                  autoFocus
                />
              </Field>
            )}

            <Checkbox checked={remember} onChange={setRemember} label="Keep me signed in on this device" disabled={busy} />

            <Button type="submit" className="w-full" loading={busy} leftIcon={<KeyRound className="h-4 w-4" />}>
              Verify and sign in
            </Button>

            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === 'totp' ? 'recovery' : 'totp'));
                setError(null);
              }}
              className="w-full text-center text-[13px] font-semibold text-primary hover:underline"
            >
              {mode === 'totp' ? 'Use a recovery code instead' : 'Use your authenticator app instead'}
            </button>
          </form>
        )}
      </AuthCard>
    </AuthShell>
  );
}
