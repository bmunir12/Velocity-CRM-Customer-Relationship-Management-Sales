'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, MailCheck, Send } from 'lucide-react';
import { AuthCard, AuthShell, FormAlert } from '@/components/auth/auth-shell';
import { Button, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';

interface ForgotResponse {
  message: string;
  delivered: boolean;
  resetUrl: string | null;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ForgotResponse | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFieldError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    try {
      const res = await api<ForgotResponse>('/auth/forgot-password', { method: 'POST', body: { email: email.trim() } });
      setResult(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={result ? 'Check your inbox' : 'Reset your password'}
      subtitle={
        result
          ? 'We have sent instructions to the email address you provided.'
          : 'Enter the email address linked to your account and we will send you a secure link to choose a new password.'
      }
      footer={
        <Link href="/login" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" /> Back to sign in
        </Link>
      }
    >
      <AuthCard>
        {result ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-success-soft text-success">
                <MailCheck className="h-7 w-7" />
              </div>
              <p className="text-sm leading-relaxed text-fg-2">{result.message}</p>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">
                The link expires in 60 minutes and can only be used once. If you don&apos;t see the email, check your spam folder.
              </p>
            </div>
            {result.resetUrl && !result.delivered ? (
              <FormAlert tone="info">
                <p className="font-semibold">Development mode — email delivery is not configured.</p>
                <p className="mt-1">Use the secure link below to continue resetting your password:</p>
                <a href={result.resetUrl} className="mt-2 inline-block break-all font-semibold underline">
                  {result.resetUrl}
                </a>
              </FormAlert>
            ) : null}
            <Button variant="secondary" className="w-full" onClick={() => { setResult(null); setEmail(''); }}>
              Send to a different email
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
            <Field label="Email address" htmlFor="forgot-email" error={fieldError} required>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                invalid={Boolean(fieldError)}
                disabled={busy}
                autoFocus
              />
            </Field>
            <Button type="submit" className="w-full" loading={busy} leftIcon={<Send className="h-4 w-4" />}>
              Send reset instructions
            </Button>
          </form>
        )}
      </AuthCard>
    </AuthShell>
  );
}
