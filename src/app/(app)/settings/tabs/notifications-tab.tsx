'use client';

import * as React from 'react';
import { toast } from 'sonner';
import {
  AtSign,
  BadgeCheck,
  Bell,
  BellRing,
  Briefcase,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  FileWarning,
  Mail,
  Megaphone,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { Badge, Button, Card, Switch } from '@/components/ui';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { DEFAULT_NOTIFICATION_PREFS, NOTIFICATION_TYPES } from '@/lib/constants';
import type { SettingsTabProps } from '../settings-client';

type Pref = { inApp: boolean; email: boolean };

const META: Record<string, { label: string; description: string; icon: LucideIcon; tone: string }> = {
  lead_assigned: { label: 'Lead assigned to me', description: 'A lead is assigned or re-assigned to you.', icon: UserPlus, tone: 'bg-info-soft text-info' },
  lead_converted: { label: 'Lead converted', description: 'A lead you own is converted into a contact, company and deal.', icon: Sparkles, tone: 'bg-info-soft text-info' },
  deal_assigned: { label: 'Deal assigned to me', description: 'A deal is assigned or re-assigned to you.', icon: Briefcase, tone: 'bg-primary-soft text-primary' },
  deal_stage_changed: { label: 'Deal stage changed', description: 'A deal you own moves to a different stage in the pipeline.', icon: Workflow, tone: 'bg-primary-soft text-primary' },
  deal_won: { label: 'Deal won', description: 'A deal you own is marked as won.', icon: TrendingUp, tone: 'bg-success-soft text-success' },
  deal_lost: { label: 'Deal lost', description: 'A deal you own is marked as lost.', icon: TrendingDown, tone: 'bg-danger-soft text-danger' },
  task_assigned: { label: 'Task assigned to me', description: 'Someone assigns a task to you.', icon: BadgeCheck, tone: 'bg-success-soft text-success' },
  task_due_soon: { label: 'Task due soon', description: 'A task assigned to you is coming up for its due date.', icon: Clock, tone: 'bg-warning-soft text-warning' },
  task_overdue: { label: 'Task overdue', description: 'A task assigned to you has passed its due date.', icon: Clock, tone: 'bg-danger-soft text-danger' },
  meeting_approaching: { label: 'Meeting starting soon', description: 'A calendar event you are attending starts within the hour.', icon: BellRing, tone: 'bg-accent-soft text-accent' },
  note_mention: { label: 'Mentions', description: 'Someone mentions you with @name in a note on a record.', icon: AtSign, tone: 'bg-accent-soft text-accent' },
  org_invitation: { label: 'Invitation responses', description: 'An invited teammate accepts or joins the workspace.', icon: Mail, tone: 'bg-primary-soft text-primary' },
  automation_failed: { label: 'Automation failures', description: 'An automation action fails and needs attention.', icon: FileWarning, tone: 'bg-danger-soft text-danger' },
  quote_status: { label: 'Quote status changes', description: 'A quote you created is accepted, rejected or expires.', icon: CircleDollarSign, tone: 'bg-success-soft text-success' },
  system: { label: 'Workspace announcements', description: 'Important product and workspace notices from your administrators.', icon: Megaphone, tone: 'bg-surface-3 text-fg-2' },
};

function defaultsFor(type: string): Pref {
  return DEFAULT_NOTIFICATION_PREFS[type] ?? { inApp: true, email: false };
}

export default function NotificationsTab({ onNavigate }: SettingsTabProps) {
  const { me, refreshMe, can } = useAuth();

  const build = React.useCallback((): Record<string, Pref> => {
    const stored = me?.preference.notificationPrefs ?? {};
    const next: Record<string, Pref> = {};
    for (const t of NOTIFICATION_TYPES) next[t] = { ...defaultsFor(t), ...(stored[t] ?? {}) };
    return next;
  }, [me?.preference.notificationPrefs]);

  const [prefs, setPrefs] = React.useState<Record<string, Pref>>(build);
  const [saving, setSaving] = React.useState(false);
  const [baseline, setBaseline] = React.useState<string>(() => JSON.stringify(build()));

  // Re-sync when the stored preferences finish loading or change after a save.
  React.useEffect(() => {
    const next = build();
    setPrefs(next);
    setBaseline(JSON.stringify(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.user.id, JSON.stringify(me?.preference.notificationPrefs ?? {})]);

  const dirty = JSON.stringify(prefs) !== baseline;
  const emailConfigured = Boolean(me?.email.configured);

  const update = (type: string, channel: keyof Pref, value: boolean) => {
    setPrefs((p) => ({ ...p, [type]: { ...p[type], [channel]: value } }));
  };

  const setAll = (channel: keyof Pref, value: boolean) => {
    setPrefs((p) => {
      const next: Record<string, Pref> = {};
      for (const t of NOTIFICATION_TYPES) next[t] = { ...p[t], [channel]: value };
      return next;
    });
  };

  const resetDefaults = () => {
    const next: Record<string, Pref> = {};
    for (const t of NOTIFICATION_TYPES) next[t] = defaultsFor(t);
    setPrefs(next);
  };

  const save = async () => {
    setSaving(true);
    try {
      await api('/preferences', { method: 'PATCH', body: { notificationPrefs: prefs } });
      const normalized = build();
      setBaseline(JSON.stringify(normalized));
      await refreshMe();
      toast.success('Notification preferences saved.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const inAppOn = NOTIFICATION_TYPES.filter((t) => prefs[t]?.inApp).length;
  const emailOn = NOTIFICATION_TYPES.filter((t) => prefs[t]?.email).length;

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
          <Bell className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-bold text-fg">Choose how you want to be notified</p>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
            In-app notifications always appear in the bell menu and on your <span className="font-semibold text-fg-2">Notifications</span> page. Email copies are sent to{' '}
            <span className="font-semibold text-fg-2">{me?.user.email}</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="primary">{inAppOn} in-app</Badge>
          <Badge tone={emailOn > 0 ? 'info' : 'muted'}>{emailOn} email</Badge>
        </div>
      </Card>

      {emailOn > 0 && !emailConfigured ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-warning/40 bg-warning-soft px-3.5 py-3 text-[12.5px] text-fg-2">
          <Mail className="h-4 w-4 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">
            Email notifications are switched on, but outbound email (SMTP) isn&apos;t configured for this workspace yet, so no email copies can be delivered until it is.
          </span>
          {can('communications.view') ? (
            <Button variant="secondary" size="sm" onClick={() => onNavigate('email')}>
              Configure email
            </Button>
          ) : null}
        </div>
      ) : null}

      <Card className="overflow-hidden">
        <div className="hidden items-center justify-end gap-6 border-b border-border bg-surface-2/50 px-4 py-2.5 sm:flex">
          <button type="button" onClick={() => setAll('inApp', true)} className="text-[12px] font-bold uppercase tracking-wide text-primary hover:underline">
            All in-app
          </button>
          <button type="button" onClick={() => setAll('email', true)} className="text-[12px] font-bold uppercase tracking-wide text-primary hover:underline">
            All email
          </button>
          <button type="button" onClick={() => { setAll('inApp', false); setAll('email', false); }} className="text-[12px] font-bold uppercase tracking-wide text-muted hover:text-fg">
            None
          </button>
        </div>
        <ul className="divide-y divide-border">
          {NOTIFICATION_TYPES.map((type) => {
            const meta = META[type] ?? { label: type, description: '', icon: Bell, tone: 'bg-surface-3 text-fg-2' };
            const Icon = meta.icon;
            const pref = prefs[type] ?? defaultsFor(type);
            return (
              <li key={type} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]', meta.tone)}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1 basis-[220px]">
                  <p className="text-[13.5px] font-bold text-fg">{meta.label}</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{meta.description}</p>
                </div>
                <div className="flex items-center gap-5">
                  <div className="flex w-[70px] flex-col items-center gap-1">
                    <span className="text-[12px] font-bold uppercase tracking-wide text-muted">In-app</span>
                    <Switch checked={pref.inApp} onChange={(v) => update(type, 'inApp', v)} ariaLabel={`${meta.label}: in-app notifications`} />
                  </div>
                  <div className="flex w-[70px] flex-col items-center gap-1">
                    <span className="text-[12px] font-bold uppercase tracking-wide text-muted">Email</span>
                    <Switch checked={pref.email} onChange={(v) => update(type, 'email', v)} ariaLabel={`${meta.label}: email notifications`} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={resetDefaults} disabled={saving}>
            Reset to defaults
          </Button>
          {dirty ? (
            <span className="text-[12px] font-semibold text-warning">You have unsaved changes.</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[12px] text-success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Preferences are up to date
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              const next = build();
              setPrefs(next);
              setBaseline(JSON.stringify(next));
            }}
            disabled={!dirty || saving}
          >
            Discard
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!dirty}>
            Save preferences
          </Button>
        </div>
      </div>

      <p className="px-1 text-[12px] leading-relaxed text-muted">
        Scheduled reminders (tasks due soon, overdue tasks, upcoming meetings) are produced by the workspace job runner. In-app notifications appear immediately when the event happens.
      </p>
    </div>
  );
}
