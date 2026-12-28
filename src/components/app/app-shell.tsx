'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronsUpDown,
  CircleHelp,
  Columns3,
  FileText,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Plus,
  Settings,
  Sun,
  Target,
  Trophy,
  UserRound,
  Users,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { Avatar, DropdownMenu, type MenuItem } from '@/components/ui';
import { useAuth } from '@/components/app/auth-provider';
import { GlobalSearch } from '@/components/app/global-search';
import { NotificationBell } from '@/components/app/notification-bell';
import { useTheme } from '@/components/theme-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, titleCase } from '@/lib/client/format';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  any: string[];
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Overview',
    items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, any: ['dashboard.view'] }],
  },
  {
    label: 'Sales',
    items: [
      { href: '/leads', label: 'Leads', icon: UserRound, any: ['leads.view'] },
      { href: '/contacts', label: 'Contacts', icon: Users, any: ['contacts.view'] },
      { href: '/companies', label: 'Companies', icon: Building2, any: ['companies.view'] },
      { href: '/deals', label: 'Deals', icon: Target, any: ['deals.view'] },
      { href: '/pipelines', label: 'Pipelines', icon: Columns3, any: ['pipelines.view', 'deals.view'] },
    ],
  },
  {
    label: 'Engage',
    items: [
      { href: '/activities', label: 'Activities', icon: PhoneCall, any: ['activities.view'] },
      { href: '/tasks', label: 'Tasks', icon: CheckSquare, any: ['tasks.view'] },
      { href: '/calendar', label: 'Calendar', icon: CalendarDays, any: ['calendar.view'] },
      { href: '/communications', label: 'Communications', icon: Mail, any: ['communications.view'] },
    ],
  },
  {
    label: 'Revenue',
    items: [
      { href: '/products', label: 'Products', icon: Package, any: ['products.view'] },
      { href: '/quotes', label: 'Quotes', icon: FileText, any: ['quotes.view'] },
      { href: '/reports', label: 'Reports', icon: BarChart3, any: ['reports.view'] },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { href: '/automation', label: 'Automation', icon: Workflow, any: ['automation.view'] },
      { href: '/team', label: 'Sales Team', icon: Trophy, any: ['team.view', 'users.view'] },
      { href: '/notifications', label: 'Notifications', icon: Bell, any: ['notifications.view'] },
    ],
  },
];

const QUICK_CREATE: Array<{ label: string; href: string; icon: React.ReactNode; permission: string }> = [
  { label: 'New Lead', href: '/leads?new=1', icon: <UserRound className="h-4 w-4" />, permission: 'leads.create' },
  { label: 'New Contact', href: '/contacts?new=1', icon: <Users className="h-4 w-4" />, permission: 'contacts.create' },
  { label: 'New Company', href: '/companies?new=1', icon: <Building2 className="h-4 w-4" />, permission: 'companies.create' },
  { label: 'New Deal', href: '/deals?new=1', icon: <Target className="h-4 w-4" />, permission: 'deals.create' },
  { label: 'New Task', href: '/tasks?new=1', icon: <CheckSquare className="h-4 w-4" />, permission: 'tasks.create' },
  { label: 'Log Activity', href: '/activities?new=1', icon: <PhoneCall className="h-4 w-4" />, permission: 'activities.create' },
  { label: 'Schedule Event', href: '/calendar?new=1', icon: <CalendarDays className="h-4 w-4" />, permission: 'calendar.create' },
  { label: 'New Quote', href: '/quotes?new=1', icon: <FileText className="h-4 w-4" />, permission: 'quotes.create' },
  { label: 'New Product', href: '/products?new=1', icon: <Package className="h-4 w-4" />, permission: 'products.create' },
];

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  leads: 'Leads',
  contacts: 'Contacts',
  companies: 'Companies',
  deals: 'Deals',
  pipelines: 'Pipelines',
  activities: 'Activities',
  tasks: 'Tasks',
  calendar: 'Calendar',
  communications: 'Communications',
  products: 'Products',
  quotes: 'Quotes',
  reports: 'Reports',
  automation: 'Automation',
  team: 'Sales Team',
  notifications: 'Notifications',
  settings: 'Settings',
  help: 'Help',
  search: 'Search',
};

