'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Check,
  Clock,
  Copy,
  Mail,
  MailCheck,
  MailPlus,
  MailWarning,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, SearchInput, Select, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDateTime, relativeTime } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import type { SettingsTabProps } from '../settings-client';
import { Panel, copyText } from './shared';

interface MemberRow {
  id: string;
  userId: string;
  roleId: string;
  role: { id: string; name: string; isSystem?: boolean };
  status: 'ACTIVE' | 'INACTIVE' | string;
  title: string | null;
  createdAt: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    avatarUrl: string | null;
    timezone?: string;
    lastLoginAt?: string | null;
  };
  teams: Array<{ id: string; name: string }>;
  isSelf: boolean;
}

interface RoleLite {
  id: string;
  name: string;
  isSystem?: boolean;
}

interface InvitationRow {
  id: string;
  email: string;
  role: { id: string; name: string };
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED' | string;
  title?: string | null;
  expiresAt: string;
  createdAt: string;
  acceptedAt?: string | null;
  invitedBy?: { id: string; firstName: string; lastName: string } | null;
  isExpired: boolean;
}

interface InviteResult {
  email: string;
  delivered: boolean;
  url: string | null;
  note?: string;
}

function fullName(p?: { firstName?: string | null; lastName?: string | null } | null): string {
  return `${p?.firstName ?? ''} ${p?.lastName ?? ''}`.trim();
}

function inviteStatus(i: InvitationRow): { label: string; tone: 'info' | 'success' | 'muted' | 'danger' } {
  if (i.status === 'PENDING' && i.isExpired) return { label: 'Expired', tone: 'danger' };
  if (i.status === 'PENDING') return { label: 'Pending', tone: 'info' };
  if (i.status === 'ACCEPTED') return { label: 'Accepted', tone: 'success' };
  if (i.status === 'REVOKED') return { label: 'Revoked', tone: 'muted' };
  return { label: i.status.charAt(0) + i.status.slice(1).toLowerCase(), tone: 'muted' };
}

