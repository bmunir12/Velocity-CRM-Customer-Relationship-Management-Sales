'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowUpRight,
  Building2,
  CheckSquare,
  FileText,
  Package,
  Search,
  SearchX,
  Target,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Badge, Button, Card, Kbd, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';

interface SearchItem {
  id: string;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  link: string;
}

interface SearchGroup {
  type: string;
  label: string;
  items: SearchItem[];
}

interface SearchResult {
  query: string;
  groups: SearchGroup[];
  total: number;
}

interface ModuleInfo {
  type: string;
  label: string;
  href: string;
  perm: string;
  icon: LucideIcon;
  tone: string;
  blurb: string;
}

const MODULES: ModuleInfo[] = [
  { type: 'leads', label: 'Leads', href: '/leads', perm: 'leads.view', icon: UserRound, tone: 'bg-info-soft text-info', blurb: 'Search by name, email, company or lead number.' },
  { type: 'contacts', label: 'Contacts', href: '/contacts', perm: 'contacts.view', icon: Users, tone: 'bg-accent-soft text-accent', blurb: 'Search by name, email, phone, job title or company.' },
  { type: 'companies', label: 'Companies', href: '/companies', perm: 'companies.view', icon: Building2, tone: 'bg-primary-soft text-primary', blurb: 'Search by name, website, industry or email.' },
  { type: 'deals', label: 'Deals', href: '/deals', perm: 'deals.view', icon: Target, tone: 'bg-success-soft text-success', blurb: 'Search by deal name, number, company or contact.' },
  { type: 'tasks', label: 'Tasks', href: '/tasks', perm: 'tasks.view', icon: CheckSquare, tone: 'bg-warning-soft text-warning', blurb: 'Search task titles and descriptions.' },
  { type: 'products', label: 'Products', href: '/products', perm: 'products.view', icon: Package, tone: 'bg-surface-3 text-fg-2', blurb: 'Search by product name, SKU or category.' },
  { type: 'quotes', label: 'Quotes', href: '/quotes', perm: 'quotes.view', icon: FileText, tone: 'bg-primary-soft text-primary', blurb: 'Search by quote title, number or company.' },
];

const MODULE_BY_TYPE: Record<string, ModuleInfo> = Object.fromEntries(MODULES.map((m) => [m.type, m]));

function SearchInputHero({
  value,
  onChange,
  onSubmit,
  inputRef,
  loading,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  loading: boolean;
}) {
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="relative"
    >
      <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search leads, contacts, companies, deals, tasks, products and quotes…"
        aria-label="Search across Velocity CRM"
        autoFocus
        className="vc-input h-[52px] !rounded-[16px] bg-surface pl-12 pr-[132px] text-[15px] shadow-sm"
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            title="Clear"
            className="flex h-8 w-8 items-center justify-center rounded-[9px] text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <span className="hidden items-center gap-1 pr-1 sm:flex" aria-hidden="true">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        )}
        <Button type="submit" size="sm" loading={loading} className="!h-9 !rounded-[10px] px-3.5">
          Search
        </Button>
      </div>
    </form>
  );
}