function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/dashboard';
  const { me, can, canAny, switchOrganization, logout, setThemePreference } = useAuth();
  const { resolved, setTheme } = useTheme();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [switching, setSwitching] = React.useState(false);

  React.useEffect(() => {
    try {
      setCollapsed(localStorage.getItem('vc-sidebar-collapsed') === '1');
    } catch {
      /* ignore */
    }
  }, []);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Close mobile drawer on Escape and lock body scroll while open.
  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('vc-sidebar-collapsed', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      void api('/preferences', { method: 'PATCH', body: { sidebarCollapsed: next } }).catch(() => {});
      return next;
    });
  };

  const toggleTheme = () => {
    const next = resolved === 'dark' ? 'light' : 'dark';
    setTheme(next);
    void setThemePreference(next);
  };

  const quickItems: MenuItem[] = QUICK_CREATE.filter((q) => can(q.permission)).map((q) => ({
    label: q.label,
    icon: q.icon,
    onClick: () => {
      window.location.href = q.href;
    },
  }));

  // Refresh the unread badge periodically.
  React.useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await api<{ meta?: { unread?: number } }>('/notifications', { query: { pageSize: 1, unread: 'false' } });
        void res;
      } catch {
        /* ignore */
      }
    }, 120_000);
    return () => clearInterval(timer);
  }, []);

  const org = me?.organization;
  const organizations = me?.organizations ?? [];

  const doSwitch = async (orgId: string) => {
    if (orgId === org?.id || switching) return;
    setSwitching(true);
    try {
      await switchOrganization(orgId);
    } catch (err) {
      toast.error(errorMessage(err));
      setSwitching(false);
    }
  };

  const crumbs = React.useMemo(() => {
    const segments = pathname.split('/').filter(Boolean);
    return segments.map((seg, i) => {
      const href = `/${segments.slice(0, i + 1).join('/')}`;
      const known = SEGMENT_LABELS[seg];
      const prev = segments[i - 1];
      let label = known ?? titleCase(seg);
      if (!known && /^[a-z0-9]{16,}$/i.test(seg)) label = 'Details';
      else if (!known && prev === 'settings') label = titleCase(seg);
      if (seg === 'settings' && i === 0) label = 'Settings';
      return { href, label };
    });
  }, [pathname]);

  const sidebarInner = (isMobile: boolean) => {
    const showLabels = isMobile || !collapsed;
    return (
      <div className="flex h-full flex-col">
        {/* Brand */}
        <div className={cn('flex h-[68px] shrink-0 items-center border-b border-[var(--sidebar-border)] px-4', showLabels ? 'justify-between gap-2' : 'justify-center')}>
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5" aria-label="Velocity CRM home">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-br from-[#7657F6] to-[#22D3EE] text-white shadow-[0_8px_20px_-8px_#7657F6]">
              <Zap className="h-5 w-5" fill="currentColor" />
            </span>
            {showLabels ? (
              <span className="min-w-0 leading-tight">
                <span className="block truncate font-display text-[16px] font-extrabold tracking-tight text-white">Velocity CRM</span>
                <span className="block truncate text-[12px] font-medium text-[#8494b5]">Sales acceleration</span>
              </span>
            ) : null}
          </Link>
          {isMobile ? (
            <button type="button" onClick={() => setMobileOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-[10px] text-[#c7d2ea] hover:bg-white/10" aria-label="Close navigation">
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>

        {/* Organization switcher */}
        <div className={cn('shrink-0 px-3 pt-3', !showLabels && 'px-2')}>
          <DropdownMenu
            className="w-full"
            menuClassName="w-[240px]"
            align="left"
            trigger={
              <button
                type="button"
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-[12px] border border-[var(--sidebar-border)] bg-white/[0.04] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08]',
                  !showLabels && 'justify-center px-0 py-2',
                )}
                aria-label={`Switch organization. Current: ${org?.name || 'None'}`}
                title={org?.name}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#7657F6]/30 text-[13px] font-extrabold text-white">
                  {(org?.name || 'V').slice(0, 1).toUpperCase()}
                </span>
                {showLabels ? (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-white">{org?.name || 'No organization'}</span>
                      <span className="block truncate text-[12px] text-[#8494b5]">{me?.membership?.roleName || 'Member'}{organizations.length > 1 ? ` · ${organizations.length} workspaces` : ''}</span>
                    </span>
                    <ChevronsUpDown className="h-4 w-4 shrink-0 text-[#8494b5]" />
                  </>
                ) : null}
              </button>
            }
            header={<p className="text-[12px] font-bold uppercase tracking-wider text-muted">Your workspaces</p>}
            items={[
              ...organizations.map((o) => ({
                label: (
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{o.name}</span>
                      <span className="block text-[12px] text-muted">{o.roleName || 'Member'}</span>
                    </span>
                    {o.id === org?.id ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
                  </span>
                ),
                onClick: () => void doSwitch(o.id),
              })),
            ]}
          />
        </div>

        {/* Navigation */}
        <nav aria-label="Main navigation" className={cn('vc-scroll mt-2 flex-1 overflow-y-auto pb-3', showLabels ? 'px-3' : 'px-2')}>
          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((item) => canAny(item.any));
            if (items.length === 0) return null;
            return (
              <div key={group.label} className="mb-3">
                {showLabels ? <p className="px-2.5 pb-1.5 pt-2 text-[12px] font-bold uppercase tracking-[0.12em] text-[#6f7fa3]">{group.label}</p> : <div className="mx-auto my-2 h-px w-6 bg-white/10" aria-hidden="true" />}
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const active = isActivePath(pathname, item.href);
                    const Icon = item.icon;
                    const badge = item.href === '/notifications' && (me?.unreadNotifications ?? 0) > 0 ? me!.unreadNotifications : 0;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          title={!showLabels ? item.label : undefined}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'group relative flex items-center gap-3 rounded-[10px] text-[13.5px] font-semibold transition-colors',
                            showLabels ? 'px-3 py-2.5' : 'justify-center px-0 py-2.5',
                            active ? 'bg-[rgba(118,87,246,0.26)] text-white' : 'text-[#a9b7d6] hover:bg-white/[0.06] hover:text-white',
                          )}
                        >
                          {active ? <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#8b70ff]" aria-hidden="true" /> : null}
                          <Icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-[#b9a7ff]' : 'text-[#7f8fb3] group-hover:text-white')} />
                          {showLabels ? <span className="flex-1 truncate">{item.label}</span> : null}
                          {badge > 0 ? (
                            <span className={cn('flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7657F6] px-1.5 text-[12px] font-bold text-white', !showLabels && 'absolute right-1 top-1 h-4 min-w-4 px-1')}>
                              {badge > 99 ? '99+' : badge}
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* Footer */}
        <div className={cn('shrink-0 border-t border-[var(--sidebar-border)] p-3', !showLabels && 'px-2')}>
          {can('settings.view') || can('settings.update') || can('users.view') || can('roles.view') || can('audit.view') ? (
            <Link
              href="/settings"
              title={!showLabels ? 'Settings' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-[13.5px] font-semibold transition-colors',
                isActivePath(pathname, '/settings') ? 'bg-[rgba(118,87,246,0.26)] text-white' : 'text-[#a9b7d6] hover:bg-white/[0.06] hover:text-white',
                !showLabels && 'justify-center px-0',
              )}
            >
              <Settings className="h-[18px] w-[18px] shrink-0" />
              {showLabels ? <span className="flex-1">Settings</span> : null}
            </Link>
          ) : null}
          {!isMobile ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              className={cn('mt-1 flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-[12.5px] font-semibold text-[#8494b5] transition-colors hover:bg-white/[0.06] hover:text-white', !showLabels && 'justify-center px-0')}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}
              {showLabels ? <span>Collapse sidebar</span> : null}
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  // Full-page navigation is intentional here: it drops all client-side caches (dashboard data,
  // unread counts, directory lookups) and re-bootstraps the shell from the server.
  const userMenu: MenuItem[] = [
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    { label: 'Profile & preferences', icon: <UserRound className="h-4 w-4" />, onClick: () => { window.location.href = '/settings?tab=profile'; } },
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    ...(can('settings.view') || can('settings.update') ? [{ label: 'Organization settings', icon: <Building2 className="h-4 w-4" />, onClick: () => { window.location.href = '/settings?tab=organization'; } }] : []),
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    { label: 'Help & shortcuts', icon: <CircleHelp className="h-4 w-4" />, onClick: () => { window.location.href = '/help'; } },
    { label: 'Sign out', icon: <LogOut className="h-4 w-4" />, danger: true, separatorBefore: true, onClick: () => void logout() },
  ];

  return (
    <div className="min-h-screen">
      <a href="#main-content" className="sr-only z-[200] rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn('fixed inset-y-0 left-0 z-40 hidden border-r border-[var(--sidebar-border)] transition-[width] duration-200 lg:block', collapsed ? 'w-[72px]' : 'w-[250px]')}
        style={{ backgroundImage: 'var(--sidebar-bg)' }}
      >
        {sidebarInner(false)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-[90] lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-[270px] max-w-[85vw] border-r border-[var(--sidebar-border)] shadow-2xl" style={{ backgroundImage: 'var(--sidebar-bg)' }}>
            {sidebarInner(true)}
          </aside>
        </div>
      ) : null}

      <div className={cn('flex min-h-screen flex-col transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-[250px]')}>
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-[68px] shrink-0 items-center gap-2 border-b border-border bg-surface/85 px-3 backdrop-blur-xl sm:gap-3 sm:px-5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-[12px] text-fg-2 hover:bg-surface-3 lg:hidden"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[13px] xl:flex">
            {crumbs.map((c, i) => (
              <React.Fragment key={c.href}>
                {i > 0 ? <span className="text-border-strong" aria-hidden="true">/</span> : null}
                {i === crumbs.length - 1 ? (
                  <span className="truncate font-semibold text-fg" aria-current="page">{c.label}</span>
                ) : (
                  <Link href={c.href} className="truncate text-muted transition-colors hover:text-fg">{c.label}</Link>
                )}
              </React.Fragment>
            ))}
          </nav>

          <div className="min-w-0 flex-1 xl:flex xl:justify-center">
            <GlobalSearch />
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
            {quickItems.length > 0 ? (
              <DropdownMenu
                align="right"
                menuClassName="w-[210px]"
                trigger={
                  <button type="button" className="inline-flex h-10 items-center gap-1.5 rounded-[12px] bg-primary px-3 text-[13px] font-semibold text-white shadow-[0_6px_18px_-8px_var(--primary)] transition-colors hover:bg-primary-hover" aria-label="Quick create">
                    <Plus className="h-4 w-4" />
                    <span className="hidden sm:inline">Create</span>
                    <ChevronDown className="hidden h-3.5 w-3.5 opacity-80 sm:block" />
                  </button>
                }
                items={quickItems}
              />
            ) : null}

            <Link href="/help" className="hidden h-10 w-10 items-center justify-center rounded-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg sm:flex" aria-label="Help" title="Help & shortcuts">
              <HelpCircle className="h-[18px] w-[18px]" />
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-10 w-10 items-center justify-center rounded-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg"
              aria-label={resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={resolved === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {resolved === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>

            <NotificationBell />

            <DropdownMenu
              align="right"
              menuClassName="w-[240px]"
              header={
                <div className="flex items-center gap-2.5">
                  <Avatar name={`${me?.user.firstName || ''} ${me?.user.lastName || ''}`} src={me?.user.avatarUrl} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-bold text-fg">{me?.user.firstName} {me?.user.lastName}</p>
                    <p className="truncate text-[12px] text-muted">{me?.user.email}</p>
                  </div>
                </div>
              }
              trigger={
                <button type="button" className="flex h-10 items-center gap-2 rounded-[12px] px-1.5 transition-colors hover:bg-surface-3" aria-label="Account menu">
                  <Avatar name={`${me?.user.firstName || ''} ${me?.user.lastName || ''}`} src={me?.user.avatarUrl} size="sm" />
                  <ChevronDown className="hidden h-3.5 w-3.5 text-muted md:block" />
                </button>
              }
              items={userMenu}
            />
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 px-3 py-4 outline-none sm:px-5 sm:py-5 lg:px-7 lg:py-6">
          <div className="mx-auto w-full max-w-[1560px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