export default function MembersTab({ onNavigate }: SettingsTabProps) {
  const { can, me } = useAuth();
  const canManage = can('users.manage');
  const canViewRoles = can('roles.view');

  const membersRes = useApi<MemberRow[]>('/members');
  const rolesRes = useApi<RoleLite[]>(canViewRoles ? '/roles' : null);
  const invitesRes = useApi<InvitationRow[]>('/invitations');

  const members = React.useMemo(() => membersRes.data ?? [], [membersRes.data]);
  const roles = React.useMemo(() => rolesRes.data ?? [], [rolesRes.data]);
  const invitations = React.useMemo(() => invitesRes.data ?? [], [invitesRes.data]);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'ACTIVE' | 'INACTIVE'>('all');

  // ---------------- Invite modal ----------------
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [inviteEmail, setInviteEmail] = React.useState('');
  const [inviteRoleId, setInviteRoleId] = React.useState('');
  const [inviteTitle, setInviteTitle] = React.useState('');
  const [inviteErrors, setInviteErrors] = React.useState<Record<string, string>>({});
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [inviting, setInviting] = React.useState(false);
  const [inviteResult, setInviteResult] = React.useState<InviteResult | null>(null);

  // ---------------- Edit member modal ----------------
  const [editing, setEditing] = React.useState<MemberRow | null>(null);
  const [editRoleId, setEditRoleId] = React.useState('');
  const [editTitle, setEditTitle] = React.useState('');
  const [editStatus, setEditStatus] = React.useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [editErrors, setEditErrors] = React.useState<Record<string, string>>({});
  const [editError, setEditError] = React.useState<string | null>(null);
  const [savingEdit, setSavingEdit] = React.useState(false);

  // ---------------- Confirms & row busy ----------------
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState<MemberRow | null>(null);
  const [confirmRevoke, setConfirmRevoke] = React.useState<InvitationRow | null>(null);

  const assignableRoles = React.useMemo(() => roles.filter((r) => r.name !== 'Organization Owner'), [roles]);
  const roleOptions = roles.length > 0 ? assignableRoles : [];

  const refreshAll = () => {
    membersRes.refresh();
    invitesRes.refresh();
  };

  const openInvite = () => {
    setInviteEmail('');
    setInviteRoleId(roleOptions.find((r) => /sales rep|representative/i.test(r.name))?.id ?? roleOptions[0]?.id ?? '');
    setInviteTitle('');
    setInviteErrors({});
    setInviteError(null);
    setInviteOpen(true);
  };

  const submitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    setInviteErrors({});
    setInviting(true);
    try {
      const res = await api<{ invitation: InvitationRow; emailDelivered: boolean; inviteUrl: string | null }>('/invitations', {
        method: 'POST',
        body: { email: inviteEmail.trim(), roleId: inviteRoleId, title: inviteTitle.trim() || null },
      });
      setInviteOpen(false);
      invitesRes.refresh();
      if (res.emailDelivered) {
        toast.success(`Invitation email sent to ${res.invitation.email}.`);
        setInviteResult({ email: res.invitation.email, delivered: true, url: null });
      } else if (res.inviteUrl) {
        setInviteResult({
          email: res.invitation.email,
          delivered: false,
          url: res.inviteUrl,
          note: 'SMTP is not configured, so the invitation email was not sent. Share this secure link with your teammate — it expires in 7 days and works only once.',
        });
      } else {
        setInviteResult({
          email: res.invitation.email,
          delivered: false,
          url: null,
          note: 'The invitation was created, but the email could not be delivered because outbound email (SMTP) is not configured. Configure SMTP in Settings → Email & SMTP, then resend the invitation from the list below.',
        });
      }
    } catch (err) {
      applyApiError(err, setInviteErrors, setInviteError, 'Unable to send the invitation.');
    } finally {
      setInviting(false);
    }
  };

  const resendInvite = async (inv: InvitationRow) => {
    setBusy(`resend-${inv.id}`);
    try {
      const res = await api<{ emailDelivered: boolean; inviteUrl: string | null; expiresAt: string }>(`/invitations/${inv.id}/resend`, { method: 'POST' });
      invitesRes.refresh();
      if (res.emailDelivered) {
        toast.success(`Invitation re-sent to ${inv.email}.`);
      } else if (res.inviteUrl) {
        setInviteResult({
          email: inv.email,
          delivered: false,
          url: res.inviteUrl,
          note: 'A fresh invitation link was generated, but the email was not sent because SMTP is not configured. Share this link instead — previous links no longer work.',
        });
      } else {
        toast.warning('A fresh invitation was generated, but the email could not be delivered. Check your SMTP settings and try again.');
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const revokeInvite = async () => {
    if (!confirmRevoke) return;
    setBusy(`revoke-${confirmRevoke.id}`);
    try {
      await api(`/invitations/${confirmRevoke.id}`, { method: 'DELETE' });
      toast.success('Invitation revoked.');
      setConfirmRevoke(null);
      invitesRes.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const openEdit = (m: MemberRow) => {
    setEditing(m);
    setEditRoleId(m.roleId);
    setEditTitle(m.title ?? '');
    setEditStatus(m.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE');
    setEditErrors({});
    setEditError(null);
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError(null);
    setEditErrors({});
    setSavingEdit(true);
    try {
      await api(`/members/${editing.id}`, {
        method: 'PATCH',
        body: { roleId: editRoleId, title: editTitle.trim() || null, status: editStatus },
      });
      toast.success(`${fullName(editing.user) || editing.user.email} was updated.`);
      setEditing(null);
      membersRes.refresh();
      if (editing.isSelf) void refreshAll();
    } catch (err) {
      applyApiError(err, setEditErrors, setEditError, 'Unable to update this member.');
    } finally {
      setSavingEdit(false);
    }
  };

  const removeMember = async () => {
    if (!confirmRemove) return;
    setBusy(`remove-${confirmRemove.id}`);
    try {
      await api(`/members/${confirmRemove.id}`, { method: 'DELETE' });
      toast.success(`${fullName(confirmRemove.user) || confirmRemove.user.email} was removed from the organization.`);
      setConfirmRemove(null);
      refreshAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${m.user.firstName} ${m.user.lastName} ${m.user.email} ${m.title ?? ''} ${m.role.name} ${m.teams.map((t) => t.name).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [members, search, statusFilter]);

  const pendingInvites = invitations.filter((i) => i.status === 'PENDING' && !i.isExpired);
  const pastInvites = invitations.filter((i) => !(i.status === 'PENDING' && !i.isExpired));
  const activeCount = members.filter((m) => m.status === 'ACTIVE').length;
  const inactiveCount = members.length - activeCount;
  const busyLoading = membersRes.loading || invitesRes.loading;

  return (
    <div className="space-y-4">
      {/* Stats */}
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="flex items-center gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
            <Users className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Total members</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{members.length}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-success-soft text-success">
            <UserCheck className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Active</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{activeCount}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-surface-3 text-fg-2">
            <UserX className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Deactivated</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{inactiveCount}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-info-soft text-info">
            <MailPlus className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Pending invitations</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{pendingInvites.length}</p>
          </div>
        </Card>
      </div>

      {/* Members */}
      <Panel
        icon={<Users className="h-4 w-4" />}
        title="Workspace members"
        description="Everyone who can access this workspace. Change a member's role or title, deactivate access, or remove them entirely."
        actions={
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Refresh members" title="Refresh" onClick={refreshAll} disabled={busyLoading}>
              <RefreshCw className={cn('h-4 w-4', busyLoading && 'animate-spin')} />
            </Button>
            {canManage ? (
              <Button size="sm" leftIcon={<UserPlus className="h-4 w-4" />} onClick={openInvite}>
                Invite member
              </Button>
            ) : null}
          </>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2.5">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by name, email, role or team…" className="min-w-[200px] flex-1" />
          <div className="inline-flex rounded-[10px] border border-border bg-surface-2 p-0.5" role="group" aria-label="Filter members by status">
            {(
              [
                { value: 'all', label: 'All' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
              ] as Array<{ value: 'all' | 'ACTIVE' | 'INACTIVE'; label: string }>
            ).map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setStatusFilter(f.value)}
                aria-pressed={statusFilter === f.value}
                className={cn(
                  'h-8 rounded-[8px] px-2.5 text-[12.5px] font-semibold transition-colors',
                  statusFilter === f.value ? 'bg-primary text-white shadow-sm' : 'text-muted hover:text-fg',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {membersRes.loading && !membersRes.data ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[68px] w-full rounded-[12px]" />
            ))}
          </div>
        ) : membersRes.error && !membersRes.data ? (
          <ErrorBlock message={membersRes.error} onRetry={membersRes.refresh} />
        ) : filtered.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-border px-3 py-7 text-center text-[13px] text-muted">
            {members.length === 0 ? 'No members found in this workspace.' : `No members match ${search ? `“${search}”` : 'the current filter'}.`}
          </p>
        ) : (
          <ul className="space-y-2">
            {filtered.map((m) => {
              const inactive = m.status !== 'ACTIVE';
              const name = fullName(m.user) || m.user.email;
              return (
                <li
                  key={m.id}
                  className={cn(
                    'flex flex-wrap items-center gap-3 rounded-[12px] border px-3 py-3',
                    inactive ? 'border-border bg-surface-2/40 opacity-80' : 'border-border bg-surface',
                  )}
                >
                  <Avatar name={name} src={m.user.avatarUrl} size="md" />
                  <div className="min-w-0 flex-1 basis-[220px]">
                    <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-bold text-fg">
                      <span className="truncate">{name}</span>
                      {m.isSelf ? <Badge tone="primary" className="!px-1.5 !py-0 !text-[12px]">You</Badge> : null}
                      {inactive ? <Badge tone="muted">Deactivated</Badge> : null}
                    </p>
                    <p className="truncate text-[12px] text-muted">{m.user.email}</p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {m.title ? <span className="font-medium text-fg-2">{m.title} · </span> : null}
                      {m.user.lastLoginAt ? `Last signed in ${relativeTime(m.user.lastLoginAt)}` : 'Has not signed in yet'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={/owner|admin/i.test(m.role.name) ? 'accent' : m.role.isSystem ? 'primary' : 'info'}>{m.role.name}</Badge>
                    {m.teams.map((t) => (
                      <span key={t.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-fg-2">
                        {t.name}
                      </span>
                    ))}
                  </div>
                  {canManage ? (
                    <DropdownMenu
                      align="right"
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label={`Manage ${name}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      }
                      items={[
                        { label: 'Edit role, title & status', icon: <Pencil className="h-4 w-4" />, onClick: () => openEdit(m) },
                        ...(!m.isSelf
                          ? [{ label: 'Remove from organization', icon: <Trash2 className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => setConfirmRemove(m) }]
                          : []),
                      ]}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {search || statusFilter !== 'all' ? (
          <p className="mt-2 text-[12px] text-muted">
            Showing {filtered.length} of {members.length} members.{' '}
            <button
              type="button"
              className="font-semibold text-primary hover:underline"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
              }}
            >
              Clear filters
            </button>
          </p>
        ) : null}
      </Panel>

      {/* Invitations */}
      <Panel
        icon={<Mail className="h-4 w-4" />}
        title="Invitations"
        description="People who have been invited to join this workspace but haven't accepted yet, plus recent invitation history."
        actions={
          canManage ? (
            <Button size="sm" variant="secondary" leftIcon={<MailPlus className="h-4 w-4" />} onClick={openInvite}>
              Invite member
            </Button>
          ) : null
        }
      >
        {invitesRes.loading && !invitesRes.data ? (
          <div className="space-y-2">
            <Skeleton className="h-[56px] w-full rounded-[12px]" />
            <Skeleton className="h-[56px] w-full rounded-[12px]" />
          </div>
        ) : invitesRes.error && !invitesRes.data ? (
          <ErrorBlock message={invitesRes.error} onRetry={invitesRes.refresh} />
        ) : invitations.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-border px-3 py-7 text-center">
            <MailPlus className="mx-auto h-6 w-6 text-muted" />
            <p className="mt-2 text-[13px] font-semibold text-fg">No invitations yet</p>
            <p className="mt-1 text-[12.5px] text-muted">Invite teammates by email and assign them a role. They&apos;ll get a secure link to create their account.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {pendingInvites.length > 0 ? (
              <div>
                <h4 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Pending ({pendingInvites.length})</h4>
                <ul className="space-y-2">
                  {pendingInvites.map((inv) => {
                    const st = inviteStatus(inv);
                    return (
                      <li key={inv.id} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-border bg-surface px-3 py-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-info-soft text-info">
                          <Mail className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 basis-[200px]">
                          <p className="truncate text-[13.5px] font-bold text-fg">{inv.email}</p>
                          <p className="mt-0.5 text-[12px] text-muted">
                            {inv.role.name}
                            {inv.title ? ` · ${inv.title}` : ''} · invited {relativeTime(inv.createdAt)}
                            {inv.invitedBy ? ` by ${fullName(inv.invitedBy)}` : ''} · {inv.isExpired ? 'expired' : `expires ${formatDateTime(inv.expiresAt)}`}
                          </p>
                        </div>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {canManage ? (
                          <div className="flex items-center gap-1.5">
                            <Button variant="secondary" size="sm" leftIcon={<Send className="h-3.5 w-3.5" />} loading={busy === `resend-${inv.id}`} onClick={() => void resendInvite(inv)}>
                              Resend
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Revoke invitation for ${inv.email}`}
                              title="Revoke invitation"
                              onClick={() => setConfirmRevoke(inv)}
                              className="hover:!bg-danger-soft hover:!text-danger"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {pastInvites.length > 0 ? (
              <div>
                <h4 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted">History ({pastInvites.length})</h4>
                <ul className="space-y-1.5">
                  {pastInvites.map((inv) => {
                    const st = inviteStatus(inv);
                    return (
                      <li key={inv.id} className="flex flex-wrap items-center gap-2.5 rounded-[10px] border border-border bg-surface-2/40 px-3 py-2">
                        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-fg-2">{inv.email}</span>
                        <span className="text-[12px] text-muted">
                          {inv.role.name} · invited {relativeTime(inv.createdAt)}
                          {inv.status === 'ACCEPTED' && inv.acceptedAt ? ` · accepted ${relativeTime(inv.acceptedAt)}` : ''}
                        </span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> New members get the permissions of the role you choose. Review roles before inviting.
          </span>
          {canViewRoles ? (
            <button type="button" onClick={() => onNavigate('roles')} className="font-semibold text-primary hover:underline">
              View roles &amp; permissions →
            </button>
          ) : null}
        </div>
      </Panel>

      {/* Invite modal */}
      <Modal
        open={inviteOpen}
        onClose={() => {
          if (!inviting) setInviteOpen(false);
        }}
        size="md"
        title="Invite a member"
        description="We'll email them a secure link to join this workspace. Invitations expire after 7 days."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)} disabled={inviting}>
              Cancel
            </Button>
            <Button type="submit" form="invite-member-form" loading={inviting} leftIcon={<Send className="h-4 w-4" />} disabled={!inviteEmail || !inviteRoleId}>
              Send invitation
            </Button>
          </>
        }
      >
        <form id="invite-member-form" onSubmit={submitInvite} noValidate>
          <FormError message={inviteError} />
          <FormGrid>
            <Field label="Email address" htmlFor="invite-email" required error={inviteErrors.email} className="sm:col-span-2">
              <Input id="invite-email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="teammate@company.com" autoComplete="off" autoFocus />
            </Field>
            <Field label="Role" htmlFor="invite-role" required error={inviteErrors.roleId} hint="Determines what they can see and do.">
              <Select id="invite-role" value={inviteRoleId} onChange={(e) => setInviteRoleId(e.target.value)}>
                <option value="">Select a role…</option>
                {roleOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Job title" htmlFor="invite-title" error={inviteErrors.title} hint="Optional — shown on their member card.">
              <Input id="invite-title" value={inviteTitle} onChange={(e) => setInviteTitle(e.target.value)} maxLength={120} placeholder="e.g. Sales Development Rep" />
            </Field>
          </FormGrid>
          {!me?.email.configured ? (
            <p className="mt-3 flex items-start gap-2 rounded-[10px] border border-warning/40 bg-warning-soft px-3 py-2.5 text-[12.5px] text-fg-2">
              <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>
                Outbound email (SMTP) isn&apos;t configured yet, so the invitation email can&apos;t be sent. The invitation will still be created and you&apos;ll get a shareable link to pass on.
              </span>
            </p>
          ) : null}
        </form>
      </Modal>

      {/* Invite / resend result modal */}
      <Modal
        open={Boolean(inviteResult)}
        onClose={() => setInviteResult(null)}
        size="md"
        title={inviteResult?.delivered ? 'Invitation sent' : inviteResult?.url ? 'Share this invitation link' : 'Invitation created'}
        description={inviteResult?.delivered ? undefined : inviteResult?.note}
        footer={
          <Button onClick={() => setInviteResult(null)}>{inviteResult?.url ? 'Done' : 'Close'}</Button>
        }
      >
        {inviteResult ? (
          <div className="space-y-3">
            <div
              className={cn(
                'flex items-start gap-2.5 rounded-[12px] border px-3.5 py-3 text-[13px]',
                inviteResult.delivered ? 'border-success/30 bg-success-soft/60 text-fg-2' : 'border-warning/40 bg-warning-soft text-fg-2',
              )}
            >
              {inviteResult.delivered ? (
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              ) : (
                <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              )}
              <span>
                {inviteResult.delivered ? (
                  <>
                    <span className="font-bold text-fg">{inviteResult.email}</span> will receive an email with a link to join the workspace. The link expires in 7 days.
                  </>
                ) : (
                  <>
                    Invitation for <span className="font-bold text-fg">{inviteResult.email}</span>
                    {inviteResult.url ? ' is ready. Send them this single-use link:' : ' is saved. You can resend it once email delivery is set up.'}
                  </>
                )}
              </span>
            </div>
            {inviteResult.url ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-[10px] border border-border bg-surface-2 px-3 py-2.5 font-mono text-[12px] text-fg">{inviteResult.url}</code>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Copy className="h-3.5 w-3.5" />}
                    onClick={async () => {
                      const ok = await copyText(inviteResult.url!);
                      if (ok) toast.success('Invitation link copied.');
                      else toast.error('Could not copy the link — select and copy it manually.');
                    }}
                  >
                    Copy link
                  </Button>
                </div>
                <p className="text-[12px] leading-relaxed text-muted">
                  This link is shown only once. Resending the invitation generates a new link and invalidates this one.
                </p>
              </>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Edit member modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => {
          if (!savingEdit) setEditing(null);
        }}
        size="md"
        title={editing ? `Edit ${fullName(editing.user) || editing.user.email}` : 'Edit member'}
        description={editing?.isSelf ? 'You are editing your own membership. You cannot change your own role or deactivate yourself.' : 'Changes take effect immediately. Deactivating a member signs them out of every device.'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button type="submit" form="edit-member-form" loading={savingEdit} disabled={Boolean(editing?.isSelf && (editRoleId !== editing.roleId || editStatus !== editing.status))}>
              Save changes
            </Button>
          </>
        }
      >
        {editing ? (
          <form id="edit-member-form" onSubmit={submitEdit} noValidate className="space-y-4">
            <FormError message={editError} />
            <div className="flex items-center gap-3 rounded-[12px] border border-border bg-surface-2/50 px-3 py-2.5">
              <Avatar name={fullName(editing.user) || editing.user.email} src={editing.user.avatarUrl} size="md" />
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-bold text-fg">{fullName(editing.user) || 'Unnamed member'}</p>
                <p className="truncate text-[12px] text-muted">{editing.user.email}</p>
              </div>
            </div>
            <FormGrid>
              <Field
                label="Role"
                htmlFor="edit-member-role"
                required
                error={editErrors.roleId}
                hint={editing.isSelf ? 'You cannot change your own role.' : 'Controls the permissions this member has.'}
              >
                <Select id="edit-member-role" value={editRoleId} onChange={(e) => setEditRoleId(e.target.value)} disabled={editing.isSelf}>
                  {roles.length === 0 ? <option value={editing.roleId}>{editing.role.name}</option> : null}
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                      {r.name === 'Organization Owner' ? ' (full access)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Job title" htmlFor="edit-member-title" error={editErrors.title}>
                <Input id="edit-member-title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={120} placeholder="e.g. Account Executive" />
              </Field>
              <Field
                label="Access"
                htmlFor="edit-member-status"
                error={editErrors.status}
                hint={editing.isSelf ? 'You cannot deactivate your own account.' : editStatus === 'INACTIVE' ? 'They will be signed out everywhere and cannot sign back in until reactivated.' : 'Active members can sign in and use the workspace.'}
                className="sm:col-span-2"
              >
                <Select id="edit-member-status" value={editStatus} onChange={(e) => setEditStatus(e.target.value as 'ACTIVE' | 'INACTIVE')} disabled={editing.isSelf}>
                  <option value="ACTIVE">Active — can sign in and work</option>
                  <option value="INACTIVE">Inactive — access suspended</option>
                </Select>
              </Field>
            </FormGrid>
            {editStatus === 'INACTIVE' && editing.status === 'ACTIVE' ? (
              <p className="flex items-start gap-2 rounded-[10px] border border-danger/30 bg-danger-soft px-3 py-2.5 text-[12.5px] text-danger">
                <UserX className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Saving will immediately sign {fullName(editing.user) || 'this member'} out of all devices and block future sign-ins. Their records and history are kept.</span>
              </p>
            ) : null}
            {editing.isSelf ? (
              <p className="flex items-center gap-1.5 text-[12px] text-muted">
                <Check className="h-3.5 w-3.5 text-success" /> You can update your own job title here.
              </p>
            ) : null}
          </form>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmRemove)}
        onClose={() => setConfirmRemove(null)}
        onConfirm={removeMember}
        loading={Boolean(confirmRemove && busy === `remove-${confirmRemove.id}`)}
        title="Remove this member?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmRemove ? fullName(confirmRemove.user) || confirmRemove.user.email : ''}</span> will lose access to this workspace immediately and be removed from all teams. Records they created or own are kept. To keep their history but block access, deactivate them instead.
          </>
        }
        confirmLabel="Remove member"
      />
      <ConfirmDialog
        open={Boolean(confirmRevoke)}
        onClose={() => setConfirmRevoke(null)}
        onConfirm={revokeInvite}
        loading={Boolean(confirmRevoke && busy === `revoke-${confirmRevoke.id}`)}
        title="Revoke this invitation?"
        message={
          <>
            The invitation link sent to <span className="font-semibold text-fg">{confirmRevoke?.email}</span> will stop working immediately. You can always send a new invitation later.
          </>
        }
        confirmLabel="Revoke invitation"
      />

      <p className="flex flex-wrap items-center gap-1.5 px-1 text-[12px] text-muted">
        <Clock className="h-3.5 w-3.5" />
        Looking for team groupings? Manage them in{' '}
        <button type="button" className="font-semibold text-primary hover:underline" onClick={() => onNavigate('teams')}>
          Teams
        </button>{' '}
        or{' '}
        <Link href="/team?tab=teams" className="font-semibold text-primary hover:underline">
          Sales Team
        </Link>
        .
      </p>
    </div>
  );
}
