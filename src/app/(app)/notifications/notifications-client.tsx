'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  AtSign,
  Bell,
  BellRing,
  Briefcase,
  Check,
  CheckCheck,
  CircleDollarSign,
  Clock,
  ExternalLink,
  Handshake,
  Inbox,
  Mail,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  UserPlus,
  Workflow,
} from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, SearchInput, Skeleton } from '@/components/ui';
import { ErrorBlock, PageHeader, ServerPagination } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn, formatDateTime, relativeTime } from '@/lib/client/format';
import { useDebounced, useList } from '@/lib/client/hooks';

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

type Filter = 'all' | 'unread';

function iconFor(type: string): { icon: React.ReactNode; tone: string } {
  const t = type.toLowerCase();
  if (t.includes('lead')) return { icon: <Sparkles className="h-4 w-4" />, tone: 'bg-info-soft text-info' };
  if (t.includes('deal') || t.includes('stage') || t.includes('won') || t.includes('pipeline')) return { icon: <Briefcase className="h-4 w-4" />, tone: 'bg-primary-soft text-primary' };
  if (t.includes('task')) return { icon: <Check className="h-4 w-4" />, tone: 'bg-success-soft text-success' };
  if (t.includes('meeting') || t.includes('event') || t.includes('calendar') || t.includes('reminder')) return { icon: <Clock className="h-4 w-4" />, tone: 'bg-warning-soft text-warning' };
  if (t.includes('email')) return { icon: <Mail className="h-4 w-4" />, tone: 'bg-info-soft text-info' };
  if (t.includes('mention') || t.includes('note')) return { icon: <AtSign className="h-4 w-4" />, tone: 'bg-accent-soft text-accent' };
  if (t.includes('target') || t.includes('quota')) return { icon: <Target className="h-4 w-4" />, tone: 'bg-accent-soft text-accent' };
  if (t.includes('quote')) return { icon: <CircleDollarSign className="h-4 w-4" />, tone: 'bg-success-soft text-success' };
  if (t.includes('contact') || t.includes('company')) return { icon: <Handshake className="h-4 w-4" />, tone: 'bg-primary-soft text-primary' };
  if (t.includes('assign')) return { icon: <UserPlus className="h-4 w-4" />, tone: 'bg-primary-soft text-primary' };
  if (t.includes('automation') || t.includes('workflow')) return { icon: <Workflow className="h-4 w-4" />, tone: 'bg-primary-soft text-primary' };
  if (t.includes('activity')) return { icon: <TrendingUp className="h-4 w-4" />, tone: 'bg-success-soft text-success' };
  return { icon: <Bell className="h-4 w-4" />, tone: 'bg-surface-3 text-fg-2' };
}

