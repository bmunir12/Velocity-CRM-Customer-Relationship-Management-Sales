'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Activity,
  CalendarDays,
  CheckSquare,
  Download,
  FileText,
  Mail,
  MessageSquare,
  Paperclip,
  PhoneCall,
  Plus,
  Send,
  StickyNote,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  History,
  X,
} from 'lucide-react';
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, Skeleton, Textarea } from '@/components/ui';
import { ErrorBlock, useAction } from '@/components/app/common';
import { useAuth } from '@/components/app/auth-provider';
import { api, downloadFile, errorMessage } from '@/lib/client/api';
import { cn, formatDate, formatDateTime, relativeTime, titleCase } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';

export type RecordEntity = 'lead' | 'contact' | 'company' | 'deal';
export type CustomFieldModule = 'LEAD' | 'CONTACT' | 'COMPANY' | 'DEAL';

function person(p?: { firstName?: string | null; lastName?: string | null } | null): string {
  if (!p) return 'System';
  return `${p.firstName || ''} ${p.lastName || ''}`.trim() || 'System';
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export interface TimelineItem {
  id: string;
  kind: 'activity' | 'task' | 'note' | 'email' | 'event' | 'quote' | 'stage' | 'attachment' | 'created' | 'converted';
  title: string;
  description?: string | null;
  timestamp: string;
  user?: { id: string; firstName: string; lastName: string; avatarUrl?: string | null } | null;
  meta?: Record<string, any>;
}

const TIMELINE_META: Record<string, { icon: React.ReactNode; tone: string }> = {
  activity: { icon: <PhoneCall className="h-3.5 w-3.5" />, tone: 'bg-accent-soft text-accent' },
  task: { icon: <CheckSquare className="h-3.5 w-3.5" />, tone: 'bg-primary-soft text-primary' },
  note: { icon: <StickyNote className="h-3.5 w-3.5" />, tone: 'bg-warning-soft text-warning' },
  email: { icon: <Mail className="h-3.5 w-3.5" />, tone: 'bg-info-soft text-info' },
  event: { icon: <CalendarDays className="h-3.5 w-3.5" />, tone: 'bg-primary-soft text-primary' },
  quote: { icon: <FileText className="h-3.5 w-3.5" />, tone: 'bg-success-soft text-success' },
  stage: { icon: <TrendingUp className="h-3.5 w-3.5" />, tone: 'bg-primary-soft text-primary' },
  attachment: { icon: <Paperclip className="h-3.5 w-3.5" />, tone: 'bg-surface-3 text-fg-2' },
  created: { icon: <Plus className="h-3.5 w-3.5" />, tone: 'bg-success-soft text-success' },
  converted: { icon: <UserPlus className="h-3.5 w-3.5" />, tone: 'bg-success-soft text-success' },
};

export function TimelinePanel({ entity, id, limit }: { entity: RecordEntity; id: string; limit?: number }) {
  const { data, loading, error, refresh } = useApi<TimelineItem[]>('/timeline', { entity, id });
  const items = data ?? [];
  const shown = limit ? items.slice(0, limit) : items;

  if (error) return <ErrorBlock message={error} onRetry={refresh} />;
  if (loading && !data) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-48" />
              <Skeleton className="h-3 w-full max-w-sm" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (shown.length === 0) {
    return <EmptyState icon={<History className="h-6 w-6" />} title="No activity yet" description="Calls, emails, tasks, notes and stage changes will appear here as your team works this record." />;
  }

  return (
    <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-border">
      {shown.map((item) => {
        const meta = TIMELINE_META[item.kind] ?? TIMELINE_META.created;
        return (
          <li key={item.id} className="relative flex gap-3.5">
            <span className={cn('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-[var(--surface)]', meta.tone)}>{meta.icon}</span>
            <div className="min-w-0 flex-1 rounded-[12px] border border-border bg-surface-2/60 px-3.5 py-2.5">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <p className="text-[13.5px] font-semibold text-fg">{item.title}</p>
                <time className="shrink-0 text-[12px] font-medium text-muted" dateTime={item.timestamp} title={formatDateTime(item.timestamp)}>
                  {relativeTime(item.timestamp)}
                </time>
              </div>
              {item.description ? <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-fg-2">{item.description}</p> : null}
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                <span>{item.user ? person(item.user) : 'System'}</span>
                <span aria-hidden="true">·</span>
                <span>{formatDateTime(item.timestamp)}</span>
                {item.kind === 'quote' && item.meta?.quoteId ? (
                  <Link href={`/quotes?open=${item.meta.quoteId}`} className="font-semibold text-primary hover:underline">
                    Open quote
                  </Link>
                ) : null}
                {item.kind === 'stage' && item.meta?.to?.name ? (
                  <Badge color={item.meta.to.color}>{item.meta.to.name}</Badge>
                ) : null}
                {item.kind === 'email' && item.meta?.status ? (
                  <Badge tone={item.meta.status === 'SENT' ? 'success' : item.meta.status === 'FAILED' ? 'danger' : 'muted'}>{titleCase(item.meta.status)}</Badge>
                ) : null}
                {item.kind === 'email' && item.meta?.error ? <span className="text-danger">{item.meta.error}</span> : null}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export function NotesPanel({ entity, id, canWrite = true }: { entity: RecordEntity; id: string; canWrite?: boolean }) {
  const { me } = useAuth();
  const { data, loading, error, refresh } = useApi<TimelineItem[]>('/timeline', { entity, id });
  const [body, setBody] = React.useState('');
  const [posting, setPosting] = React.useState(false);
  const [deleting, setDeleting] = React.useState<TimelineItem | null>(null);
  const [busyDelete, setBusyDelete] = React.useState(false);
  const notes = (data ?? []).filter((i) => i.kind === 'note');

  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text) {
      toast.error('Write a note first.');
      return;
    }
    setPosting(true);
    try {
      const payload: Record<string, string> = { body: text };
      const key = `${entity}Id`;
      payload[key] = id;
      await api('/notes', { method: 'POST', body: payload });
      setBody('');
      toast.success('Note added.');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPosting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await api(`/notes/${deleting.meta?.noteId}`, { method: 'DELETE' });
      toast.success('Note deleted.');
      setDeleting(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div>
      {canWrite ? (
        <form onSubmit={post} className="mb-5 rounded-[14px] border border-border bg-surface-2/60 p-3.5">
          <Textarea
            aria-label="New note"
            rows={3}
            placeholder="Write a note about this record… Use @name to mention a teammate."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={5000}
            disabled={posting}
          />
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-[12px] text-muted">Mention teammates with @firstname — they&apos;ll be notified.</span>
            <Button type="submit" size="sm" loading={posting} leftIcon={<Send className="h-3.5 w-3.5" />} disabled={!body.trim()}>
              Post note
            </Button>
          </div>
        </form>
      ) : null}

      {error ? (
        <ErrorBlock message={error} onRetry={refresh} />
      ) : loading && !data ? (
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : notes.length === 0 ? (
        <EmptyState icon={<MessageSquare className="h-6 w-6" />} title="No notes yet" description="Capture call recaps, next steps and insights so the whole team stays in the loop." />
      ) : (
        <ul className="space-y-3">
          {notes.map((n) => {
            const mine = n.meta?.authorId === me?.user.id;
            return (
              <li key={n.id} className="rounded-[12px] border border-border bg-surface p-3.5">
                <div className="flex items-start gap-3">
                  <Avatar name={n.user ? person(n.user) : 'User'} src={n.user?.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-fg">
                        {n.user ? person(n.user) : 'User'}
                        <span className="ml-2 text-[12px] font-normal text-muted" title={formatDateTime(n.timestamp)}>
                          {relativeTime(n.timestamp)}
                        </span>
                      </p>
                      {mine ? (
                        <button type="button" onClick={() => setDeleting(n)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-semibold text-muted hover:bg-danger-soft hover:text-danger" aria-label="Delete note">
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      ) : null}
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-fg-2">{n.description}</p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={busyDelete}
        title="Delete this note?"
        message="This note will be permanently removed from the record timeline."
        confirmLabel="Delete note"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

interface AttachmentRow {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  uploadedById: string;
  uploadedBy?: { id: string; firstName: string; lastName: string } | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachmentsPanel({ entity, id, canWrite = true, queryKey }: { entity: RecordEntity | 'quote' | 'task'; id: string; canWrite?: boolean; queryKey?: string }) {
  const key = queryKey || `${entity}Id`;
  const { data, loading, error, refresh } = useApi<AttachmentRow[]>('/attachments', { [key]: id });
  const [uploading, setUploading] = React.useState(false);
  const [dragOver, setDragOver] = React.useState(false);
  const [deleting, setDeleting] = React.useState<AttachmentRow | null>(null);
  const [busyDelete, setBusyDelete] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const rows = data ?? [];

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append(key, id);
      await api('/attachments', { method: 'POST', formData: form });
      toast.success(`${file.name} uploaded.`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await api(`/attachments/${deleting.id}`, { method: 'DELETE' });
      toast.success('Attachment deleted.');
      setDeleting(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyDelete(false);
    }
  };

  const download = async (row: AttachmentRow) => {
    try {
      await downloadFile(`/attachments/${row.id}/download`, undefined, row.fileName);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div>
      {canWrite ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void upload(file);
          }}
          className={cn(
            'mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border-2 border-dashed px-4 py-4 transition-colors',
            dragOver ? 'border-primary bg-primary-soft' : 'border-border-strong bg-surface-2/60',
          )}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
              <Upload className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[13.5px] font-semibold text-fg">Drop a file here or browse</p>
              <p className="text-[12px] text-muted">Documents, images and spreadsheets up to 10 MB.</p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()} loading={uploading}>
            Choose file
          </Button>
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            aria-label="Upload attachment"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
        </div>
      ) : null}

      {error ? (
        <ErrorBlock message={error} onRetry={refresh} />
      ) : loading && !data ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<Paperclip className="h-6 w-6" />} title="No attachments" description="Upload proposals, contracts, call recordings or any file related to this record." />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-[12px] border border-border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-3 bg-surface px-3.5 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-3 text-primary">
                <FileText className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-fg">{row.fileName}</p>
                <p className="text-[12px] text-muted">
                  {formatBytes(row.size)} · {row.uploadedBy ? person(row.uploadedBy) : 'Unknown'} · {formatDate(row.createdAt)}
                </p>
              </div>
              <Button variant="ghost" size="icon-sm" onClick={() => void download(row)} aria-label={`Download ${row.fileName}`} title="Download">
                <Download className="h-4 w-4" />
              </Button>
              {canWrite ? (
                <Button variant="ghost" size="icon-sm" onClick={() => setDeleting(row)} aria-label={`Delete ${row.fileName}`} title="Delete" className="hover:!bg-danger-soft hover:!text-danger">
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={busyDelete}
        title="Delete this attachment?"
        message={<>“{deleting?.fileName}” will be permanently deleted and can no longer be downloaded.</>}
        confirmLabel="Delete file"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Custom fields
// ---------------------------------------------------------------------------

interface CustomFieldDef {
  id: string;
  name: string;
  label: string;
  fieldType: string;
  options: string[];
}

export function formatCustomFieldValue(def: Pick<CustomFieldDef, 'fieldType'>, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : '—';
  if (def.fieldType === 'DATE' && typeof value === 'string') return formatDate(value);
  if (def.fieldType === 'DATETIME' && typeof value === 'string') return formatDateTime(value);
  return String(value);
}

export function CustomFieldsView({ module, values }: { module: CustomFieldModule; values?: Record<string, unknown> | null }) {
  const { can } = useAuth();
  const enabled = can('custom_fields.view');
  const { data } = useApi<CustomFieldDef[]>('/custom-fields', { module }, { enabled });
  const fields = (data ?? []).filter((f) => f.fieldType !== 'SECTION');
  const entries = fields.filter((f) => values && values[f.name] !== undefined && values[f.name] !== null && values[f.name] !== '');
  if (!enabled || !data) return null;
  if (fields.length === 0) return null;
  return (
    <div>
      {entries.length === 0 ? (
        <p className="text-[13px] text-muted">No custom field values have been recorded yet.</p>
      ) : (
        <dl className="grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
          {entries.map((f) => (
            <div key={f.id}>
              <dt className="text-[12px] font-semibold uppercase tracking-wide text-muted">{f.label}</dt>
              <dd className="mt-0.5 break-words text-sm text-fg">{formatCustomFieldValue(f, values?.[f.name])}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tags display
// ---------------------------------------------------------------------------

export function TagList({ tags, className }: { tags?: Array<{ id: string; name: string; color: string }> | null; className?: string }) {
  if (!tags || tags.length === 0) return <span className="text-[13px] text-muted">No tags</span>;
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {tags.map((t) => (
        <span key={t.id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-[12px] font-semibold text-fg-2">
          <span className="h-2 w-2 rounded-full" style={{ background: t.color }} aria-hidden="true" />
          {t.name}
        </span>
      ))}
    </div>
  );
}

export { Activity, PhoneCall, Target, X, useAction };
