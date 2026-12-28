'use client';

import * as React from 'react';
import { toast } from 'sonner';
import {
  ArrowDown,
  ArrowUp,
  Briefcase,
  Building2,
  CircleX,
  Flag,
  ListChecks,
  Megaphone,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, DropdownMenu, Field, Input, Modal, SearchInput, Skeleton } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { LOOKUP_TYPES, LOOKUP_TYPE_LABELS } from '@/lib/constants';
import { ColorPicker, Panel } from './shared';

interface LookupOption {
  id: string;
  name: string;
  color: string | null;
  position: number;
  isDefault: boolean;
}

type LookupData = Record<string, LookupOption[]>;

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const TYPE_META: Record<string, { icon: LucideIcon; description: string; usage: string; placeholder: string }> = {
  LEAD_STATUS: {
    icon: Flag,
    description: 'The stages a lead moves through before it is converted or disqualified.',
    usage: 'Used on lead forms, list filters, dashboards and lead scoring rules.',
    placeholder: 'e.g. Contacted',
  },
  LEAD_SOURCE: {
    icon: Megaphone,
    description: 'Where your leads come from — campaigns, referrals, partners, events and more.',
    usage: 'Used for lead attribution, source reports and lead scoring rules.',
    placeholder: 'e.g. Partner referral',
  },
  DEAL_TYPE: {
    icon: Briefcase,
    description: 'Classify deals by the kind of revenue they represent.',
    usage: 'Used on deals and in pipeline and sales reports.',
    placeholder: 'e.g. Expansion',
  },
  INDUSTRY: {
    icon: Building2,
    description: 'Industries your customers operate in.',
    usage: 'Used on companies and leads for segmentation and scoring.',
    placeholder: 'e.g. Fintech',
  },
  LOST_REASON: {
    icon: CircleX,
    description: 'Reasons reps can pick when marking a deal as lost.',
    usage: 'Used on the “mark as lost” dialog and in win/loss reporting.',
    placeholder: 'e.g. Lost to competitor',
  },
};

const FORM_ID = 'lookup-form';

