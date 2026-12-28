'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, MailWarning, XCircle } from 'lucide-react';
import { AuthCard, AuthShell, FormAlert } from '@/components/auth/auth-shell';
import { api, errorMessage } from '@/lib/client/api';

type State = 'idle' | 'verifying' | 'success' | 'error' | 'missing';

export function VerifyEmailContent() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = React.useState<State>(token ? 'verifying' : 'missing');
  const [message, setMessage] = React.useState('');
  const [email, setEmail] = React.useState<string | null>(null);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (!token) {
      setState('missing');
      return;
    }
    if (started.current) return;
    started.current = true;
    setState('verifying');
    api<{ verified: boolean; email: string }>('/auth/verify-email', { method: 'POST', body: { token } })
      .then((res) => {
        setState('success');
        setEmail(res.email);
      })
      .catch((err) => {
        setState('error');
        setMessage(errorMessage(err));
      });
  }, [token]);

  return (
    <AuthShell
      title="Email verification"
      subtitle="We verify your email address so we can keep your account and workspace secure."
      footer={
        <Link href="/dashboard" className="font-semibold text-primary hover:underline">
          Go to dashboard
        </Link>
      }
    >
      <AuthCard>
        {state === 'verifying' ? (
          <div className="flex flex-col items-center py-6 text-center" role="status" aria-live="polite">
            <Loader2 className="mb-3 h-8 w-8 animate-spin text-primary" />
            <p className="text-sm font-semibold text-fg">Verifying your email address…</p>
            <p className="mt-1 text-[13px] text-muted">This only takes a moment.</p>
          </div>
        ) : null}

        {state === 'success' ? (
          <div className="flex flex-col items-center py-2 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h2 className="font-display text-lg font-extrabold text-fg">Email verified</h2>
            <p className="mt-1.5 text-sm text-muted">
              {email ? (
                <>
                  <strong className="text-fg-2">{email}</strong> is now confirmed on your account.
                </>
              ) : (
                'Your email address is now confirmed on your account.'
              )}
            </p>
            <Link
              href="/dashboard"
              className="mt-5 inline-flex h-[42px] items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              Continue to dashboard
            </Link>
          </div>
        ) : null}

        {state === 'missing' ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-warning-soft text-warning">
                <MailWarning className="h-7 w-7" />
              </div>
              <h2 className="font-display text-lg font-extrabold text-fg">Verification link missing</h2>
              <p className="mt-1.5 text-sm text-muted">
                Open the verification link from your inbox, or sign in and request a new verification email from Settings → Profile.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                href="/login"
                className="inline-flex h-[42px] items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover"
              >
                Sign in
              </Link>
            </div>
          </div>
        ) : null}

        {state === 'error' ? (
          <div className="space-y-4">
            <FormAlert tone="danger">
              <p className="flex items-center gap-2 font-semibold">
                <XCircle className="h-4 w-4" /> We could not verify this link
              </p>
              <p className="mt-1">{message}</p>
            </FormAlert>
            <p className="text-[13px] leading-relaxed text-muted">
              Verification links expire after 24 hours. Sign in and open <strong className="text-fg-2">Settings → Profile</strong> to send yourself a fresh link.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/login"
                className="inline-flex h-[42px] flex-1 items-center justify-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover"
              >
                Go to sign in
              </Link>
            </div>
          </div>
        ) : null}
      </AuthCard>
    </AuthShell>
  );
}
