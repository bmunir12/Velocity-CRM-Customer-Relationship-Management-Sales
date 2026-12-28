'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, Building2, Check, Eye, EyeOff } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { Button, Field, Input, Select } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';
import { CURRENCIES, INDUSTRIES, TIMEZONES } from '@/lib/constants';
import { cn } from '@/lib/client/format';

interface RegisterResponse {
  organization: { id: string; name: string };
  verification?: { delivered?: boolean; url?: string | null };
}

const STEPS = [
  { title: 'Create your workspace', body: 'Your own isolated organization with pipelines, roles and settings ready to go.' },
  { title: 'Invite your team', body: 'Add sales reps, managers and admins with granular role-based permissions.' },
  { title: 'Start selling', body: 'Capture leads, move deals across the board and watch the forecast update live.' },
];

function passwordChecks(pw: string) {
  return [
    { label: 'At least 8 characters', ok: pw.length >= 8 },
    { label: 'Contains a number', ok: /\d/.test(pw) },
    { label: 'Upper and lower case', ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
  ];
}

export default function RegisterPage() {
  const router = useRouter();
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [organizationName, setOrganizationName] = React.useState('');
  const [industry, setIndustry] = React.useState('');
  const [country, setCountry] = React.useState('');
  const [currency, setCurrency] = React.useState('USD');
  const [timezone, setTimezone] = React.useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const checks = passwordChecks(password);
  const tzOptions = React.useMemo(() => {
    const list = TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES];
    return list.map((t) => ({ value: t, label: t.replace(/_/g, ' ') }));
  }, [timezone]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrors({});
    const local: Record<string, string> = {};
    if (!firstName.trim()) local.firstName = 'First name is required.';
    if (!lastName.trim()) local.lastName = 'Last name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) local.email = 'Enter a valid email address.';
    if (password.length < 8) local.password = 'Password must be at least 8 characters long.';
    else if (!/\d/.test(password)) local.password = 'Password must include at least one number.';
    if (!organizationName.trim()) local.organizationName = 'Organization name is required.';
    if (Object.keys(local).length > 0) {
      setErrors(local);
      return;
    }
    setBusy(true);
    try {
      const res = await api<RegisterResponse>('/auth/register', {
        method: 'POST',
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          password,
          organizationName: organizationName.trim(),
          industry: industry || null,
          country: country.trim() || null,
          currency,
          timezone,
        },
      });
      toast.success('Workspace created. Welcome to Velocity CRM!');
      const token = res.verification?.url ? new URL(res.verification.url, window.location.origin).searchParams.get('token') : null;
      if (token && !res.verification?.delivered) {
        router.replace(`/verify-email?token=${encodeURIComponent(token)}`);
      } else {
        router.replace('/dashboard');
      }
      router.refresh();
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
      wide
      title="Start your 14-day journey to faster sales"
      subtitle="Create your account and workspace. No credit card required — everything is set up for you in seconds."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="vc-panel p-6 sm:p-7">
          <form onSubmit={submit} noValidate className="space-y-5">
            {error ? (
              <div role="alert" className="rounded-[10px] border border-danger/30 bg-danger-soft px-3.5 py-3 text-[13px] text-danger">
                {error}
              </div>
            ) : null}

            <fieldset className="space-y-4">
              <legend className="mb-1 text-[12px] font-bold uppercase tracking-wider text-muted">Your details</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First name" htmlFor="reg-first" error={errors.firstName} required>
                  <Input id="reg-first" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} invalid={Boolean(errors.firstName)} placeholder="Ayesha" autoFocus />
                </Field>
                <Field label="Last name" htmlFor="reg-last" error={errors.lastName} required>
                  <Input id="reg-last" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} invalid={Boolean(errors.lastName)} placeholder="Khan" />
                </Field>
              </div>
              <Field label="Work email" htmlFor="reg-email" error={errors.email} required>
                <Input id="reg-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} invalid={Boolean(errors.email)} placeholder="you@company.com" />
              </Field>
              <Field label="Password" htmlFor="reg-password" error={errors.password} required>
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="!pr-11"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    invalid={Boolean(errors.password)}
                    placeholder="Create a strong password"
                    aria-describedby="reg-password-rules"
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
                <ul id="reg-password-rules" className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  {checks.map((c) => (
                    <li key={c.label} className={cn('flex items-center gap-1 text-[12px]', c.ok ? 'text-success' : 'text-muted')}>
                      <Check className={cn('h-3.5 w-3.5', c.ok ? 'opacity-100' : 'opacity-30')} aria-hidden="true" />
                      {c.label}
                      <span className="sr-only">{c.ok ? '— met' : '— not met'}</span>
                    </li>
                  ))}
                </ul>
              </Field>
            </fieldset>

            <fieldset className="space-y-4">
              <legend className="mb-1 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-muted">
                <Building2 className="h-3.5 w-3.5" /> Your workspace
              </legend>
              <Field label="Organization name" htmlFor="reg-org" error={errors.organizationName} required>
                <Input id="reg-org" autoComplete="organization" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} invalid={Boolean(errors.organizationName)} placeholder="Northwind Traders" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Industry" htmlFor="reg-industry" error={errors.industry}>
                  <Select id="reg-industry" value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Select industry" options={INDUSTRIES.map((i) => ({ value: i, label: i }))} />
                </Field>
                <Field label="Country" htmlFor="reg-country" error={errors.country}>
                  <Input id="reg-country" autoComplete="country-name" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="United States" />
                </Field>
                <Field label="Currency" htmlFor="reg-currency" error={errors.currency} required>
                  <Select id="reg-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} options={CURRENCIES.map((c) => ({ value: c.code, label: c.label }))} />
                </Field>
                <Field label="Timezone" htmlFor="reg-tz" error={errors.timezone} required>
                  <Select id="reg-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)} options={tzOptions} />
                </Field>
              </div>
            </fieldset>

            <Button type="submit" size="lg" className="w-full" loading={busy} rightIcon={<ArrowRight className="h-4 w-4" />}>
              Create my workspace
            </Button>
            <p className="text-center text-[12px] leading-relaxed text-muted">
              By creating an account you agree to use Velocity CRM responsibly and keep your workspace data secure.
            </p>
          </form>
        </div>

        <div className="hidden flex-col gap-3 lg:flex">
          {STEPS.map((s, i) => (
            <div key={s.title} className="rounded-[14px] border border-border bg-surface-2/70 p-4">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary-soft text-[12px] font-extrabold text-primary">{i + 1}</span>
              <p className="mt-2.5 text-[13.5px] font-bold text-fg">{s.title}</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </div>
    </AuthShell>
  );
}
