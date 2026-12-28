'use client';

import * as React from 'react';
import { toast } from 'sonner';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Card, Checkbox, ConfirmDialog, DropdownMenu, Field, Input, Modal, Segmented, Select, Skeleton, Switch, Textarea } from '@/components/ui';
import { ErrorBlock } from '@/components/app/common';
import { FormError, FormGrid } from '@/components/app/form';
import { applyApiError } from '@/components/app/crm-forms';
import { useAuth } from '@/components/app/auth-provider';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { useApi } from '@/lib/client/hooks';
import { CUSTOM_FIELD_MODULE_LABELS, CUSTOM_FIELD_MODULES, CUSTOM_FIELD_TYPES, CUSTOM_FIELD_TYPE_LABELS } from '@/lib/constants';

interface CustomFieldRow {
  id: string;
  module: string;
  name: string;
  label: string;
  fieldType: string;
  options: string[];
  isRequired: boolean;
  defaultValue: string | null;
  position: number;
  isVisible: boolean;
  valueCount: number;
}

const OPTION_TYPES: string[] = ['DROPDOWN', 'MULTI_SELECT', 'RADIO'];
const FORM_ID = 'custom-field-form';

function isOptionType(t: string): boolean {
  return OPTION_TYPES.includes(t);
}

function slugKey(label: string): string {
  const s = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[0-9_]+/, '');
  return s.slice(0, 50) || 'field';
}

const TYPE_ICON_TONES: Record<string, string> = {
  TEXT: 'bg-info-soft text-info',
  LONG_TEXT: 'bg-info-soft text-info',
  NUMBER: 'bg-primary-soft text-primary',
  CURRENCY: 'bg-success-soft text-success',
  PERCENTAGE: 'bg-success-soft text-success',
  EMAIL: 'bg-accent-soft text-accent',
  PHONE: 'bg-accent-soft text-accent',
  URL: 'bg-accent-soft text-accent',
  DATE: 'bg-warning-soft text-warning',
  DATETIME: 'bg-warning-soft text-warning',
  CHECKBOX: 'bg-primary-soft text-primary',
  DROPDOWN: 'bg-primary-soft text-primary',
  MULTI_SELECT: 'bg-primary-soft text-primary',
  RADIO: 'bg-primary-soft text-primary',
  USER: 'bg-surface-3 text-fg-2',
};