export default function SearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useAuth();
  const urlQ = (searchParams.get('q') ?? '').trim();

  const [input, setInput] = React.useState(urlQ);
  const [prevUrlQ, setPrevUrlQ] = React.useState(urlQ);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [fetchState, setFetchState] = React.useState<{ key: string; result: SearchResult | null; error: string | null }>({
    key: '',
    result: null,
    error: null,
  });
  const inputRef = React.useRef<HTMLInputElement>(null);
  const currentKey = `${urlQ}::${reloadKey}`;

  // Keep the field in step with the URL when navigation changes ?q= (e.g. from the sidebar).
  if (urlQ !== prevUrlQ) {
    setPrevUrlQ(urlQ);
    setInput(urlQ);
  }

  const available = React.useMemo(() => MODULES.filter((m) => can(m.perm)), [can]);

  React.useEffect(() => {
    if (urlQ.length < 2) return;
    let cancelled = false;
    api<SearchResult>('/search', { query: { q: urlQ } })
      .then((res) => {
        if (!cancelled) setFetchState({ key: currentKey, result: res, error: null });
      })
      .catch((err) => {
        if (!cancelled) setFetchState({ key: currentKey, result: null, error: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [currentKey, urlQ]);

  // Allow "/" to jump back into the search field.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = () => {
    const term = input.trim();
    if (term.length < 2) {
      inputRef.current?.focus();
      return;
    }
    if (term === urlQ) setReloadKey((k) => k + 1);
    else router.replace(`/search?q=${encodeURIComponent(term)}`);
  };

  const goBrowse = (href: string) => router.push(href);

  const tooShort = urlQ.length > 0 && urlQ.length < 2;
  const showResults = urlQ.length >= 2;
  const settled = fetchState.key === currentKey;
  const loading = showResults && !settled;
  const result = settled ? fetchState.result : null;
  const error = settled ? fetchState.error : null;
  const groups = result?.query === urlQ ? result.groups : [];
  const total = result?.query === urlQ ? result.total : 0;

  return (
    <div className="mx-auto max-w-4xl">
      {/* Header */}
      <div className="mb-5 flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-primary-soft text-primary">
          <Search className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-[22px] font-extrabold leading-tight tracking-tight text-fg">Search</h1>
          <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            Find anything in your workspace — leads, contacts, companies, deals, tasks, products and quotes — in one place.
          </p>
        </div>
      </div>

      <SearchInputHero value={input} onChange={setInput} onSubmit={submit} inputRef={inputRef} loading={loading} />

      {/* Empty query — browse modules */}
      {!showResults ? (
        <div className="mt-6">
          {tooShort ? (
            <p className="mb-4 rounded-[12px] border border-border bg-surface-2/60 px-3.5 py-2.5 text-[13px] text-fg-2">
              Keep typing — search needs at least <span className="font-bold">2 characters</span>.
            </p>
          ) : null}
          <h2 className="mb-2.5 text-[12px] font-bold uppercase tracking-wider text-muted">Browse by module</h2>
          {available.length === 0 ? (
            <Card className="p-6 text-center text-[13px] text-muted">You don&apos;t have access to any searchable modules yet. Ask a workspace administrator for access.</Card>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {available.map((m) => {
                const Icon = m.icon;
                return (
                  <Link
                    key={m.type}
                    href={m.href}
                    className="group flex items-start gap-3 rounded-[14px] border border-border bg-surface p-3.5 transition-colors hover:border-primary/40 hover:bg-surface-2/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  >
                    <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]', m.tone)}>
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-[13.5px] font-bold text-fg group-hover:text-primary">
                        {m.label}
                        <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
                      </span>
                      <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{m.blurb}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
          <p className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[12px] text-muted">
            <span>Tip: press</span>
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
            <span>anywhere to open quick search, or</span>
            <Kbd>/</Kbd>
            <span>to focus this field.</span>
          </p>
        </div>
      ) : (
        <div className="mt-5" aria-live="polite">
          {/* Loading */}
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-[22px] w-56 rounded-[8px]" />
              <Card className="space-y-2 p-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-[58px] w-full rounded-[12px]" />
                ))}
              </Card>
            </div>
          ) : error ? (
            <Card>
              <ErrorBlock message={error} onRetry={() => setReloadKey((k) => k + 1)} />
            </Card>
          ) : result?.query === urlQ ? (
            <>
              {/* Summary */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] text-muted">
                  {total > 0 ? (
                    <>
                      <span className="font-bold text-fg">{total}</span> result{total === 1 ? '' : 's'} for{' '}
                      <span className="font-bold text-fg">“{urlQ}”</span>
                    </>
                  ) : (
                    <>
                      No results for <span className="font-bold text-fg">“{urlQ}”</span>
                    </>
                  )}
                </p>
                <p className="text-[12px] text-muted">Up to 5 matches per module, most recently updated first</p>
              </div>

              {groups.length === 0 ? (
                <Card className="px-4 py-10 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-surface-3 text-muted">
                    <SearchX className="h-6 w-6" />
                  </span>
                  <h2 className="mt-3 text-[15px] font-bold text-fg">We couldn&apos;t find anything matching “{urlQ}”</h2>
                  <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted">
                    Try a different spelling, a shorter word, an email address, or a record number such as a lead or deal number. Search only covers records you have permission to view.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {available.slice(0, 4).map((m) => (
                      <button
                        key={m.type}
                        type="button"
                        onClick={() => goBrowse(m.href)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[12.5px] font-semibold text-fg-2 transition-colors hover:border-primary/40 hover:text-primary"
                      >
                        Browse {m.label}
                      </button>
                    ))}
                  </div>
                </Card>
              ) : (
                <div className="space-y-4">
                  {groups.map((g) => {
                    const info = MODULE_BY_TYPE[g.type];
                    const Icon = info?.icon ?? Search;
                    return (
                      <Card key={g.type} className="overflow-hidden">
                        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2/40 px-3.5 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className={cn('flex h-7 w-7 items-center justify-center rounded-[8px]', info?.tone ?? 'bg-primary-soft text-primary')}>
                              <Icon className="h-4 w-4" />
                            </span>
                            <h2 className="text-[13.5px] font-bold text-fg">{g.label}</h2>
                            <Badge tone="muted">{g.items.length}</Badge>
                          </div>
                          {info ? (
                            <Link href={info.href} className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline">
                              View all {g.label.toLowerCase()}
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          ) : null}
                        </div>
                        <ul className="divide-y divide-border">
                          {g.items.map((item) => (
                            <li key={item.id}>
                              <Link
                                href={item.link}
                                className="group flex items-center gap-3 px-3.5 py-3 transition-colors hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ring)]"
                              >
                                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]', info?.tone ?? 'bg-primary-soft text-primary')}>
                                  <Icon className="h-4 w-4" />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-[13.5px] font-bold text-fg group-hover:text-primary">{item.title}</span>
                                    {item.meta ? <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[12px] font-semibold text-fg-2">{item.meta}</span> : null}
                                  </span>
                                  {item.subtitle ? <span className="mt-0.5 block truncate text-[12px] text-muted">{item.subtitle}</span> : null}
                                </span>
                                <ArrowUpRight className="h-4 w-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </Card>
                    );
                  })}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