export default function LookupsTab() {
  const { can } = useAuth();
  const canManage = can('settings.update');
  const res = useApi<LookupData>('/lookups');
  const data = res.data;

  const [activeType, setActiveType] = React.useState<string>('LEAD_STATUS');
  const [search, setSearch] = React.useState('');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LookupOption | null>(null);
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<LookupOption | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [reordering, setReordering] = React.useState(false);

  const options = React.useMemo(() => data?.[activeType] ?? [], [data, activeType]);
  const meta = TYPE_META[activeType] ?? { icon: ListChecks, description: '', usage: '', placeholder: 'e.g. New option' };
  const MetaIcon = meta.icon;

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.name.toLowerCase().includes(q));
  }, [options, search]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setColor('');
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (o: LookupOption) => {
    setEditing(o);
    setName(o.name);
    setColor(o.color ?? '');
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Enter a name for this option.';
    if (color.trim() && !HEX_RE.test(color.trim())) next.color = 'Use a 6-digit hex colour such as #7657F6, or choose “None”.';
    if (Object.keys(next).length > 0) {
      setErrors(next);
      setFormError('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api(`/lookups/${editing.id}`, { method: 'PATCH', body: { name: name.trim(), color: color.trim() || null } });
        toast.success('Option updated.');
      } else {
        // New options default to "no colour" when the picker is left empty.
        await api('/lookups', { method: 'POST', body: { type: activeType, name: name.trim(), color: color.trim() || null } });
        toast.success(`“${name.trim()}” added to ${LOOKUP_TYPE_LABELS[activeType] ?? activeType}.`);
      }
      setFormOpen(false);
      res.refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save this option.');
    } finally {
      setSaving(false);
    }
  };

  const removeOption = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api(`/lookups/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success(`“${confirmDelete.name}” deleted.`);
      setConfirmDelete(null);
      res.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const move = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= options.length) return;
    const reordered = options.slice();
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setReordering(true);
    try {
      await Promise.all(
        reordered.map((o, i) =>
          o.position === i ? Promise.resolve() : api(`/lookups/${o.id}`, { method: 'PATCH', body: { position: i } }),
        ),
      );
      res.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setReordering(false);
    }
  };

  if (res.loading && !res.data) {
    return (
      <div className="grid gap-4 lg:grid-cols-[264px_minmax(0,1fr)]">
        <Skeleton className="h-[320px] w-full rounded-[16px]" />
        <Skeleton className="h-[460px] w-full rounded-[16px]" />
      </div>
    );
  }
  if (res.error && !res.data) {
    return (
      <Card>
        <ErrorBlock message={res.error} onRetry={res.refresh} />
      </Card>
    );
  }

  const showNoColorHint = !color.trim();

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[264px_minmax(0,1fr)]">
        {/* Type list */}
        <nav aria-label="Picklist types">
          <ul className="vc-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-2 lg:mx-0 lg:block lg:space-y-2 lg:overflow-visible lg:px-0 lg:pb-0">
            {LOOKUP_TYPES.map((t) => {
              const active = t === activeType;
              const Icon = TYPE_META[t]?.icon ?? ListChecks;
              const count = data?.[t]?.length ?? 0;
              return (
                <li key={t} className="min-w-[200px] shrink-0 lg:min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveType(t);
                      setSearch('');
                    }}
                    aria-pressed={active}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-[13px] border px-3 py-2.5 text-left transition-colors',
                      active
                        ? 'border-primary/50 bg-primary-soft/50 text-primary ring-2 ring-primary/15'
                        : 'border-border bg-surface text-fg-2 hover:border-border-strong hover:bg-surface-2',
                    )}
                  >
                    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]', active ? 'bg-primary text-white' : 'bg-surface-2 text-muted')}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[13px] font-bold', active ? 'text-primary' : 'text-fg')}>{LOOKUP_TYPE_LABELS[t] ?? t}</span>
                      <span className="block text-[12px] text-muted">
                        {count} option{count === 1 ? '' : 's'}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 hidden px-1 text-[12px] leading-relaxed text-muted lg:block">
            Changes to picklists are workspace-wide. Records that already use a removed value keep it as plain text.
          </p>
        </nav>

        {/* Options */}
        <div className="min-w-0">
          <Panel
            icon={<MetaIcon className="h-4 w-4" />}
            title={LOOKUP_TYPE_LABELS[activeType] ?? activeType}
            description={meta.description}
            actions={
              <>
                <Button variant="ghost" size="icon-sm" aria-label="Refresh picklist" title="Refresh" onClick={res.refresh} disabled={res.loading}>
                  <RefreshCw className={cn('h-4 w-4', res.loading && 'animate-spin')} />
                </Button>
                {canManage ? (
                  <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    Add option
                  </Button>
                ) : null}
              </>
            }
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder={`Search ${(LOOKUP_TYPE_LABELS[activeType] ?? '').toLowerCase()}…`} className="min-w-[180px] flex-1" ariaLabel="Search options" />
              {search ? (
                <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
                  Clear
                </Button>
              ) : null}
            </div>

            {options.length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-border px-4 py-9 text-center">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-[13px] bg-primary-soft text-primary">
                  <MetaIcon className="h-5 w-5" />
                </span>
                <h4 className="mt-3 text-[14px] font-bold text-fg">No options in this list yet</h4>
                <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">
                  Add options so they appear in picklists on forms and filters. {meta.usage}
                </p>
                {canManage ? (
                  <Button className="mt-4" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                    Add the first option
                  </Button>
                ) : null}
              </div>
            ) : filtered.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-border px-4 py-7 text-center text-[13px] text-muted">
                No options match “{search}”.{' '}
                <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSearch('')}>
                  Clear search
                </button>
              </p>
            ) : (
              <ul className="space-y-2">
                {filtered.map((o) => {
                  const realIndex = options.findIndex((x) => x.id === o.id);
                  const searching = search.trim().length > 0;
                  const validColor = Boolean(o.color && HEX_RE.test(o.color));
                  return (
                    <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-border bg-surface px-3 py-2.5">
                      {canManage && !searching ? (
                        <div className="flex shrink-0 flex-col gap-0.5">
                          <button
                            type="button"
                            aria-label={`Move ${o.name} up`}
                            title="Move up"
                            disabled={realIndex === 0 || reordering}
                            onClick={() => void move(realIndex, -1)}
                            className="flex h-6 w-6 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${o.name} down`}
                            title="Move down"
                            disabled={realIndex === options.length - 1 || reordering}
                            onClick={() => void move(realIndex, 1)}
                            className="flex h-6 w-6 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : null}
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border',
                          validColor ? 'border-transparent' : 'border-dashed border-border-strong bg-surface-2',
                        )}
                        style={validColor ? { backgroundColor: o.color ?? undefined } : undefined}
                        aria-hidden="true"
                      >
                        {!validColor ? <span className="h-2 w-2 rounded-full bg-muted" /> : null}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-bold text-fg">
                          <span className="truncate">{o.name}</span>
                          {o.isDefault ? (
                            <Badge tone="muted">
                              <Star className="mr-1 h-3 w-3" /> Seeded
                            </Badge>
                          ) : null}
                        </p>
                        <p className="text-[12px] text-muted">
                          Position {realIndex + 1}
                          {validColor ? (
                            <>
                              {' '}
                              · <span className="font-mono">{o.color?.toUpperCase()}</span>
                            </>
                          ) : (
                            ' · no colour'
                          )}
                        </p>
                      </div>
                      {canManage ? (
                        <div className="flex items-center gap-1.5">
                          <Button variant="secondary" size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEdit(o)}>
                            Edit
                          </Button>
                          <DropdownMenu
                            align="right"
                            trigger={
                              <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${o.name}`}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            }
                            items={[{ label: 'Delete option', icon: <Trash2 className="h-4 w-4" />, danger: true, onClick: () => setConfirmDelete(o) }]}
                          />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="mt-4 rounded-[10px] border border-border bg-surface-2/50 px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
              <span className="font-semibold text-fg-2">Where this list is used:</span> {meta.usage}
            </div>
          </Panel>

          {!canManage ? (
            <p className="mt-3 px-1 text-[12px] text-muted">
              You have read-only access to picklists. The <span className="font-semibold text-fg-2">settings.update</span> permission is required to add, edit, reorder or delete options.
            </p>
          ) : null}
        </div>
      </div>

      {/* Create / edit modal */}
      <Modal
        open={formOpen}
        onClose={() => {
          if (!saving) setFormOpen(false);
        }}
        size="md"
        title={editing ? `Edit “${editing.name}”` : `Add to ${LOOKUP_TYPE_LABELS[activeType] ?? activeType}`}
        description={
          editing
            ? 'Update the display name or colour. Records that already use this option are unaffected.'
            : 'New options are available immediately on forms, filters and reports. You can reorder them afterwards.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form={FORM_ID} loading={saving} disabled={!name.trim()}>
              {editing ? 'Save changes' : 'Add option'}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="space-y-4">
          <FormError message={formError} />
          <Field label="Option name" htmlFor="lookup-name" required error={errors.name} hint="Keep it short — it appears in dropdowns and badges.">
            <Input
              id="lookup-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrors((x) => (x.name ? { ...x, name: '' } : x));
              }}
              maxLength={80}
              placeholder={meta.placeholder}
              autoFocus
            />
          </Field>
          <Field
            label="Colour"
            htmlFor="lookup-color"
            error={errors.color}
            hint={editing ? 'Used for the badge or dot shown next to records with this value.' : 'Optional — pick a preset, a custom colour, or leave it neutral.'}
          >
            <ColorPicker
              value={color}
              onChange={(v) => {
                setColor(v);
                setErrors((x) => (x.color ? { ...x, color: '' } : x));
              }}
              allowNone
              label="Option colour"
            />
          </Field>
          {!editing && showNoColorHint ? (
            <p className="rounded-[10px] border border-border bg-surface-2/50 px-3 py-2 text-[12px] text-muted">
              No colour selected — this option will be shown with a neutral style. You can add a colour at any time.
            </p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeOption}
        loading={deleting}
        title={`Delete “${confirmDelete?.name ?? 'option'}”?`}
        message={
          <>
            <span className="font-semibold text-fg">{confirmDelete?.name}</span> will no longer be offered in {LOOKUP_TYPE_LABELS[activeType]?.toLowerCase() ?? 'this list'}. Records that already store this value keep it as text, but reports and filters won&apos;t group by it as a picklist option anymore.
          </>
        }
        confirmLabel="Delete option"
      />
    </div>
  );
}
