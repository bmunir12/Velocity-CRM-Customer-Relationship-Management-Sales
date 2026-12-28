import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckSquare,
  CircleHelp,
  Columns3,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Keyboard,
  LifeBuoy,
  ListChecks,
  Mail,
  Package,
  PhoneCall,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  UserRound,
  Users,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { Card, Kbd } from '@/components/ui';

interface Shortcut {
  keys: string[];
  action: string;
  scope: string;
}

const SHORTCUTS: Shortcut[] = [
  { keys: ['Ctrl', 'K'], action: 'Open quick search from anywhere', scope: 'Global' },
  { keys: ['/'], action: 'Jump to the search box (or quick search when not typing)', scope: 'Global' },
  { keys: ['↑', '↓'], action: 'Move through quick search results', scope: 'Quick search' },
  { keys: ['Enter'], action: 'Open the highlighted result, or see all results on the Search page', scope: 'Quick search' },
  { keys: ['Esc'], action: 'Close quick search, menus, dialogs and the mobile sidebar', scope: 'Global' },
  { keys: ['Tab', 'Shift+Tab'], action: 'Move forward or backward through interactive elements', scope: 'Global' },
  { keys: ['Enter'], action: 'Activate the focused button, link or submit the form', scope: 'Global' },
  { keys: ['Enter'], action: 'Add the typed tag in a tag field', scope: 'Tag fields' },
  { keys: ['Backspace'], action: 'Remove the last tag when the tag field is empty', scope: 'Tag fields' },
  { keys: ['Enter'], action: 'Open the focused task card on the Kanban board', scope: 'Tasks board' },
];

interface GuideStep {
  title: string;
  body: string;
  href: string;
  linkLabel: string;
  icon: LucideIcon;
  tone: string;
}

const STEPS: GuideStep[] = [
  {
    title: 'Capture and organise leads',
    body: 'Add leads one at a time or import a CSV/XLSX file, then qualify them with statuses, scoring rules, tags and duplicate detection.',
    href: '/leads',
    linkLabel: 'Go to Leads',
    icon: UserRound,
    tone: 'bg-info-soft text-info',
  },
  {
    title: 'Work your pipeline',
    body: 'Drag deals between stages on the Kanban board, review stage analytics, and mark deals Won or Lost to build accurate forecasts.',
    href: '/deals',
    linkLabel: 'Open Deals',
    icon: Target,
    tone: 'bg-success-soft text-success',
  },
  {
    title: 'Stay on top of follow-ups',
    body: 'Log calls and emails, plan tasks on list, board or calendar views, schedule meetings, and let reminders notify you before things are due.',
    href: '/tasks',
    linkLabel: 'View Tasks',
    icon: CheckSquare,
    tone: 'bg-warning-soft text-warning',
  },
  {
    title: 'Quote and close revenue',
    body: 'Create a product catalogue, build quotes with line items and discounts, send them to customers, and export polished PDFs.',
    href: '/quotes',
    linkLabel: 'Open Quotes',
    icon: FileText,
    tone: 'bg-primary-soft text-primary',
  },
  {
    title: 'Automate and measure',
    body: 'Set up workflow rules for repetitive follow-ups, define monthly targets, and track performance on dashboards, reports and the leaderboard.',
    href: '/reports',
    linkLabel: 'Explore Reports',
    icon: BarChart3,
    tone: 'bg-accent-soft text-accent',
  },
];

interface GuideModule {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
}