export default function CustomFieldsTab() {
  const { can } = useAuth();
  const canManage = can('custom_fields.manage');
  const res = useApi<CustomFieldRow[]>('/custom-fields');
  const all = React.useMemo(() => res.data ?? [], [res.data]);

  const [activeModule, setActiveModule] = React.useState<string>('LEAD');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CustomFieldRow | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<CustomFieldRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [reordering, setReordering] = React.useState(false);

  // Form state
  const [label, setLabel] = React.useState('');
  const [name, setName] = React.useState('');
  const [nameTouched, setNameTouched] = React.useState(false);
  const [fieldType, setFieldType] = React.useState<string>('TEXT');
  const [optionsText, setOptionsText] = React.useState('');
  const [isRequired, setIsRequired] = React.useState(false);
  const [isVisible, setIsVisible] = React.useState(true);
  const [defaultValue, setDefaultValue] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const counts = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of CUSTOM_FIELD_MODULES) map[m] = 0;
    for (const f of all) map[f.module] = (map[f.module] ?? 0) + 1;
    return map;
  }, [all]);

  const fields = React.useMemo(
    () =>
      all
        .filter((f) => f.module === activeModule)
        .slice()
        .sort((a, b) => a.position - b.position || a.label.localeCompare(b.label)),
    [all, activeModule],
  );

  const openCreate = () => {
    setEditing(null);
    setLabel('');
    setName('');
    setNameTouched(false);
    setFieldType('TEXT');
    setOptionsText('');
    setIsRequired(false);
    setIsVisible(true);
    setDefaultValue('');
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (f: CustomFieldRow) => {
    setEditing(f);
    setLabel(f.label);
    setName(f.name);
    setNameTouched(true);
    setFieldType(f.fieldType);
    setOptionsText((f.options ?? []).join('\n'));
    setIsRequired(f.isRequired);
    setIsVisible(f.isVisible);
    setDefaultValue(f.defaultValue ?? '');
    setErrors({});
    setFormError(null);
    setFormOpen(true);
  };

  const onLabelChange = (v: string) => {
    setLabel(v);
    if (!nameTouched && !editing) setName(slugKey(v));
    setErrors((e) => (e.label ? { ...e, label: '' } : e));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const nextErrors: Record<string, string> = {};
    if (!label.trim()) nextErrors.label = 'Label is required.';
    if (!name.trim()) nextErrors.name = 'Field key is required.';
    else if (!/^[a-z][a-z0-9_]*$/.test(name.trim())) nextErrors.name = 'Use lowercase letters, numbers and underscores, starting with a letter.';
    const options = optionsText
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean);
    if (isOptionType(fieldType) && options.length === 0) nextErrors.options = 'Add at least one option — one per line.';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...(editing ? {} : { module: activeModule }),
        name: name.trim(),
        label: label.trim(),
        fieldType,
        options: isOptionType(fieldType) ? options : [],
        isRequired,
        defaultValue: defaultValue.trim() || null,
        isVisible,
      };
      if (editing) await api(`/custom-fields/${editing.id}`, { method: 'PATCH', body: payload });
      else await api('/custom-fields', { method: 'POST', body: payload });
      toast.success(editing ? 'Custom field updated.' : `Custom field "${label.trim()}" added to ${CUSTOM_FIELD_MODULE_LABELS[activeModule] ?? activeModule}.`);
      setFormOpen(false);
      res.refresh();
    } catch (err) {
      applyApiError(err, setErrors, setFormError, 'Unable to save the custom field.');
    } finally {
      setSaving(false);
    }
  };

  const removeField = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const out = await api<{ valuesDeleted?: number }>(`/custom-fields/${confirmDelete.id}`, { method: 'DELETE' });
      toast.success(
        out.valuesDeleted
          ? `Field deleted along with ${out.valuesDeleted} stored value${out.valuesDeleted === 1 ? '' : 's'}.`
          : 'Custom field deleted.',
      );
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
    if (target < 0 || target >= fields.length) return;
    const ids = fields.map((f) => f.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setReordering(true);
    try {
      await api('/custom-fields/reorder', { method: 'POST', body: { module: activeModule, ids } });
      res.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setReordering(false);
    }
  };

  const moduleLabel = CUSTOM_FIELD_MODULE_LABELS[activeModule] ?? activeModule;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Segmented
          ariaLabel="Choose a record module"
          value={activeModule}
          onChange={setActiveModule}
          options={CUSTOM_FIELD_MODULES.map((m) => ({
            value: m as string,
            label: (
              <span className="inline-flex items-center gap-1.5">
                {CUSTOM_FIELD_MODULE_LABELS[m] ?? m}
                <span className="rounded-full bg-surface-3 px-1.5 text-[12px] font-bold tabular-nums text-muted">{counts[m] ?? 0}</span>
              </span>
            ),
          }))}
        />
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon-sm" aria-label="Refresh custom fields" title="Refresh" onClick={res.refresh} disabled={res.loading}>
            <RefreshCw className={cn('h-4 w-4', res.loading && 'animate-spin')} />
          </Button>
          {canManage ? (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Add {moduleLabel.toLowerCase()} field
            </Button>
          ) : null}
        </div>
      </div>

      <Card className="flex flex-wrap items-start gap-2.5 p-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
          <SlidersHorizontal className="h-4 w-4" />
        </span>
        <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-muted">
          Custom fields appear on every <span className="font-semibold text-fg-2">{moduleLabel.toLowerCase().replace(/s$/, '')}</span> form, detail page and import template for this workspace. Each field has a stable key (used by imports, exports and the API) and a label shown to users. Changes apply immediately.
        </p>
      </Card>

      {res.loading && !res.data ? (
        <div className="space-y-2">
          <Skeleton className="h-[84px] w-full rounded-[14px]" />
          <Skeleton className="h-[84px] w-full rounded-[14px]" />
          <Skeleton className="h-[84px] w-full rounded-[14px]" />
        </div>
      ) : res.error && !res.data ? (
        <Card>
          <ErrorBlock message={res.error} onRetry={res.refresh} />
        </Card>
      ) : fields.length === 0 ? (
        <Card className="px-4 py-10 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-primary-soft text-primary">
            <SlidersHorizontal className="h-6 w-6" />
          </span>
          <h3 className="mt-3 text-[15px] font-bold text-fg">No custom fields for {moduleLabel.toLowerCase()} yet</h3>
          <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted">
            Capture information that matters to your sales process — such as budget authority, renewal dates, account tier or preferred contact method — without changing any code.
          </p>
          {canManage ? (
            <Button className="mt-4" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Add your first field
            </Button>
          ) : (
            <p className="mt-3 text-[12px] text-muted">Ask a workspace administrator with the custom_fields.manage permission to add fields.</p>
          )}
        </Card>
      ) : (
        <ul className="space-y-2">
          {fields.map((f, idx) => (
            <li
              key={f.id}
              className={cn(
                'flex flex-wrap items-start gap-3 rounded-[14px] border border-border bg-surface px-3.5 py-3',
                !f.isVisible && 'bg-surface-2/40',
              )}
            >
              {/* Order controls */}
              {canManage ? (
                <div className="flex shrink-0 flex-col gap-1 pt-0.5">
                  <button
                    type="button"
                    aria-label={`Move ${f.label} up`}
                    title="Move up"
                    disabled={idx === 0 || reordering}
                    onClick={() => void move(idx, -1)}
                    className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-border text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${f.label} down`}
                    title="Move down"
                    disabled={idx === fields.length - 1 || reordering}
                    onClick={() => void move(idx, 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-border text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}

              <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] text-[12px] font-extrabold', TYPE_ICON_TONES[f.fieldType] ?? 'bg-surface-3 text-fg-2')}>
                {f.fieldType === 'LONG_TEXT' ? 'TXT' : f.fieldType.slice(0, 3)}
              </span>

              <div className="min-w-0 flex-1 basis-[220px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[13.5px] font-bold text-fg">{f.label}</p>
                  <Badge tone="outline">{CUSTOM_FIELD_TYPE_LABELS[f.fieldType] ?? f.fieldType}</Badge>
                  {f.isRequired ? (
                    <Badge tone="warning">
                      <Lock className="mr-1 h-3 w-3" /> Required
                    </Badge>
                  ) : null}
                  {!f.isVisible ? (
                    <Badge tone="muted">
                      <EyeOff className="mr-1 h-3 w-3" /> Hidden
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[12px] text-muted">
                  Key <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[12px] text-fg-2">{f.name}</code>
                  <span className="mx-1.5">·</span>
                  {f.valueCount > 0 ? `Used on ${f.valueCount} record${f.valueCount === 1 ? '' : 's'}` : 'Not used on any record yet'}
                </p>
                {isOptionType(f.fieldType) && f.options.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {f.options.slice(0, 8).map((o) => (
                      <span key={o} className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-fg-2">
                        {o}
                      </span>
                    ))}
                    {f.options.length > 8 ? <span className="self-center text-[12px] text-muted">+{f.options.length - 8} more</span> : null}
                  </div>
                ) : null}
                {f.defaultValue ? (
                  <p className="mt-1 text-[12px] text-muted">
                    Default: <span className="font-medium text-fg-2">{f.defaultValue}</span>
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                {f.isVisible ? <Eye className="h-3.5 w-3.5 text-muted" aria-label="Visible on forms" /> : <EyeOff className="h-3.5 w-3.5 text-muted" aria-label="Hidden from forms" />}
                {canManage ? (
                  <>
                    <Button variant="secondary" size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEdit(f)}>
                      Edit
                    </Button>
                    <DropdownMenu
                      align="right"
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${f.label}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      }
                      items={[
                        {
                          label: 'Delete field',
                          icon: <Trash2 className="h-4 w-4" />,
                          danger: true,
                          onClick: () => setConfirmDelete(f),
                        },
                      ]}
                    />
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {!canManage ? (
        <p className="px-1 text-[12px] text-muted">
          You have read-only access to custom fields. The <span className="font-semibold text-fg-2">custom_fields.manage</span> permission is required to add, edit, reorder or delete fields.
        </p>
      ) : null}

      {/* Create / edit modal */}
      <Modal
        open={formOpen}
        onClose={() => {
          if (!saving) setFormOpen(false);
        }}
        size="lg"
        title={editing ? `Edit “${editing.label}”` : `Add custom field to ${moduleLabel}`}
        description={
          editing
            ? 'Changes apply immediately to every form, detail page and export that shows this field.'
            : 'Fields are specific to one module. You can change the label, options and visibility at any time.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form={FORM_ID} loading={saving}>
              {editing ? 'Save changes' : 'Create field'}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="space-y-4">
          <FormError message={formError} />
          <FormGrid>
            <Field label="Label" htmlFor="cf-label" required error={errors.label} hint="Shown to users on forms, detail pages and exports.">
              <Input
                id="cf-label"
                value={label}
                onChange={(e) => onLabelChange(e.target.value)}
                maxLength={80}
                placeholder="e.g. Budget authority"
                autoFocus
              />
            </Field>
            <Field label="Field key" htmlFor="cf-name" required error={errors.name} hint="Stable identifier used in the API, imports and exports.">
              <Input
                id="cf-name"
                value={name}
                onChange={(e) => {
                  setNameTouched(true);
                  setName(e.target.value.toLowerCase().replace(/\s+/g, '_'));
                  setErrors((x) => (x.name ? { ...x, name: '' } : x));
                }}
                maxLength={50}
                placeholder="budget_authority"
                className="font-mono"
              />
            </Field>
            <Field label="Field type" htmlFor="cf-type" required error={errors.fieldType} hint="Changing the type keeps existing values as text.">
              <Select
                id="cf-type"
                value={fieldType}
                onChange={(e) => {
                  setFieldType(e.target.value);
                  setErrors((x) => (x.options ? { ...x, options: '' } : x));
                }}
              >
                {CUSTOM_FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CUSTOM_FIELD_TYPE_LABELS[t] ?? t}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Default value"
              htmlFor="cf-default"
              error={errors.defaultValue}
              hint="Optional — pre-filled when creating a new record. For checkboxes use true or false."
            >
              <Input id="cf-default" value={defaultValue} onChange={(e) => setDefaultValue(e.target.value)} maxLength={500} placeholder="Leave empty for none" />
            </Field>
          </FormGrid>

          {isOptionType(fieldType) ? (
            <Field
              label="Options"
              htmlFor="cf-options"
              required
              error={errors.options}
              hint="Enter one option per line. Users pick from these values on the record form."
            >
              <Textarea
                id="cf-options"
                value={optionsText}
                onChange={(e) => {
                  setOptionsText(e.target.value);
                  setErrors((x) => (x.options ? { ...x, options: '' } : x));
                }}
                rows={5}
                placeholder={'Decision maker\nInfluencer\nChampion\nBlocker'}
              />
            </Field>
          ) : (
            <p className="rounded-[10px] border border-border bg-surface-2/50 px-3 py-2 text-[12px] leading-relaxed text-muted">
              {fieldType === 'CHECKBOX'
                ? 'Checkbox fields store true or false.'
                : fieldType === 'USER'
                  ? 'User fields let you pick a workspace member from a searchable list.'
                  : fieldType === 'DATE' || fieldType === 'DATETIME'
                    ? 'Date fields use a date picker and are stored in the workspace timezone.'
                    : 'Values are validated against the selected type when a record is saved.'}
            </p>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5">
              <Checkbox checked={isRequired} onChange={setIsRequired} ariaLabel="Make this field required" />
              <span>
                <span className="block text-[13px] font-semibold text-fg">Required field</span>
                <span className="block text-[12px] leading-snug text-muted">Records cannot be saved without a value.</span>
              </span>
            </label>
            <div className="flex items-center justify-between gap-2.5 rounded-[10px] border border-border bg-surface-2/50 px-3 py-2.5">
              <span>
                <span className="block text-[13px] font-semibold text-fg">Visible on forms</span>
                <span className="block text-[12px] leading-snug text-muted">Turn off to hide without deleting stored data.</span>
              </span>
              <Switch checked={isVisible} onChange={setIsVisible} ariaLabel="Visible on forms" />
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeField}
        loading={deleting}
        title={`Delete “${confirmDelete?.label ?? 'custom field'}”?`}
        message={
          <>
            The field will be removed from every {moduleLabel.toLowerCase().replace(/s$/, '')} form and export. This cannot be undone.
            {confirmDelete && confirmDelete.valueCount > 0 ? (
              <>
                {' '}
                <span className="font-semibold text-danger">
                  {confirmDelete.valueCount} stored value{confirmDelete.valueCount === 1 ? '' : 's'} will be permanently deleted as well.
                </span>
              </>
            ) : null}
          </>
        }
        confirmLabel="Delete field"
      />
    </div>
  );
}
