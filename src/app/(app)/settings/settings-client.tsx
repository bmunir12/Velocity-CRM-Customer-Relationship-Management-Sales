'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Bell,
  Building2,
  GitBranch,
  History,
  ListChecks,
  Lock,
  Mail,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Target,
  UserCog,
  UserRound,
  Users,
  Workflow,
  Bookmark,
  Settings as SettingsIcon,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/components/app/auth-provider';
import { cn } from '@/lib/client/format';
import ProfileTab from './tabs/profile-tab';
import NotificationsTab from './tabs/notifications-tab';
import OrganizationTab from './tabs/organization-tab';
import SecurityTab from './tabs/security-tab';
import MembersTab from './tabs/members-tab';
import RolesTab from './tabs/roles-tab';
import CustomFieldsTab from './tabs/custom-fields-tab';
import ScoringTab from './tabs/scoring-tab';
import LookupsTab from './tabs/lookups-tab';
import TagsTab from './tabs/tags-tab';
import EmailTab from './tabs/email-tab';
import AuditTab from './tabs/audit-tab';
import LinkedTabs from './tabs/linked-tabs';

export interface SettingsTabProps {
  onNavigate: (tab: string) => void;
}

interface NavItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Any one of these permissions is enough to see the tab. Omit for every member. */
  anyPerm?: string[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

export const SETTINGS_NAV: NavGroup[] = [
  {
    label: 'Account',
    items: [
      { id: 'profile', label: 'Profile & security', description: 'Your details, password, two-factor authentication and active sessions', icon: UserRound },
      { id: 'notifications', label: 'Notifications', description: 'Choose what you get notified about, in-app and by email', icon: Bell },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { id: 'organization', label: 'Organization', description: 'Company profile, currency, timezone and date formats', icon: Building2, anyPerm: ['settings.view'] },
      { id: 'security', label: 'Security policies', description: 'Password rules, session lifetime and lockout policy', icon: Lock, anyPerm: ['settings.view'] },
      { id: 'members', label: 'Members & invitations', description: 'Invite teammates, manage roles and deactivate access', icon: Users, anyPerm: ['users.view'] },
      { id: 'roles', label: 'Roles & permissions', description: 'Fine-grained access control with system and custom roles', icon: ShieldCheck, anyPerm: ['roles.view'] },
      { id: 'teams', label: 'Teams', description: 'Group sales reps for assignment, targets and reporting', icon: UserCog, anyPerm: ['team.view'] },
      { id: 'targets', label: 'Sales targets', description: 'Monthly revenue goals for reps and teams', icon: Target, anyPerm: ['team.view'] },
      { id: 'pipelines', label: 'Pipelines & stages', description: 'Deal stages, probabilities and won/lost outcomes', icon: GitBranch, anyPerm: ['pipelines.view', 'deals.view'] },
      { id: 'custom-fields', label: 'Custom fields', description: 'Add your own fields to leads, contacts, companies and deals', icon: SlidersHorizontal, anyPerm: ['custom_fields.view'] },
      { id: 'scoring', label: 'Lead scoring', description: 'Rule-based scoring, warm/hot thresholds and recalculation', icon: Sparkles, anyPerm: ['scoring.view', 'leads.view'] },
      { id: 'lookups', label: 'Picklists', description: 'Customise statuses, sources, industries, deal types and lost reasons', icon: ListChecks },
      { id: 'tags', label: 'Tags', description: 'Organise records with colour-coded tags', icon: Tags },
    ],
  },
  {
    label: 'Communication',
    items: [
      { id: 'email', label: 'Email & SMTP', description: 'Real SMTP delivery, templates and signatures', icon: Mail, anyPerm: ['communications.view'] },
      { id: 'automation', label: 'Automation', description: 'Workflow rules, triggers, actions and execution history', icon: Workflow, anyPerm: ['automation.view'] },
      { id: 'saved-reports', label: 'Saved reports', description: 'Reusable report views for sales, leads, activities and customers', icon: Bookmark, anyPerm: ['reports.view'] },
    ],
  },
  {
    label: 'Governance',
    items: [{ id: 'audit', label: 'Audit log', description: 'A complete, immutable trail of important actions in your workspace', icon: History, anyPerm: ['audit.view'] }],
  },
];

const VALID_TABS = new Set(SETTINGS_NAV.flatMap((g) => g.items.map((i) => i.id)));

export default function SettingsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, canAny } = useAuth();

  const canSee = React.useCallback(
    (item: NavItem) => !item.anyPerm || item.anyPerm.length === 0 || canAny(item.anyPerm),
    [canAny],
  );

  const visibleGroups = React.useMemo(
    () =>
      SETTINGS_NAV.map((g) => ({ ...g, items: g.items.filter(canSee) })).filter((g) => g.items.length > 0),
    [canSee],
  );
  const visibleItems = React.useMemo(() => visibleGroups.flatMap((g) => g.items), [visibleGroups]);

  const tabParam = searchParams.get('tab') || '';
  const requested = VALID_TABS.has(tabParam) ? tabParam : 'profile';
  const requestedItem = visibleItems.find((i) => i.id === requested);
  const active = requestedItem ? requested : visibleItems[0]?.id || 'profile';
  const activeItem = visibleItems.find((i) => i.id === active);

  const navigate = React.useCallback(
    (next: string) => {
      const target = VALID_TABS.has(next) ? next : 'profile';
      router.replace(`/settings?tab=${target}`, { scroll: false });
    },
    [router],
  );

  // Reflect the effective tab in the URL (e.g. when the requested tab isn't permitted).
  React.useEffect(() => {
    if (tabParam !== active) router.replace(`/settings?tab=${active}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam, active]);

  const activeGroup = visibleGroups.find((g) => g.items.some((i) => i.id === active));

  const renderTab = () => {
    switch (active) {
      case 'profile':
        return <ProfileTab onNavigate={navigate} />;
      case 'notifications':
        return <NotificationsTab onNavigate={navigate} />;
      case 'organization':
        return <OrganizationTab onNavigate={navigate} />;
      case 'security':
        return <SecurityTab />;
      case 'members':
        return <MembersTab onNavigate={navigate} />;
      case 'roles':
        return <RolesTab onNavigate={navigate} />;
      case 'custom-fields':
        return <CustomFieldsTab />;
      case 'scoring':
        return <ScoringTab onNavigate={navigate} />;
      case 'lookups':
        return <LookupsTab />;
      case 'tags':
        return <TagsTab />;
      case 'email':
        return <EmailTab />;
      case 'audit':
        return <AuditTab onNavigate={navigate} />;
      case 'teams':
      case 'targets':
      case 'pipelines':
      case 'automation':
      case 'saved-reports':
        return <LinkedTabs tab={active as 'teams' | 'targets' | 'pipelines' | 'automation' | 'saved-reports'} onNavigate={navigate} />;
      default:
        return null;
    }
  };

  return (
    <div>
      {/* Page heading */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-primary-soft text-primary">
            <SettingsIcon className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[22px] font-extrabold leading-tight tracking-tight text-fg">Settings</h1>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-muted">
              Configure your account, your workspace and how Velocity CRM works for your team. Changes are saved to the database and recorded in the audit log.
            </p>
          </div>
        </div>
        {me?.organization ? (
          <div className="rounded-[12px] border border-border bg-surface px-3.5 py-2 text-right">
            <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Workspace</p>
            <p className="text-[13.5px] font-bold text-fg">{me.organization.name}</p>
            <p className="text-[12px] text-muted">{me.membership?.roleName ?? 'Member'}</p>
          </div>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[252px_minmax(0,1fr)]">
        {/* Navigation */}
        <nav aria-label="Settings sections" className="min-w-0">
          <div className="vc-scroll -mx-1 flex gap-4 overflow-x-auto px-1 pb-2 lg:sticky lg:top-[84px] lg:mx-0 lg:block lg:space-y-4 lg:overflow-visible lg:px-0 lg:pb-0">
            {visibleGroups.map((group) => (
              <div key={group.label} className="min-w-[220px] shrink-0 lg:min-w-0">
                <p className="mb-1.5 hidden px-2.5 text-[12px] font-bold uppercase tracking-wider text-muted lg:block">{group.label}</p>
                <ul className="flex gap-1 lg:flex-col lg:gap-0.5">
                  {group.items.map((item) => {
                    const isActive = item.id === active;
                    const Icon = item.icon;
                    return (
                      <li key={item.id} className="shrink-0">
                        <button
                          type="button"
                          onClick={() => navigate(item.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[13px] font-semibold transition-colors',
                            isActive ? 'bg-primary-soft text-primary' : 'text-fg-2 hover:bg-surface-2 hover:text-fg',
                          )}
                        >
                          <Icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-primary' : 'text-muted')} />
                          <span className="whitespace-nowrap lg:whitespace-normal">{item.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        {/* Active panel */}
        <section className="min-w-0" aria-label={activeItem?.label ?? 'Settings'}>
          <div className="mb-4 border-b border-border pb-3">
            <p className="text-[12px] font-bold uppercase tracking-wider text-primary">{activeGroup?.label ?? 'Settings'}</p>
            <h2 className="mt-0.5 text-[18px] font-extrabold tracking-tight text-fg">{activeItem?.label ?? 'Settings'}</h2>
            {activeItem?.description ? <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{activeItem.description}</p> : null}
          </div>
          {renderTab()}
        </section>
      </div>
    </div>
  );
}
