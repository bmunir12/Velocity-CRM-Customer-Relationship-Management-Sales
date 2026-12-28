'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck, Inbox } from 'lucide-react';
import { api, apiList, errorMessage } from '@/lib/client/api';
import { cn, relativeTime } from '@/lib/client/format';
import { useAuth } from '@/components/app/auth-provider';

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationBell() {
  const { me, setUnread, can } = useAuth();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [rows, setRows] = React.useState<NotificationRow[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const unread = me?.unreadNotifications ?? 0;
  const canView = can('notifications.view');

  const load = React.useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiList<NotificationRow>('/notifications', { query: { pageSize: 8 } });
      setRows(res.data);
      if (typeof res.meta.unread === 'number') setUnread(res.meta.unread);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canView, setUnread]);

  React.useEffect(() => {
    if (open) void load();
  }, [open, load]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openItem = async (n: NotificationRow) => {
    if (!n.readAt) {
      try {
        await api(`/notifications/${n.id}`, { method: 'PATCH' });
        setRows((prev) => prev.map((r) => (r.id === n.id ? { ...r, readAt: new Date().toISOString() } : r)));
        setUnread(Math.max(0, unread - 1));
      } catch {
        /* non-blocking */
      }
    }
    setOpen(false);
    if (n.link) router.push(n.link);
  };

  const markAll = async () => {
    try {
      await api('/notifications/read-all', { method: 'POST' });
      const now = new Date().toISOString();
      setRows((prev) => prev.map((r) => ({ ...r, readAt: r.readAt ?? now })));
      setUnread(0);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (!canView) return null;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative flex h-10 w-10 items-center justify-center rounded-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[12px] font-bold leading-none text-white ring-2 ring-surface">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div role="dialog" aria-label="Notifications" className="vc-panel vc-animate-in absolute right-0 top-[calc(100%+8px)] z-50 w-[min(92vw,380px)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-sm font-bold text-fg">Notifications {unread > 0 ? <span className="ml-1 rounded-full bg-primary-soft px-2 py-0.5 text-[12px] font-bold text-primary">{unread} new</span> : null}</p>
            <button type="button" onClick={() => void markAll()} disabled={unread === 0} className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline disabled:opacity-50 disabled:no-underline">
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {loading && rows.length === 0 ? (
              <div className="px-4 py-8 text-center text-[13px] text-muted">Loading notifications…</div>
            ) : error ? (
              <div className="px-4 py-6 text-center text-[13px] text-danger">{error}</div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-8 text-center text-muted">
                <Inbox className="mb-2 h-7 w-7 opacity-60" />
                <p className="text-[13px]">You&apos;re all caught up.</p>
              </div>
            ) : (
              rows.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void openItem(n)}
                  className={cn('flex w-full items-start gap-3 border-b border-border px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-surface-2', !n.readAt && 'bg-primary-soft/40')}
                >
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-border-strong' : 'bg-primary')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-fg">{n.title}</span>
                    {n.body ? <span className="mt-0.5 block line-clamp-2 text-[12.5px] text-muted">{n.body}</span> : null}
                    <span className="mt-1 block text-[12px] text-muted">{relativeTime(n.createdAt)}</span>
                  </span>
                </button>
              ))
            )}
          </div>
          <div className="border-t border-border bg-surface-2 px-4 py-2.5 text-center">
            <Link href="/notifications" onClick={() => setOpen(false)} className="text-[13px] font-semibold text-primary hover:underline">
              View all notifications
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
