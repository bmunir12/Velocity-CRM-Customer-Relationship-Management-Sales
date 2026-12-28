'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  Copy,
  Download,
  KeyRound,
  Laptop,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  UserRound,
} from 'lucide-react';
import { Avatar, Badge, Button, ConfirmDialog, Field, Input, Modal, Select, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { TIMEZONES } from '@/lib/constants';
import type { SettingsTabProps } from '../settings-client';
import { Panel, copyText } from './shared';

interface SessionRow {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

interface SetupResponse {
  secret: string;
  otpauthUri: string;
  issuer: string;
  account: string;
}

function describeAgent(ua: string | null): { browser: string; os: string; mobile: boolean } {
  if (!ua) return { browser: 'Unknown browser', os: 'Unknown device', mobile: false };
  const mobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  let browser = 'Browser';
  if (/Edg\//.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  let os = 'Unknown OS';
  if (/Windows/.test(ua)) os = 'Windows';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  return { browser, os, mobile };
}

export default function ProfileTab({ onNavigate }: SettingsTabProps) {
  const router = useRouter();
  const { me, refreshMe } = useAuth();
  const user = me?.user;

  // ---------------- Profile form ----------------
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [jobTitle, setJobTitle] = React.useState('');
  const [timezone, setTimezone] = React.useState('UTC');
  const [avatarUrl, setAvatarUrl] = React.useState('');
  const [profileErrors, setProfileErrors] = React.useState<Record<string, string>>({});
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [emailNotice, setEmailNotice] = React.useState<{ delivered: boolean; url: string | null; email: string } | null>(null);

  React.useEffect(() => {
    if (!user) return;
    setFirstName(user.firstName || '');
    setLastName(user.lastName || '');
    setEmail(user.email || '');
    setPhone(user.phone || '');
    setJobTitle(user.jobTitle || '');
    setTimezone(user.timezone || 'UTC');
    setAvatarUrl(user.avatarUrl || '');
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const timezoneOptions = React.useMemo(() => {
    const set = new Set<string>(TIMEZONES as readonly string[]);
    if (timezone) set.add(timezone);
    const local = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
    if (local) set.add(local);
    return Array.from(set);
  }, [timezone]);

  const profileDirty =
    Boolean(user) &&
    (firstName !== (user!.firstName || '') ||
      lastName !== (user!.lastName || '') ||
      email !== (user!.email || '') ||
      phone !== (user!.phone || '') ||
      jobTitle !== (user!.jobTitle || '') ||
      timezone !== (user!.timezone || 'UTC') ||
      avatarUrl !== (user!.avatarUrl || ''));

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    setProfileErrors({});
    setEmailNotice(null);
    try {
      const res = await api<{ user: { email: string }; emailChanged: boolean; verification: { delivered: boolean; url: string | null } | null }>('/auth/me', {
        method: 'PATCH',
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          phone: phone.trim() || null,
          jobTitle: jobTitle.trim() || null,
          timezone,
          avatarUrl: avatarUrl.trim() || null,
        },
      });
      await refreshMe();
      toast.success('Profile updated.');
      if (res.emailChanged) {
        setEmailNotice({ delivered: Boolean(res.verification?.delivered), url: res.verification?.url ?? null, email: res.user.email });
        if (res.verification?.delivered) toast.info('We sent a verification link to your new email address.');
      }
    } catch (err) {
      applyApiError(err, setProfileErrors, setProfileError, 'Unable to update your profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  // ---------------- Password form ----------------
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [pwErrors, setPwErrors] = React.useState<Record<string, string>>({});
  const [pwError, setPwError] = React.useState<string | null>(null);
  const [savingPw, setSavingPw] = React.useState(false);

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwErrors({});
    if (newPassword !== confirmPassword) {
      setPwErrors({ confirmPassword: 'The passwords do not match.' });
      setPwError('Your new password and confirmation do not match.');
      return;
    }
    setSavingPw(true);
    try {
      const res = await api<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      toast.success(res.message || 'Password changed.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      refreshSessions();
    } catch (err) {
      applyApiError(err, setPwErrors, setPwError, 'Unable to change your password.');
    } finally {
      setSavingPw(false);
    }
  };

  // ---------------- Sessions ----------------
  const sessionsRes = useApi<SessionRow[]>('/auth/sessions');
  const sessions = React.useMemo(() => sessionsRes.data ?? [], [sessionsRes.data]);
  const refreshSessions = sessionsRes.refresh;
  const [revoking, setRevoking] = React.useState<string | null>(null);
  const [revokeOthersOpen, setRevokeOthersOpen] = React.useState(false);
  const [revokeCurrent, setRevokeCurrent] = React.useState<SessionRow | null>(null);

  const revokeSession = async (s: SessionRow) => {
    setRevoking(s.id);
    try {
      const res = await api<{ wasCurrent?: boolean }>(`/auth/sessions/${s.id}`, { method: 'DELETE' });
      if (res.wasCurrent || s.current) {
        toast.success('Signed out of this device.');
        router.replace('/login');
        router.refresh();
        return;
      }
      toast.success('Session revoked.');
      sessionsRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRevoking(null);
      setRevokeCurrent(null);
    }
  };

  const revokeOthers = async () => {
    setRevoking('others');
    try {
      const res = await api<{ revoked: number }>('/auth/sessions', { method: 'DELETE' });
      toast.success(res.revoked > 0 ? `Signed out ${res.revoked} other session${res.revoked === 1 ? '' : 's'}.` : 'No other sessions were active.');
      setRevokeOthersOpen(false);
      sessionsRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRevoking(null);
    }
  };

  // ---------------- Two-factor authentication ----------------
  const twoFactorEnabled = Boolean(user?.twoFactorEnabled);
  const [twoFaMode, setTwoFaMode] = React.useState<'setup' | 'disable' | 'regenerate' | null>(null);
  const [setupData, setSetupData] = React.useState<SetupResponse | null>(null);
  const [setupCode, setSetupCode] = React.useState('');
  const [twoFaPassword, setTwoFaPassword] = React.useState('');
  const [twoFaErrors, setTwoFaErrors] = React.useState<Record<string, string>>({});
  const [twoFaError, setTwoFaError] = React.useState<string | null>(null);
  const [twoFaBusy, setTwoFaBusy] = React.useState(false);
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);
  const [startingSetup, setStartingSetup] = React.useState(false);

  const startSetup = async () => {
    setStartingSetup(true);
    setTwoFaErrors({});
    setTwoFaError(null);
    try {
      const res = await api<SetupResponse>('/auth/2fa/setup', { method: 'POST' });
      setSetupData(res);
      setSetupCode('');
      setRecoveryCodes(null);
      setTwoFaMode('setup');
    } catch (err) {
      toast.error(errorMessage(err));
      void refreshMe();
    } finally {
      setStartingSetup(false);
    }
  };

  const closeTwoFa = () => {
    const wasEnabled = recoveryCodes && twoFactorEnabled;
    setTwoFaMode(null);
    setSetupData(null);
    setSetupCode('');
    setTwoFaPassword('');
    setTwoFaErrors({});
    setTwoFaError(null);
    setRecoveryCodes(null);
    if (wasEnabled) void refreshMe();
  };

  const submitSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupData) return;
    setTwoFaErrors({});
    setTwoFaError(null);
    setTwoFaBusy(true);
    try {
      const res = await api<{ recoveryCodes: string[] }>('/auth/2fa/enable', {
        method: 'POST',
        body: { code: setupCode.trim(), secret: setupData.secret },
      });
      setRecoveryCodes(res.recoveryCodes);
      toast.success('Two-factor authentication is now enabled.');
      void refreshMe();
    } catch (err) {
      applyApiError(err, setTwoFaErrors, setTwoFaError, 'Unable to enable two-factor authentication.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const submitDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaErrors({});
    setTwoFaError(null);
    setTwoFaBusy(true);
    try {
      await api('/auth/2fa/disable', { method: 'POST', body: { password: twoFaPassword, code: setupCode.trim() } });
      toast.success('Two-factor authentication has been turned off.');
      setTwoFaMode(null);
      setTwoFaPassword('');
      setSetupCode('');
      await refreshMe();
    } catch (err) {
      applyApiError(err, setTwoFaErrors, setTwoFaError, 'Unable to disable two-factor authentication.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const submitRegenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaErrors({});
    setTwoFaError(null);
    setTwoFaBusy(true);
    try {
      const res = await api<{ recoveryCodes: string[] }>('/auth/2fa/recovery-codes', { method: 'POST', body: { password: twoFaPassword } });
      setRecoveryCodes(res.recoveryCodes);
      toast.success('New recovery codes generated. Previous codes no longer work.');
    } catch (err) {
      applyApiError(err, setTwoFaErrors, setTwoFaError, 'Unable to regenerate recovery codes.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const downloadRecovery = () => {
    if (!recoveryCodes) return;
    const content = [
      'Velocity CRM — two-factor recovery codes',
      `Account: ${user?.email ?? ''}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Each code can be used once if you lose access to your authenticator app.',
      '',
      ...recoveryCodes,
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'velocity-crm-recovery-codes.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const otherSessions = sessions.filter((s) => !s.current).length;

  return (
    <div className="space-y-4">
      {/* Profile */}
      <Panel
        icon={<UserRound className="h-4 w-4" />}
        title="Personal information"
        description="Your name, contact details and how dates and times are shown to you. Changing your email requires re-verification."
      >
        <form onSubmit={saveProfile} noValidate>
          <FormError message={profileError} />
          {emailNotice ? (
            <div role="status" className="mb-3 rounded-[10px] border border-info/30 bg-info-soft px-3.5 py-2.5 text-[13px] text-fg-2">
              <p className="font-bold text-fg">Verify your new email address</p>
              {emailNotice.delivered ? (
                <p className="mt-0.5">We sent a verification link to {emailNotice.email}. Follow it to finish the change.</p>
              ) : emailNotice.url ? (
                <p className="mt-0.5">
                  SMTP isn&apos;t configured, so the email couldn&apos;t be sent. Use this development link to verify:{' '}
                  <Link href={emailNotice.url.replace(/^https?:\/\/[^/]+/, '')} className="font-semibold text-primary hover:underline">
                    verify email now →
                  </Link>
                </p>
              ) : (
                <p className="mt-0.5">We couldn&apos;t deliver the verification email. Check Settings → Email &amp; SMTP, then resend it from the sign-in page.</p>
              )}
            </div>
          ) : null}

          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[12px] border border-border bg-surface-2/50 px-3 py-3">
            <Avatar name={`${firstName} ${lastName}`.trim() || user?.email || 'User'} src={avatarUrl || user?.avatarUrl || undefined} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-bold text-fg">
                {`${firstName} ${lastName}`.trim() || 'Your name'}
                {user?.emailVerifiedAt ? (
                  <Badge tone="success" className="ml-2">
                    <BadgeCheck className="mr-1 h-3 w-3" /> Email verified
                  </Badge>
                ) : (
                  <Badge tone="warning" className="ml-2">Email not verified</Badge>
                )}
              </p>
              <p className="text-[12px] text-muted">Member since {user?.createdAt ? formatDateTime(user.createdAt).split(',')[0] : '—'}</p>
            </div>
            <Badge tone="primary">{me?.membership?.roleName ?? 'Member'}</Badge>
          </div>

          <FormGrid>
            <Field label="First name" htmlFor="profile-first" required error={profileErrors.firstName}>
              <Input id="profile-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={80} autoComplete="given-name" />
            </Field>
            <Field label="Last name" htmlFor="profile-last" required error={profileErrors.lastName}>
              <Input id="profile-last" value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={80} autoComplete="family-name" />
            </Field>
            <Field label="Email address" htmlFor="profile-email" required error={profileErrors.email} hint="Used to sign in and receive notifications.">
              <Input id="profile-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <Field label="Phone" htmlFor="profile-phone" error={profileErrors.phone}>
              <Input id="profile-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} autoComplete="tel" />
            </Field>
            <Field label="Job title" htmlFor="profile-title" error={profileErrors.jobTitle}>
              <Input id="profile-title" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} maxLength={120} placeholder="e.g. Account Executive" />
            </Field>
            <Field label="Timezone" htmlFor="profile-tz" error={profileErrors.timezone} hint="Used for reminders, due dates and reports.">
              <Select id="profile-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Avatar image URL" htmlFor="profile-avatar" error={profileErrors.avatarUrl} hint="Optional — paste a public https image link or a data URI." className="sm:col-span-2">
              <Input id="profile-avatar" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://example.com/photo.jpg" />
            </Field>
          </FormGrid>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3.5">
            {profileDirty ? <span className="mr-auto text-[12px] font-medium text-warning">You have unsaved changes.</span> : null}
            <Button
              type="button"
              variant="secondary"
              disabled={!profileDirty || savingProfile}
              onClick={() => {
                if (!user) return;
                setFirstName(user.firstName || '');
                setLastName(user.lastName || '');
                setEmail(user.email || '');
                setPhone(user.phone || '');
                setJobTitle(user.jobTitle || '');
                setTimezone(user.timezone || 'UTC');
                setAvatarUrl(user.avatarUrl || '');
                setProfileErrors({});
                setProfileError(null);
              }}
            >
              Reset
            </Button>
            <Button type="submit" loading={savingProfile} disabled={!profileDirty}>
              Save profile
            </Button>
          </div>
        </form>
      </Panel>

      {/* Password */}
      <Panel icon={<KeyRound className="h-4 w-4" />} title="Password" description="Use at least 8 characters. Signing out of your other sessions happens automatically after a password change.">
        <form onSubmit={savePassword} noValidate>
          <FormError message={pwError} />
          <FormGrid cols={3}>
            <Field label="Current password" htmlFor="pw-current" required error={pwErrors.currentPassword}>
              <Input id="pw-current" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
            </Field>
            <Field label="New password" htmlFor="pw-new" required error={pwErrors.newPassword}>
              <Input id="pw-new" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="Confirm new password" htmlFor="pw-confirm" required error={pwErrors.confirmPassword}>
              <Input id="pw-confirm" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
            </Field>
          </FormGrid>
          <div className="mt-4 flex justify-end border-t border-border pt-3.5">
            <Button type="submit" loading={savingPw} disabled={!currentPassword || !newPassword || !confirmPassword} leftIcon={<KeyRound className="h-4 w-4" />}>
              Update password
            </Button>
          </div>
        </form>
      </Panel>

      {/* Two-factor */}
      <Panel
        icon={<ShieldCheck className="h-4 w-4" />}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Two-factor authentication
            {twoFactorEnabled ? <Badge tone="success">Enabled</Badge> : <Badge tone="muted">Off</Badge>}
          </span>
        }
        description="Protect your account with a time-based one-time code from an authenticator app such as Google Authenticator, 1Password or Authy."
      >
        {twoFactorEnabled ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex max-w-xl items-start gap-2 text-[13px] leading-relaxed text-fg-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              Two-factor authentication is active. You&apos;ll be asked for a code from your authenticator app each time you sign in. Recovery codes can be used once if you lose your device.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => {
                  setTwoFaMode('regenerate');
                  setTwoFaPassword('');
                  setSetupCode('');
                  setTwoFaErrors({});
                  setTwoFaError(null);
                }}
              >
                Regenerate recovery codes
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<ShieldOff className="h-3.5 w-3.5" />}
                onClick={() => {
                  setTwoFaMode('disable');
                  setTwoFaPassword('');
                  setSetupCode('');
                  setTwoFaErrors({});
                  setTwoFaError(null);
                }}
                className="!text-danger hover:!border-danger/40 hover:!bg-danger-soft"
              >
                Turn off 2FA
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex max-w-xl items-start gap-2 text-[13px] leading-relaxed text-fg-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              Two-factor authentication is turned off. We strongly recommend enabling it to keep your account secure.
            </p>
            <Button leftIcon={<ShieldCheck className="h-4 w-4" />} onClick={() => void startSetup()} loading={startingSetup}>
              Enable two-factor
            </Button>
          </div>
        )}
      </Panel>

      {/* Sessions */}
      <Panel
        icon={<Laptop className="h-4 w-4" />}
        title="Active sessions"
        description="Devices currently signed in to your account. Revoke any session you don't recognise."
        actions={
          <Button variant="secondary" size="sm" leftIcon={<LogOut className="h-3.5 w-3.5" />} onClick={() => setRevokeOthersOpen(true)} disabled={otherSessions === 0 || sessionsRes.loading}>
            Sign out other sessions{otherSessions > 0 ? ` (${otherSessions})` : ''}
          </Button>
        }
      >
        {sessionsRes.loading && !sessionsRes.data ? (
          <div className="space-y-2">
            <Skeleton className="h-[62px] w-full rounded-[12px]" />
            <Skeleton className="h-[62px] w-full rounded-[12px]" />
          </div>
        ) : sessionsRes.error && !sessionsRes.data ? (
          <ErrorBlock message={sessionsRes.error} onRetry={sessionsRes.refresh} />
        ) : sessions.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-border px-3 py-5 text-center text-[13px] text-muted">No active sessions were found for this account.</p>
        ) : (
          <ul className="space-y-2">
            {sessions.map((s) => {
              const agent = describeAgent(s.userAgent);
              const DeviceIcon = agent.mobile ? Smartphone : Monitor;
              return (
                <li
                  key={s.id}
                  className={cn(
                    'flex flex-wrap items-center gap-3 rounded-[12px] border px-3 py-3',
                    s.current ? 'border-primary/35 bg-primary-soft/25' : 'border-border bg-surface',
                  )}
                >
                  <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]', s.current ? 'bg-primary-soft text-primary' : 'bg-surface-3 text-fg-2')}>
                    <DeviceIcon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-bold text-fg">
                      {agent.browser} on {agent.os}
                      {s.current ? <Badge tone="primary">This device</Badge> : null}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      IP {s.ipAddress || 'unknown'} · signed in {relativeTime(s.createdAt)} · last active {relativeTime(s.lastSeenAt)} · expires {formatDateTime(s.expiresAt)}
                    </p>
                    {s.userAgent ? (
                      <p className="mt-0.5 truncate text-[12px] text-muted" title={s.userAgent}>
                        {s.userAgent}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<LogOut className="h-3.5 w-3.5" />}
                    loading={revoking === s.id}
                    onClick={() => setRevokeCurrent(s)}
                  >
                    {s.current ? 'Sign out' : 'Revoke'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <p className="px-1 text-[12px] text-muted">
        Looking for workspace-wide options? Head to{' '}
        <button type="button" className="font-semibold text-primary hover:underline" onClick={() => onNavigate('organization')}>
          Organization
        </button>{' '}
        or{' '}
        <button type="button" className="font-semibold text-primary hover:underline" onClick={() => onNavigate('security')}>
          Security policies
        </button>
        .
      </p>

      {/* ---------------- 2FA: setup / disable / regenerate / codes ---------------- */}
      <Modal
        open={twoFaMode === 'setup'}
        onClose={closeTwoFa}
        size="md"
        title={recoveryCodes ? 'Save your recovery codes' : 'Set up two-factor authentication'}
        description={
          recoveryCodes
            ? 'Store these codes somewhere safe. Each code can be used once to sign in if you lose access to your authenticator app.'
            : 'Add Velocity CRM to your authenticator app, then enter the 6-digit code it shows to finish setup.'
        }
        footer={
          recoveryCodes ? (
            <>
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={downloadRecovery}>
                Download .txt
              </Button>
              <Button leftIcon={<Check className="h-4 w-4" />} onClick={closeTwoFa}>
                I&apos;ve saved these codes
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={closeTwoFa} disabled={twoFaBusy}>
                Cancel
              </Button>
              <Button type="submit" form="twofa-enable-form" loading={twoFaBusy} disabled={setupCode.trim().length < 6}>
                Verify &amp; enable
              </Button>
            </>
          )
        }
      >
        {recoveryCodes ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {recoveryCodes.map((code) => (
                <code key={code} className="rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-center font-mono text-[13.5px] font-bold tracking-wider text-fg">
                  {code}
                </code>
              ))}
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Copy className="h-3.5 w-3.5" />}
              onClick={async () => {
                const ok = await copyText(recoveryCodes.join('\n'));
                if (ok) toast.success('Recovery codes copied to the clipboard.');
                else toast.error('Could not copy automatically — select the codes and copy them manually.');
              }}
            >
              Copy all codes
            </Button>
            <p className="text-[12px] leading-relaxed text-muted">
              These codes will not be shown again. If you lose both your authenticator device and these codes you may be locked out of your account.
            </p>
          </div>
        ) : setupData ? (
          <form id="twofa-enable-form" onSubmit={submitSetup} noValidate className="space-y-4">
            <FormError message={twoFaError} />
            <ol className="space-y-4">
              <li>
                <p className="mb-1.5 text-[13px] font-bold text-fg">
                  <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[12px] font-extrabold text-white">1</span>
                  Add this secret key to your authenticator app
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 rounded-[10px] border border-border bg-surface-2 px-3 py-2.5 text-center font-mono text-[14px] font-bold tracking-[0.12em] text-fg">{setupData.secret}</code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<Copy className="h-3.5 w-3.5" />}
                    onClick={async () => {
                      const ok = await copyText(setupData.secret);
                      if (ok) toast.success('Secret key copied.');
                      else toast.error('Could not copy the secret key.');
                    }}
                  >
                    Copy
                  </Button>
                </div>
                <details className="mt-2 rounded-[10px] border border-border bg-surface-2/50">
                  <summary className="cursor-pointer select-none px-3 py-2 text-[12.5px] font-semibold text-fg-2 hover:text-fg">Can&apos;t scan? Use the otpauth link</summary>
                  <div className="border-t border-border px-3 py-2.5">
                    <p className="mb-1.5 text-[12px] text-muted">
                      Account: <span className="font-semibold text-fg-2">{setupData.account}</span> · Issuer: <span className="font-semibold text-fg-2">{setupData.issuer}</span>
                    </p>
                    <code className="block break-all font-mono text-[12px] leading-relaxed text-fg-2">{setupData.otpauthUri}</code>
                  </div>
                </details>
              </li>
              <li>
                <p className="mb-1.5 text-[13px] font-bold text-fg">
                  <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[12px] font-extrabold text-white">2</span>
                  Enter the 6-digit code from the app
                </p>
                <Field label="Authentication code" htmlFor="twofa-setup-code" error={twoFaErrors.code} hint="The code refreshes every 30 seconds.">
                  <Input
                    id="twofa-setup-code"
                    value={setupCode}
                    onChange={(e) => setSetupCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="000000"
                    className="max-w-[180px] text-center font-mono text-[18px] font-bold tracking-[0.35em]"
                  />
                </Field>
              </li>
            </ol>
          </form>
        ) : (
          <p className="text-[13px] text-muted">Preparing your two-factor setup…</p>
        )}
      </Modal>

      <Modal
        open={twoFaMode === 'disable'}
        onClose={closeTwoFa}
        size="sm"
        title="Turn off two-factor authentication"
        description="Confirm your password and a current authenticator or recovery code. Your account will be less secure without 2FA."
        footer={
          <>
            <Button variant="secondary" onClick={closeTwoFa} disabled={twoFaBusy}>
              Cancel
            </Button>
            <Button type="submit" form="twofa-disable-form" variant="danger" loading={twoFaBusy} disabled={!twoFaPassword || setupCode.trim().length < 6}>
              Turn off 2FA
            </Button>
          </>
        }
      >
        <form id="twofa-disable-form" onSubmit={submitDisable} noValidate className="space-y-3.5">
          <FormError message={twoFaError} />
          <Field label="Your password" htmlFor="twofa-disable-pw" required error={twoFaErrors.password}>
            <Input id="twofa-disable-pw" type="password" value={twoFaPassword} onChange={(e) => setTwoFaPassword(e.target.value)} autoComplete="current-password" autoFocus />
          </Field>
          <Field label="Authenticator or recovery code" htmlFor="twofa-disable-code" required error={twoFaErrors.code}>
            <Input id="twofa-disable-code" value={setupCode} onChange={(e) => setSetupCode(e.target.value.trim())} autoComplete="one-time-code" placeholder="123456 or recovery code" />
          </Field>
        </form>
      </Modal>

      <Modal
        open={twoFaMode === 'regenerate'}
        onClose={closeTwoFa}
        size="sm"
        title={recoveryCodes ? 'Your new recovery codes' : 'Regenerate recovery codes'}
        description={
          recoveryCodes
            ? 'Previous recovery codes no longer work. Store these somewhere safe — they will not be shown again.'
            : 'Confirm your password to generate a fresh set of 10 recovery codes. All existing codes will stop working.'
        }
        footer={
          recoveryCodes ? (
            <>
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={downloadRecovery}>
                Download .txt
              </Button>
              <Button leftIcon={<Check className="h-4 w-4" />} onClick={closeTwoFa}>
                Done
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={closeTwoFa} disabled={twoFaBusy}>
                Cancel
              </Button>
              <Button type="submit" form="twofa-regen-form" loading={twoFaBusy} disabled={!twoFaPassword}>
                Generate new codes
              </Button>
            </>
          )
        }
      >
        {recoveryCodes ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {recoveryCodes.map((code) => (
                <code key={code} className="rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-center font-mono text-[13.5px] font-bold tracking-wider text-fg">
                  {code}
                </code>
              ))}
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Copy className="h-3.5 w-3.5" />}
              onClick={async () => {
                const ok = await copyText(recoveryCodes.join('\n'));
                if (ok) toast.success('Recovery codes copied to the clipboard.');
                else toast.error('Could not copy automatically — select the codes and copy them manually.');
              }}
            >
              Copy all codes
            </Button>
          </div>
        ) : (
          <form id="twofa-regen-form" onSubmit={submitRegenerate} noValidate className="space-y-3.5">
            <FormError message={twoFaError} />
            <Field label="Your password" htmlFor="twofa-regen-pw" required error={twoFaErrors.password}>
              <Input id="twofa-regen-pw" type="password" value={twoFaPassword} onChange={(e) => setTwoFaPassword(e.target.value)} autoComplete="current-password" autoFocus />
            </Field>
          </form>
        )}
      </Modal>

      {/* Session confirms */}
      <ConfirmDialog
        open={Boolean(revokeCurrent)}
        onClose={() => setRevokeCurrent(null)}
        onConfirm={() => {
          if (revokeCurrent) void revokeSession(revokeCurrent);
        }}
        loading={Boolean(revokeCurrent && revoking === revokeCurrent.id)}
        title={revokeCurrent?.current ? 'Sign out of this device?' : 'Revoke this session?'}
        message={
          revokeCurrent?.current ? (
            <>You will be signed out immediately and returned to the sign-in page. Any unsaved changes on this page will be lost.</>
          ) : (
            <>The device at <span className="font-semibold text-fg">{revokeCurrent?.ipAddress || 'unknown IP'}</span> will need to sign in again. It won&apos;t affect your current session.</>
          )
        }
        confirmLabel={revokeCurrent?.current ? 'Sign out' : 'Revoke session'}
      />
      <ConfirmDialog
        open={revokeOthersOpen}
        onClose={() => setRevokeOthersOpen(false)}
        onConfirm={revokeOthers}
        loading={revoking === 'others'}
        title="Sign out all other sessions?"
        message={
          <>
            {otherSessions} other active session{otherSessions === 1 ? '' : 's'} will be signed out immediately. Your current session stays signed in.
          </>
        }
        confirmLabel="Sign out others"
      />
    </div>
  );
}