const MODULE_GUIDES: GuideModule[] = [
  { href: '/dashboard', label: 'Dashboard', description: 'Live pipeline health, revenue KPIs, activity trends and your customisable widget board.', icon: BarChart3 },
  { href: '/leads', label: 'Leads', description: 'Capture, score, segment, de-duplicate, merge and convert leads into contacts, companies and deals.', icon: UserRound },
  { href: '/contacts', label: 'Contacts', description: 'People you do business with, linked to companies, deals, activities, tasks and notes.', icon: Users },
  { href: '/companies', label: 'Companies', description: 'Accounts with industry, size, revenue, contacts, open deals and a full relationship timeline.', icon: Building2 },
  { href: '/deals', label: 'Deals', description: 'Revenue opportunities with values, stages, probabilities, expected close dates and stage history.', icon: Target },
  { href: '/pipelines', label: 'Pipelines', description: 'Configure pipelines, stages, probabilities and won/lost outcomes. Drag cards to update deals.', icon: Columns3 },
  { href: '/activities', label: 'Activities', description: 'Calls, emails, meetings and notes logged against records — the story of every relationship.', icon: PhoneCall },
  { href: '/tasks', label: 'Tasks', description: 'To-dos with priorities, due dates, assignees, comments, recurring schedules and list, board or calendar views.', icon: CheckSquare },
  { href: '/calendar', label: 'Calendar', description: 'Meetings and events in day, week, month and agenda views with attendees and reminders.', icon: CalendarDays },
  { href: '/communications', label: 'Communications', description: 'Send real email through your SMTP server, use templates and signatures, and review email history.', icon: Mail },
  { href: '/products', label: 'Products', description: 'Your catalogue of products and services with SKUs, pricing, billing frequency and active status.', icon: Package },
  { href: '/quotes', label: 'Quotes', description: 'Professional quotes with line items, discounts and tax, status workflow, and downloadable PDFs.', icon: FileText },
  { href: '/reports', label: 'Reports', description: 'Sales, leads, activities and customer reports with date presets, filters, exports and saved views.', icon: FileSpreadsheet },
  { href: '/automation', label: 'Automation', description: 'No-code workflow rules with triggers, conditions and actions — plus execution logs and retries.', icon: Workflow },
  { href: '/team', label: 'Sales Team', description: 'Leaderboard, monthly targets and team management to keep the whole sales floor aligned.', icon: Trophy },
  { href: '/notifications', label: 'Notifications', description: 'Every alert in one place — filter unread items, mark them read, or jump straight to the record.', icon: Bell },
];

interface Faq {
  q: string;
  a: ReactNode;
}

const FAQS: Faq[] = [
  {
    q: 'Why do sent emails show as FAILED, or not send at all?',
    a: (
      <>
        Velocity CRM only sends email through a real SMTP server — nothing is simulated. If SMTP isn&apos;t configured for your workspace or the server can&apos;t be reached, the message is recorded as failed with the error and no email leaves the system. Ask an administrator to configure SMTP under{' '}
        <Link href="/settings?tab=email" className="font-semibold text-primary hover:underline">
          Settings → Email &amp; SMTP
        </Link>{' '}
        and run a connection test.
      </>
    ),
  },
  {
    q: 'Why didn&apos;t my automation run?',
    a: (
      <>
        Check three things on{' '}
        <Link href="/automation" className="font-semibold text-primary hover:underline">
          Automation
        </Link>
        : the rule is active, its trigger matches the event that occurred (for example “deal stage changed” only fires when the stage actually changes), and its conditions match the record. Open the execution log for the rule to see which runs succeeded, failed or were skipped — failed runs can be retried from the execution detail.
      </>
    ),
  },
  {
    q: 'How is a lead score calculated?',
    a: (
      <>
        A lead&apos;s score starts at zero and adds the points of every active{' '}
        <Link href="/settings?tab=scoring" className="font-semibold text-primary hover:underline">
          scoring rule
        </Link>{' '}
        it matches. Scores refresh when a lead is created or updated and when its activities change. After editing rules, use <span className="font-semibold text-fg-2">Recompute scores</span> to re-evaluate all existing leads. Scores at or above your Warm and Hot thresholds get the matching rating.
      </>
    ),
  },
  {
    q: 'I deleted a record by mistake — can I get it back?',
    a: (
      <>
        Leads, contacts, companies and deals are soft-deleted and can be restored from the recycle view on their list pages if you have the restore permission. Items that are permanently deleted, and other record types, cannot be recovered.
      </>
    ),
  },
  {
    q: 'How do imports work?',
    a: (
      <>
        Leads, contacts, companies, deals and products have an <span className="font-semibold text-fg-2">Import</span> action in their toolbar. Upload a CSV or XLSX file, map columns to fields, preview validation errors, then commit. Rows that fail validation are skipped and reported so you can fix and re-import just those rows. Use <span className="font-semibold text-fg-2">Export</span> to download a template with the right column headers.
      </>
    ),
  },
  {
    q: 'Who can see what I create?',
    a: (
      <>
        Everything belongs to your workspace (organization). Other workspaces can never see your records. Within your workspace, what teammates can view or change depends on their role&apos;s permissions — see{' '}
        <Link href="/settings?tab=roles" className="font-semibold text-primary hover:underline">
          Roles &amp; permissions
        </Link>{' '}
        and{' '}
        <Link href="/settings?tab=audit" className="font-semibold text-primary hover:underline">
          the audit log
        </Link>
        .
      </>
    ),
  },
];

