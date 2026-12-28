'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Check, Search, Users } from 'lucide-react';
import { Avatar, Button, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import type { DirectoryMember } from '@/components/app/common';
import { api } from '@/lib/client/api';
import { cn, formatCurrency } from '@/lib/client/format';

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface TargetRow {
  id: string;
  period: string;
  amount: number;
  userId: string | null;
  teamId: string | null;
  user?: { id: string; firstName: string; lastName: string; email?: string; avatarUrl?: string | null } | null;
  team?: { id: string; name: string } | null;
}

export interface TeamRow {
  id: string;
  name: string;
  description: string | null;
  managerId: string | null;
  manager?: { id: string; firstName: string; lastName: string; email?: string; avatarUrl?: string | null } | null;
  members: Array<{ userId: string; joinedAt?: string; user: { id: string; firstName: string; lastName: string; email?: string; avatarUrl?: string | null } }>;
  memberCount: number;
  leadCount: number;
  targetCount: number;
}

export function currentPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function periodLabel(period: string): string {
  if (!/^\d{4}-\d{2}$/.test(period)) return period;
  const [y, m] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
}

export function shiftPeriod(period: string, delta: number): string {
  if (!/^\d{4}-\d{2}$/.test(period)) return period;
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Target form modal
// ---------------------------------------------------------------------------

const TARGET_FORM_ID = 'target-form';

export function TargetFormModal({
  open,
  onClose,
  target,
  defaultPeriod,
  currency,
  members,
  teams,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  target: TargetRow | null;
  defaultPeriod: string;
  currency: string;
  members: DirectoryMember[];
  teams: Array<{ id: string; name: string }>;
  onSaved: () => void;
}) {
  const editing = Boolean(target?.id);
  const [period, setPeriod] = React.useState(defaultPeriod);
  const [scope, setScope] = React.useState<'member' | 'team'>('member');
  const [userId, setUserId] = React.useState('');
  const [teamId, setTeamId] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (target) {
      setPeriod(target.period);
      setScope(target.teamId ? 'team' : 'member');
      setUserId(target.userId ?? '');
      setTeamId(target.teamId ?? '');
      setAmount(String(target.amount));
    } else {
      setPeriod(defaultPeriod);
      setScope('member');
      setUserId('');
      setTeamId('');
      setAmount('');
    }
  }, [open, target, defaultPeriod]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    setSaving(true);
    try {
      if (editing && target) {
        await api(`/targets/${target.id}`, { method: 'PATCH', body: { amount: amount === '' ? 0 : Number(amount) } });
        toast.success('Target updated.');
      } else {
        const res = await api<{ updated: boolean }>('/targets', {
          method: 'POST',
          body: {
            period,
            amount: amount === '' ? 0 : Number(amount),
            userId: scope === 'member' ? userId || null : null,
            teamId: scope === 'team' ? teamId || null : null,
          },
        });
        toast.success(res.updated ? 'Existing target updated for that period.' : 'Target created.');
      }
      onSaved();
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save target.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={editing ? 'Edit target' : 'New sales target'}
      description="Targets are monthly revenue goals. Attainment is compared live against deals won in that calendar month on the leaderboard."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={TARGET_FORM_ID} loading={saving}>
            {editing ? 'Save target' : 'Set target'}
          </Button>
        </>
      }
    >
      <form id={TARGET_FORM_ID} onSubmit={submit} noValidate>
        <FormError message={formError} />
        <FormGrid>
          {editing && target ? (
            <>
              <Field label="Period" htmlFor="target-period">
                <Input id="target-period" value={periodLabel(target.period)} disabled />
              </Field>
              <Field label={target.teamId ? 'Team' : 'Team member'} htmlFor="target-who">
                <Input id="target-who" value={target.team?.name ?? (target.user ? `${target.user.firstName} ${target.user.lastName}`.trim() : '—')} disabled />
              </Field>
            </>
          ) : (
            <>
              <Field label="Period" htmlFor="target-period" required error={errors.period} hint="Monthly target — choose the calendar month.">
                <Input id="target-period" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
              </Field>
              <Field label="Assign target to" htmlFor="target-scope">
                <Select id="target-scope" value={scope} onChange={(e) => setScope(e.target.value as 'member' | 'team')}>
                  <option value="member">A team member</option>
                  <option value="team">A team</option>
                </Select>
              </Field>
              {scope === 'member' ? (
                <Field label="Team member" htmlFor="target-user" required error={errors.userId} className="sm:col-span-2">
                  <Select id="target-user" value={userId} onChange={(e) => setUserId(e.target.value)}>
                    <option value="">Select a member…</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {`${m.firstName} ${m.lastName}`.trim() || m.email}
                        {m.roleName ? ` · ${m.roleName}` : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field label="Team" htmlFor="target-team" required error={errors.teamId} className="sm:col-span-2" hint={teams.length === 0 ? 'No teams yet — create a team first, or set an individual target.' : undefined}>
                  <Select id="target-team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                    <option value="">Select a team…</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </>
          )}
          <Field label={`Target amount (${currency})`} htmlFor="target-amount" required error={errors.amount} hint={amount && Number(amount) > 0 ? formatCurrency(Number(amount), currency, { decimals: 0 }) + ' in revenue for the month.' : 'Total closed-won revenue goal for the period.'} className="sm:col-span-2">
            <Input id="target-amount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000" />
          </Field>
        </FormGrid>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Team form modal
// ---------------------------------------------------------------------------

const TEAM_FORM_ID = 'team-form';

export function TeamFormModal({
  open,
  onClose,
  team,
  members,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  team: TeamRow | null;
  members: DirectoryMember[];
  onSaved: () => void;
}) {
  const editing = Boolean(team?.id);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [managerId, setManagerId] = React.useState('');
  const [memberIds, setMemberIds] = React.useState<string[]>([]);
  const [memberSearch, setMemberSearch] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setMemberSearch('');
    if (team) {
      setName(team.name);
      setDescription(team.description ?? '');
      setManagerId(team.managerId ?? '');
      setMemberIds(team.members.map((m) => m.userId));
    } else {
      setName('');
      setDescription('');
      setManagerId('');
      setMemberIds([]);
    }
  }, [open, team]);

  const toggleMember = (id: string) => {
    setMemberIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };

  const filteredMembers = React.useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => `${m.firstName} ${m.lastName} ${m.email} ${m.roleName ?? ''}`.toLowerCase().includes(q));
  }, [members, memberSearch]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    setSaving(true);
    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      managerId: managerId || null,
      memberIds,
    };
    try {
      if (editing && team) await api(`/teams/${team.id}`, { method: 'PATCH', body: payload });
      else await api('/teams', { method: 'POST', body: payload });
      toast.success(editing ? 'Team updated.' : 'Team created.');
      onSaved();
      onClose();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save team.');
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = new Set([...memberIds, ...(managerId ? [managerId] : [])]).size;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit team · ${team?.name}` : 'New sales team'}
      description="Group members into a team to organise lead assignment, team targets and reporting."
      footer={
        <>
          <span className="mr-auto hidden text-[12px] text-muted sm:inline">{selectedCount} member{selectedCount === 1 ? '' : 's'} selected</span>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={TEAM_FORM_ID} loading={saving}>
            {editing ? 'Save changes' : 'Create team'}
          </Button>
        </>
      }
    >
      <form id={TEAM_FORM_ID} onSubmit={submit} noValidate className="space-y-4">
        <FormError message={formError} />
        <FormGrid>
          <Field label="Team name" htmlFor="team-name" required error={errors.name}>
            <Input id="team-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Enterprise Sales" />
          </Field>
          <Field label="Team manager" htmlFor="team-manager" error={errors.managerId} hint="The manager is automatically included as a member.">
            <Select id="team-manager" value={managerId} onChange={(e) => setManagerId(e.target.value)}>
              <option value="">No manager</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {`${m.firstName} ${m.lastName}`.trim() || m.email}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Description" htmlFor="team-description" error={errors.description} className="sm:col-span-2">
            <Textarea id="team-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="What is this team responsible for?" />
          </Field>
        </FormGrid>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">
              <Users className="h-3.5 w-3.5" /> Team members
            </h3>
            <div className="relative w-full sm:w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <Input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Filter members…" className="!h-9 pl-8 text-[12.5px]" aria-label="Filter members" />
            </div>
          </div>
          {errors.memberIds ? <p role="alert" className="mb-2 text-[12.5px] font-medium text-danger">{errors.memberIds}</p> : null}
          {members.length === 0 ? (
            <p className="rounded-[12px] border border-dashed border-border px-3 py-5 text-center text-[13px] text-muted">No active members to add yet.</p>
          ) : filteredMembers.length === 0 ? (
            <p className="rounded-[12px] border border-dashed border-border px-3 py-5 text-center text-[13px] text-muted">No members match “{memberSearch}”.</p>
          ) : (
            <div className="vc-scroll grid max-h-[260px] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredMembers.map((m) => {
                const isManager = managerId === m.id;
                const checked = isManager || memberIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (isManager) return;
                      toggleMember(m.id);
                    }}
                    aria-pressed={checked}
                    disabled={isManager}
                    className={cn(
                      'flex items-center gap-2.5 rounded-[12px] border px-2.5 py-2 text-left transition-colors',
                      checked ? 'border-primary/50 bg-primary-soft/60' : 'border-border bg-surface hover:border-border-strong hover:bg-surface-2/60',
                      isManager && 'cursor-default',
                    )}
                  >
                    <Avatar name={`${m.firstName} ${m.lastName}`} src={m.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-fg">{`${m.firstName} ${m.lastName}`.trim() || m.email}</span>
                      <span className="block truncate text-[12px] text-muted">{isManager ? 'Team manager' : m.roleName || m.email}</span>
                    </span>
                    <span
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border',
                        checked ? 'border-primary bg-primary text-white' : 'border-border-strong bg-surface',
                      )}
                      aria-hidden="true"
                    >
                      {checked ? <Check className="h-3.5 w-3.5" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}
