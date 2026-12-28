'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Hash, MoreHorizontal, Pencil, Plus, RefreshCw, Tag, Tags, Trash2 } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, SearchInput, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { ColorPicker, Panel } from './shared';

interface TagRow {
  id: string;
  name: string;
  color: string;
  usageCount: number;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const FORM_ID = 'tag-form';

/** Tint a hex colour so it can be used as a soft chip background in both themes. */
function chipStyle(color: string): React.CSSProperties {
  const hex = HEX_RE.test(color) ? color : '#7657F6';
  return {
    backgroundColor: `${hex}1f`,
    borderColor: `${hex}55`,
    color: hex,
  };
}

export default function TagsTab() {
  const { can } = useAuth();
  const canManage = can('settings.update');
  const res = useApi<TagRow[]>('/tags');
  const tags = React.useMemo(() => res.data ?? [], [res.data]);

  const [search, setSearch] = React.useState('');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<TagRow | null>(null);
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState('#7657F6');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<TagRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tags;
    return tags.filter((t) => t.name.toLowerCase().includes(q));
  }, [tags, search]);

  const totalUsage = tags.reduce((s, t) => s + t.usageCount, 0);
  const unused = tags.filter((t) => t.usageCount === 0).length;

  const openCreate = () => {
    setEditing(null);
    setName('');
    setColor('#7657F6');
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (t: TagRow) => {
    setEditing(t);
    setName(t.name);
    setColor(t.color || '#7657F6');
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Tag name is required.';
    if (!HEX_RE.test(color.trim())) next.color = 'Choose a preset or enter a 6-digit hex colour such as #7657F6.';
    if (Object.keys(next).length > 0) {
      setErrors(next);
      setFormError('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api(`/tags/${editing.id}`, { method: 'PATCH', body: { name: name.trim(), color: color.trim() } });
        toast.success('Tag updated. Records using it show the new name and colour.');
      } else {
        await api('/tags', { method: 'POST', body: { name: name.trim(), color: color.trim() } });
        toast.success(`Tag “${name.trim()}” created.`);
      }
      setFormOpen(false);
      res.refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save the tag.');
    } finally {
      setSaving(false);
    }
  };

  const removeTag = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api(`/tags/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success(`Tag “${confirmDelete.name}” deleted.`);
      setConfirmDelete(null);
      res.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-primary-soft text-primary">
            <Tags className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Tags created</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{tags.length}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-success-soft text-success">
            <Hash className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Tag assignments</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{totalUsage}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-surface-3 text-fg-2">
            <Tag className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-medium text-muted">Not used yet</p>
            <p className="text-[20px] font-extrabold leading-tight tabular-nums text-fg">{unused}</p>
          </div>
        </Card>
      </div>

      <Panel
        icon={<Tags className="h-4 w-4" />}
        title="Workspace tags"
        description="Tags let your team organise leads, contacts, companies and deals across pipelines — for example “Enterprise”, “Renewal” or “Event 2026”."
        actions={
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Refresh tags" title="Refresh" onClick={res.refresh} disabled={res.loading}>
              <RefreshCw className={cn('h-4 w-4', res.loading && 'animate-spin')} />
            </Button>
            {canManage ? (
              <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New tag
              </Button>
            ) : null}
          </>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Search tags…" className="min-w-[180px] flex-1" ariaLabel="Search tags" />
          {search ? (
            <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
              Clear
            </Button>
          ) : null}
        </div>

        {res.loading && !res.data ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[74px] w-full rounded-[12px]" />
            ))}
          </div>
        ) : res.error && !res.data ? (
          <ErrorBlock message={res.error} onRetry={res.refresh} />
        ) : tags.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-border px-4 py-9 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-[13px] bg-primary-soft text-primary">
              <Tags className="h-5 w-5" />
            </span>
            <h4 className="mt-3 text-[14px] font-bold text-fg">No tags yet</h4>
            <p className="mx-auto mt-1 max-w-md text-[12.5px] leading-relaxed text-muted">
              Create colour-coded tags to segment records and quickly filter lists. You can also add new tags directly from any record using the tag field.
            </p>
            {canManage ? (
              <Button className="mt-4" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                Create your first tag
              </Button>
            ) : null}
          </div>
        ) : filtered.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-border px-4 py-7 text-center text-[13px] text-muted">
            No tags match “{search}”.{' '}
            <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSearch('')}>
              Clear search
            </button>
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {filtered.map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-[12px] border border-border bg-surface px-3 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]" style={{ backgroundColor: `${HEX_RE.test(t.color) ? t.color : '#7657F6'}1f`, color: HEX_RE.test(t.color) ? t.color : '#7657F6' }} aria-hidden="true">
                  <Tag className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate">
                    <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2.5 py-0.5 text-[12.5px] font-bold" style={chipStyle(t.color)}>
                      {t.name}
                    </span>
                  </p>
                  <p className="mt-1 text-[12px] text-muted">
                    {t.usageCount > 0 ? `Used on ${t.usageCount} record${t.usageCount === 1 ? '' : 's'}` : 'Not used on any record yet'}
                    <span className="mx-1.5">·</span>
                    <span className="font-mono">{HEX_RE.test(t.color) ? t.color.toUpperCase() : '#7657F6'}</span>
                  </p>
                </div>
                {canManage ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button variant="secondary" size="icon-sm" aria-label={`Edit tag ${t.name}`} title="Edit tag" onClick={() => openEdit(t)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <DropdownMenu
                      align="right"
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${t.name}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      }
                      items={[{ label: 'Delete tag', icon: <Trash2 className="h-4 w-4" />, danger: true, onClick: () => setConfirmDelete(t) }]}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <p className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border pt-3 text-[12px] text-muted">
          <Badge tone="outline">Tip</Badge>
          Renaming a tag updates every record that uses it. Deleting a tag removes it from all records but leaves the records themselves untouched.
        </p>
      </Panel>

      {!canManage ? (
        <p className="px-1 text-[12px] text-muted">
          You have read-only access to tags. The <span className="font-semibold text-fg-2">settings.update</span> permission is required to create, edit or delete tags.
        </p>
      ) : null}

      {/* Create / edit modal */}
      <Modal
        open={formOpen}
        onClose={() => {
          if (!saving) setFormOpen(false);
        }}
        size="md"
        title={editing ? `Edit tag “${editing.name}”` : 'New tag'}
        description={
          editing
            ? 'The new name and colour apply everywhere this tag is shown, including existing records.'
            : 'Give the tag a clear, short name. Colours help your team scan records at a glance.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form={FORM_ID} loading={saving} disabled={!name.trim()}>
              {editing ? 'Save changes' : 'Create tag'}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="space-y-4">
          <FormError message={formError} />
          <Field label="Tag name" htmlFor="tag-name" required error={errors.name} hint="Up to 40 characters. Names are unique within the workspace.">
            <Input
              id="tag-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrors((x) => (x.name ? { ...x, name: '' } : x));
              }}
              maxLength={40}
              placeholder="e.g. Enterprise"
              autoFocus
            />
          </Field>
          <Field label="Colour" htmlFor="tag-color" required error={errors.color}>
            <ColorPicker
              value={color}
              onChange={(v) => {
                setColor(v);
                setErrors((x) => (x.color ? { ...x, color: '' } : x));
              }}
              label="Tag colour"
            />
          </Field>
          <div className="rounded-[12px] border border-border bg-surface-2/50 px-3.5 py-3">
            <p className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted">Preview</p>
            <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-bold" style={chipStyle(HEX_RE.test(color) ? color : '#7657F6')}>
              <Tag className="h-3.5 w-3.5" />
              {name.trim() || 'Tag name'}
            </span>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeTag}
        loading={deleting}
        title={`Delete tag “${confirmDelete?.name ?? ''}”?`}
        message={
          confirmDelete && confirmDelete.usageCount > 0 ? (
            <>
              This tag is currently used on <span className="font-semibold text-fg">{confirmDelete.usageCount}</span> record{confirmDelete.usageCount === 1 ? '' : 's'}. Deleting it removes the tag from those records — the records themselves are not affected. This cannot be undone.
            </>
          ) : (
            <>This tag isn&apos;t used on any records and will be permanently removed. This cannot be undone.</>
          )
        }
        confirmLabel="Delete tag"
      />
    </div>
  );
}