export const metadata = { title: 'Help & shortcuts · Velocity CRM' };

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-5xl">
      {/* Hero */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-primary-soft text-primary">
            <CircleHelp className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[22px] font-extrabold leading-tight tracking-tight text-fg">Help &amp; shortcuts</h1>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-muted">
              A quick reference for finding your way around Velocity CRM, the keyboard shortcuts that speed things up, and answers to common questions.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-fg-2">
          <Sparkles className="h-3.5 w-3.5 text-primary" /> Velocity CRM · Midnight Pulse
        </div>
      </div>

      {/* Getting started */}
      <section aria-labelledby="help-start" className="mb-6">
        <h2 id="help-start" className="mb-2.5 flex items-center gap-2 text-[15px] font-extrabold tracking-tight text-fg">
          <Rocket className="h-4 w-4 text-primary" /> Getting started in five steps
        </h2>
        <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            return (
              <li key={s.title}>
                <Card className="flex h-full flex-col p-3.5">
                  <div className="flex items-start gap-2.5">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${s.tone}`}>
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Step {i + 1}</p>
                      <h3 className="text-[13.5px] font-bold leading-snug text-fg">{s.title}</h3>
                    </div>
                  </div>
                  <p className="mt-2 flex-1 text-[12.5px] leading-relaxed text-muted">{s.body}</p>
                  <Link href={s.href} className="mt-3 inline-flex items-center gap-1 self-start text-[12.5px] font-bold text-primary hover:underline">
                    {s.linkLabel}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Card>
              </li>
            );
          })}
          <li>
            <Card className="flex h-full flex-col justify-between border-dashed p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-3 text-fg-2">
                  <Settings className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <p className="text-[12px] font-bold uppercase tracking-wide text-muted">Make it yours</p>
                  <h3 className="text-[13.5px] font-bold leading-snug text-fg">Configure your workspace</h3>
                </div>
              </div>
              <p className="mt-2 flex-1 text-[12.5px] leading-relaxed text-muted">
                Invite teammates, shape roles, add custom fields, tune lead scoring, set up SMTP email and more from Settings.
              </p>
              <Link href="/settings" className="mt-3 inline-flex items-center gap-1 self-start text-[12.5px] font-bold text-primary hover:underline">
                Open Settings
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Card>
          </li>
        </ol>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-6">
          {/* Shortcuts */}
          <section aria-labelledby="help-shortcuts">
            <h2 id="help-shortcuts" className="mb-2.5 flex items-center gap-2 text-[15px] font-extrabold tracking-tight text-fg">
              <Keyboard className="h-4 w-4 text-primary" /> Keyboard shortcuts
            </h2>
            <Card className="overflow-hidden">
              <div className="vc-scroll overflow-x-auto">
                <table className="w-full min-w-[480px] text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-2/50">
                      <th scope="col" className="px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-wider text-muted">
                        Keys
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-wider text-muted">
                        What it does
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-wider text-muted">
                        Where
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {SHORTCUTS.map((s, i) => (
                      <tr key={i} className="border-b border-border last:border-0">
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <span className="inline-flex flex-wrap items-center gap-1">
                            {s.keys.map((k, j) => (
                              <Kbd key={`${k}-${j}`}>{k}</Kbd>
                            ))}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-[12.5px] leading-relaxed text-fg-2">{s.action}</td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-[12px] text-muted">{s.scope}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-border bg-surface-2/40 px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
                On macOS use <Kbd>Cmd</Kbd> instead of <Kbd>Ctrl</Kbd>. Shortcuts are ignored while you are typing in a text field, so they never interrupt data entry.
              </p>
            </Card>
          </section>

          {/* FAQs */}
          <section aria-labelledby="help-faq">
            <h2 id="help-faq" className="mb-2.5 flex items-center gap-2 text-[15px] font-extrabold tracking-tight text-fg">
              <LifeBuoy className="h-4 w-4 text-primary" /> Frequently asked questions
            </h2>
            <div className="space-y-2">
              {FAQS.map((f) => (
                <details key={f.q} className="group rounded-[14px] border border-border bg-surface px-3.5 py-3 open:bg-surface-2/30">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13.5px] font-bold text-fg">
                    <span>{f.q}</span>
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted transition-transform group-open:rotate-45" aria-hidden="true">
                      +
                    </span>
                  </summary>
                  <div className="mt-2.5 border-t border-border pt-2.5 text-[12.5px] leading-relaxed text-fg-2">{f.a}</div>
                </details>
              ))}
            </div>
          </section>
        </div>

        {/* Side rail */}
        <aside className="space-y-4">
          <Card className="p-4">
            <h2 className="flex items-center gap-2 text-[13.5px] font-bold text-fg">
              <Search className="h-4 w-4 text-primary" /> Find anything fast
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
              Press <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> anywhere to search across leads, contacts, companies, deals, tasks, products and quotes, then use the arrow keys and Enter to jump straight to a record.
            </p>
            <Link href="/search" className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[12.5px] font-semibold text-fg-2 transition-colors hover:border-primary/40 hover:text-primary">
              <Search className="h-3.5 w-3.5" /> Open the Search page
            </Link>
          </Card>

          <Card className="p-4">
            <h2 className="flex items-center gap-2 text-[13.5px] font-bold text-fg">
              <ShieldCheck className="h-4 w-4 text-primary" /> Roles &amp; access
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
              Velocity CRM ships with eight ready-made roles — from Organization Owner and Admin to Sales Manager, Sales Rep and Read-only Viewer — plus custom roles with exactly the permissions you choose.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {['Owner', 'Admin', 'Manager', 'Rep', 'Viewer', 'Custom'].map((r) => (
                <span key={r} className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[12px] font-semibold text-fg-2">
                  {r}
                </span>
              ))}
            </div>
            <Link href="/settings?tab=roles" className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-bold text-primary hover:underline">
              Review roles &amp; permissions <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Card>

          <Card className="p-4">
            <h2 className="flex items-center gap-2 text-[13.5px] font-bold text-fg">
              <ListChecks className="h-4 w-4 text-primary" /> Handy settings
            </h2>
            <ul className="mt-2 space-y-1.5 text-[12.5px]">
              {[
                { href: '/settings?tab=profile', label: 'Profile, password & 2FA' },
                { href: '/settings?tab=notifications', label: 'Notification preferences' },
                { href: '/settings?tab=members', label: 'Invite team members' },
                { href: '/settings?tab=pipelines', label: 'Pipelines & stages' },
                { href: '/settings?tab=custom-fields', label: 'Custom fields' },
                { href: '/settings?tab=lookups', label: 'Picklists' },
                { href: '/settings?tab=scoring', label: 'Lead scoring rules' },
                { href: '/settings?tab=email', label: 'Email, SMTP & templates' },
                { href: '/settings?tab=audit', label: 'Audit log' },
              ].map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="flex items-center justify-between gap-2 rounded-[8px] px-2 py-1.5 font-semibold text-fg-2 transition-colors hover:bg-surface-2 hover:text-primary">
                    {l.label}
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>

      {/* Module guide */}
      <section aria-labelledby="help-modules" className="mt-6">
        <h2 id="help-modules" className="mb-2.5 flex items-center gap-2 text-[15px] font-extrabold tracking-tight text-fg">
          <GitBranch className="h-4 w-4 text-primary" /> Module guide
        </h2>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {MODULE_GUIDES.map((m) => {
            const Icon = m.icon;
            return (
              <Link
                key={m.href}
                href={m.href}
                className="group flex items-start gap-2.5 rounded-[13px] border border-border bg-surface p-3.5 transition-colors hover:border-primary/40 hover:bg-surface-2/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-[13px] font-bold text-fg group-hover:text-primary">
                    {m.label}
                    <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{m.description}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <p className="mt-6 px-1 text-center text-[12px] leading-relaxed text-muted">
        Still stuck? Your workspace administrator can review and adjust your role, email settings and automations — and every change is visible in the audit log.
      </p>
    </div>
  );
}
