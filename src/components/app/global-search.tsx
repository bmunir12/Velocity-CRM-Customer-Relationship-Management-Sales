'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Building2, CheckSquare, FileText, Loader2, Package, Search, Target, UserRound, Users, X } from 'lucide-react';
import { Kbd } from '@/components/ui';
import { api } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { useDebounced } from '@/lib/client/hooks';

interface SearchItem {
  id: string;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  link: string;
}

interface SearchResult {
  query: string;
  groups: Array<{ type: string; label: string; items: SearchItem[] }>;
  total: number;
}

const GROUP_ICONS: Record<string, React.ReactNode> = {
  leads: <UserRound className="h-4 w-4" />,
  contacts: <Users className="h-4 w-4" />,
  companies: <Building2 className="h-4 w-4" />,
  deals: <Target className="h-4 w-4" />,
  tasks: <CheckSquare className="h-4 w-4" />,
  products: <Package className="h-4 w-4" />,
  quotes: <FileText className="h-4 w-4" />,
};

export function GlobalSearch() {
  const router = useRouter();
  const [query, setQuery] = React.useState('');
  const debounced = useDebounced(query, 220);
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [result, setResult] = React.useState<SearchResult | null>(null);
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);

  // Global shortcut: Ctrl/Cmd+K or "/" (when not typing in a field)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
      if (e.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  React.useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  React.useEffect(() => {
    if (debounced.trim().length < 2) {
      setResult(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    api<SearchResult>('/search', { query: { q: debounced.trim() }, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setResult(res);
          setActive(0);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [debounced]);

  const flat = React.useMemo(() => (result ? result.groups.flatMap((g) => g.items.map((item) => ({ ...item, type: g.type }))) : []), [result]);

  const go = (link: string) => {
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
    router.push(link);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(flat.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flat[active]) go(flat[active].link);
      else if (query.trim().length >= 2) {
        setOpen(false);
        router.push(`/search?q=${encodeURIComponent(query.trim())}`);
      }
    }
  };

  const indexByKey = new Map<string, number>();
  for (const g of result?.groups ?? []) {
    for (const item of g.items) indexByKey.set(`${g.type}-${item.id}`, indexByKey.size);
  }

  return (
    <div ref={wrapRef} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls="global-search-results"
        aria-autocomplete="list"
        aria-label="Search leads, contacts, companies, deals and more"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Search leads, contacts, deals…"
        className="vc-input !min-h-[40px] h-10 !rounded-[12px] bg-surface-2 pl-9 pr-16 text-[13.5px]"
      />
      <div className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center gap-1 sm:flex">
        {query ? (
          <button
            type="button"
            className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-surface-3 hover:text-fg"
            onClick={() => {
              setQuery('');
              setResult(null);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <Kbd>Ctrl K</Kbd>
        )}
      </div>

      {open && query.trim().length >= 2 ? (
        <div id="global-search-results" role="listbox" className="vc-panel vc-animate-in absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-[70vh] overflow-y-auto p-2">
          {loading && !result ? (
            <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching…
            </div>
          ) : result && result.total > 0 ? (
            <>
              {result.groups.map((group) => (
                <div key={group.type} className="mb-1.5 last:mb-0">
                  <p className="px-2.5 pb-1 pt-1.5 text-[12px] font-bold uppercase tracking-wider text-muted">{group.label}</p>
                  {group.items.map((item) => {
                    const idx = indexByKey.get(`${group.type}-${item.id}`) ?? 0;
                    return (
                      <button
                        key={`${group.type}-${item.id}`}
                        type="button"
                        role="option"
                        aria-selected={idx === active}
                        onMouseEnter={() => setActive(idx)}
                        onClick={() => go(item.link)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors',
                          idx === active ? 'bg-primary-soft' : 'hover:bg-surface-3',
                        )}
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-surface-3 text-primary">{GROUP_ICONS[group.type] ?? <Search className="h-4 w-4" />}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-semibold text-fg">{item.title}</span>
                          {item.subtitle ? <span className="block truncate text-[12px] text-muted">{item.subtitle}</span> : null}
                        </span>
                        {item.meta ? <span className="hidden shrink-0 text-[12px] font-medium text-muted sm:block">{item.meta}</span> : null}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="mt-1 border-t border-border px-2.5 py-2 text-[12px] text-muted">
                Press <Kbd>Enter</Kbd> to open the highlighted result · <Kbd>Esc</Kbd> to close
              </div>
            </>
          ) : (
            <div className="px-3 py-6 text-center text-sm text-muted">
              No results for <strong className="text-fg">“{query.trim()}”</strong>. Try a name, email, company or record number.
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