function typeLabel(type: string): string {
  return type
    .replace(/[_.]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export default function NotificationsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can, setUnread, refreshMe } = useAuth();
  const canView = can('notifications.view');

  const [filter, setFilter] = React.useState<Filter>(searchParams.get('filter') === 'unread' ? 'unread' : 'all');
  const [search, setSearch] = React.useState('');
  const q = useDebounced(search, 250);
  const [page, setPage] = React.useState(1);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<NotificationRow | null>(null);

  const query = React.useMemo(
    () => ({ unread: filter === 'unread' ? 'true' : undefined, page, pageSize: 20 }),
    [filter, page],
  );
  const list = useList<NotificationRow>(canView ? '/notifications' : null, query);
  const meta = list.meta as { unread?: number; total?: number };

  // Keep the topbar bell badge in sync with the unread count reported by the API.
  React.useEffect(() => {
    if (typeof meta?.unread === 'number') setUnread(meta.unread);
  }, [meta?.unread, setUnread]);

  React.useEffect(() => {
    setPage(1);
  }, [filter]);

  const visible = React.useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return list.rows;
    return list.rows.filter((n) => `${n.title} ${n.body ?? ''} ${n.type}`.toLowerCase().includes(term));
  }, [list.rows, q]);

  const unread = meta?.unread ?? 0;
  const total = meta?.total ?? list.rows.length;

  const markRead = async (n: NotificationRow) => {
    if (n.readAt) return;
    setBusy(`read-${n.id}`);
    try {
      await api(`/notifications/${n.id}`, { method: 'PATCH' });
      list.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const openNotification = async (n: NotificationRow) => {
    if (!n.link) {
      await markRead(n);
      return;
    }
    if (!n.readAt) {
      setBusy(`open-${n.id}`);
      try {
        await api(`/notifications/${n.id}`, { method: 'PATCH' });
        setUnread(Math.max(0, unread - 1));
      } catch {
        /* navigation should not be blocked by a failed read receipt */
      } finally {
        setBusy(null);
      }
    }
    router.push(n.link);
  };

  const markAll = async () => {
    setMarkingAll(true);
    try {
      const res = await api<{ updated: number }>('/notifications/read-all', { method: 'POST' });
      toast.success(res.updated > 0 ? `${res.updated} notification${res.updated === 1 ? '' : 's'} marked as read.` : 'You are already all caught up.');
      setUnread(0);
      list.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setMarkingAll(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(`delete-${confirmDelete.id}`);
    try {
      await api(`/notifications/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success('Notification deleted.');
      setConfirmDelete(null);
      list.refresh();
      void refreshMe();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  if (!canView) {
    return (
      <div>
        <PageHeader icon={<BellRing className="h-5 w-5" />} title="Notifications" />
        <Card className="p-8 text-center">
          <BellRing className="mx-auto h-8 w-8 text-muted" />
          <p className="mt-3 text-sm font-semibold text-fg">You don&apos;t have access to notifications</p>
          <p className="mt-1 text-[13px] text-muted">Ask a workspace administrator if you need the notifications permission.</p>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        icon={<BellRing className="h-5 w-5" />}
        title="Notifications"
        description="Every alert sent to you in one place — lead assignments, deal milestones, task reminders, mentions, automation results and target updates."
        actions={
          <>
            <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => list.refresh()} loading={list.loading && list.rows.length > 0}>
              Refresh
            </Button>
            <Button leftIcon={<CheckCheck className="h-4 w-4" />} onClick={() => void markAll()} loading={markingAll} disabled={unread === 0}>
              Mark all read
            </Button>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
            <Inbox className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">{filter === 'unread' ? 'Unread notifications' : 'Total notifications'}</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{total}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]', unread > 0 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success')}>
            <BellRing className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Unread</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">
              {unread}
              {unread === 0 ? <span className="ml-2 text-[12px] font-semibold text-success">All caught up</span> : null}
            </p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-surface-3 text-fg-2">
            <CheckCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-muted">Read</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{Math.max(0, total - unread)}</p>
          </div>
        </Card>
      </div>

      <Card className="mb-4 flex flex-wrap items-center gap-2.5 p-3">
        <div className="inline-flex rounded-[10px] border border-border bg-surface-2 p-0.5" role="group" aria-label="Filter notifications">
          {(
            [
              { value: 'all', label: 'All', count: filter === 'all' ? total : undefined },
              { value: 'unread', label: 'Unread', count: unread },
            ] as Array<{ value: Filter; label: string; count?: number }>
          ).map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              aria-pressed={filter === f.value}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12.5px] font-semibold transition-colors',
                filter === f.value ? 'bg-primary text-white shadow-sm' : 'text-muted hover:text-fg',
              )}
            >
              {f.label}
              {typeof f.count === 'number' ? (
                <span className={cn('rounded-full px-1.5 text-[12px] font-bold leading-4', filter === f.value ? 'bg-white/20 text-white' : 'bg-surface-3 text-muted')}>{f.count}</span>
              ) : null}
            </button>
          ))}
        </div>
        <SearchInput value={search} onChange={setSearch} placeholder="Search this page by title, message or type…" className="min-w-[220px] flex-1" />
        {q ? (
          <span className="text-[12px] text-muted">
            {visible.length} of {list.rows.length} shown
          </span>
        ) : null}
      </Card>

      {list.error && list.rows.length === 0 ? (
        <Card>
          <ErrorBlock message={list.error} onRetry={list.refresh} />
        </Card>
      ) : list.loading && list.rows.length === 0 ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[84px] w-full rounded-[14px]" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <Card className="px-4 py-14 text-center">
          {q ? (
            <>
              <Bell className="mx-auto h-8 w-8 text-muted" />
              <p className="mt-3 text-sm font-semibold text-fg">No notifications match “{q}” on this page</p>
              <p className="mt-1 text-[13px] text-muted">Try a different search term, or clear the search to see every notification.</p>
              <Button className="mt-4" variant="secondary" size="sm" onClick={() => setSearch('')}>
                Clear search
              </Button>
            </>
          ) : filter === 'unread' ? (
            <>
              <CheckCheck className="mx-auto h-8 w-8 text-success" />
              <p className="mt-3 text-sm font-semibold text-fg">You&apos;re all caught up</p>
              <p className="mt-1 text-[13px] text-muted">There are no unread notifications. New alerts about your leads, deals, tasks and mentions will appear here.</p>
              <Button className="mt-4" variant="secondary" size="sm" onClick={() => setFilter('all')}>
                View all notifications
              </Button>
            </>
          ) : (
            <>
              <Bell className="mx-auto h-8 w-8 text-muted" />
              <p className="mt-3 text-sm font-semibold text-fg">No notifications yet</p>
              <p className="mt-1 text-[13px] text-muted">
                You&apos;ll be notified here when leads are assigned to you, deals move or close, tasks are due, someone mentions you, or an automation needs attention.
              </p>
              <Link href="/settings?tab=notifications" className="mt-4 inline-block text-[13px] font-semibold text-primary hover:underline">
                Notification preferences →
              </Link>
            </>
          )}
        </Card>
      ) : (
        <>
          <ul className="space-y-2">
            {visible.map((n) => {
              const { icon, tone } = iconFor(n.type);
              const isUnread = !n.readAt;
              return (
                <li key={n.id}>
                  <Card
                    className={cn(
                      'group relative flex items-start gap-3 px-4 py-3.5 transition-colors',
                      isUnread ? 'border-primary/35 bg-primary-soft/25' : 'opacity-90 hover:opacity-100',
                    )}
                  >
                    {isUnread ? <span className="absolute left-0 top-1/2 h-8 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" aria-hidden="true" /> : null}
                    <span className={cn('mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]', tone)}>{icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {n.link ? (
                          <button
                            type="button"
                            onClick={() => void openNotification(n)}
                            disabled={busy === `open-${n.id}`}
                            className={cn(
                              'text-left text-[14px] leading-snug hover:text-primary hover:underline',
                              isUnread ? 'font-extrabold text-fg' : 'font-semibold text-fg-2',
                            )}
                          >
                            {n.title}
                          </button>
                        ) : (
                          <p className={cn('text-[14px] leading-snug', isUnread ? 'font-extrabold text-fg' : 'font-semibold text-fg-2')}>{n.title}</p>
                        )}
                        {isUnread ? <Badge tone="primary" className="!px-1.5 !py-0 !text-[12px]">New</Badge> : null}
                        <Badge tone="muted" className="!px-1.5 !py-0 !text-[12px]">{typeLabel(n.type)}</Badge>
                      </div>
                      {n.body ? <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-fg-2">{n.body}</p> : null}
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted">
                        <span title={formatDateTime(n.createdAt)}>{relativeTime(n.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(n.createdAt)}</span>
                        {n.readAt ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-success">
                              <Check className="h-3 w-3" /> Read
                            </span>
                          </>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {n.link ? (
                        <Button variant="secondary" size="sm" rightIcon={<ExternalLink className="h-3.5 w-3.5" />} onClick={() => void openNotification(n)} loading={busy === `open-${n.id}`}>
                          Open
                        </Button>
                      ) : null}
                      {isUnread ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Mark “${n.title}” as read`}
                          title="Mark as read"
                          onClick={() => void markRead(n)}
                          disabled={busy === `read-${n.id}`}
                          className="hover:!bg-success-soft hover:!text-success"
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete “${n.title}”`}
                        title="Delete notification"
                        onClick={() => setConfirmDelete(n)}
                        className="hover:!bg-danger-soft hover:!text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
          <ServerPagination meta={list.meta} onPage={setPage} className="mt-4" />
          {q ? (
            <p className="mt-2 text-center text-[12px] text-muted">Search filters the current page. Use the page controls to browse older notifications.</p>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={Boolean(confirmDelete && busy === `delete-${confirmDelete.id}`)}
        title="Delete this notification?"
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.title}</span> will be removed from your notifications. This can&apos;t be undone.
          </>
        }
        confirmLabel="Delete notification"
      />
    </div>
  );
}
