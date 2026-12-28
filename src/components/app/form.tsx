'use client';

import * as React from 'react';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui';
import { useApi } from '@/lib/client/hooks';
import { useAuth } from '@/components/app/auth-provider';
import type { CustomFieldModule } from '@/components/app/record-detail';
import { cn } from '@/lib/client/format';

// ---------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------

export function FormGrid({ children, cols = 2, className }: { children: React.ReactNode; cols?: 1 | 2 | 3; className?: string }) {
  return (
    <div className={cn('grid gap-x-4 gap-y-3.5', cols === 1 ? 'grid-cols-1' : cols === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3', className)}>
      {children}
    </div>
  );
}

export function FormSection({ title, description, children, className }: { title?: string; description?: string; children: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn('min-w-0', className)}>
      {title ? (
        <legend className="mb-2.5 w-full border-b border-border pb-2 text-[12px] font-bold uppercase tracking-wide text-muted">{title}</legend>
      ) : null}
      {description ? <p className="mb-3 text-[12.5px] text-muted">{description}</p> : null}
      <div className="space-y-3.5">{children}</div>
    </fieldset>
  );
}

export function FormSpan({ children, full }: { children: React.ReactNode; full?: boolean }) {
  return <div className={cn(full && 'sm:col-span-2')}>{children}</div>;
}

/** Top-of-form alert used when the API rejects a submission. */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="mb-3 rounded-[10px] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger">
      {message}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Option helpers
// ---------------------------------------------------------------------------

export interface Option {
  value: string;
  label: string;
}

export function toOptions(values: readonly string[], labels?: Record<string, string>): Option[] {
  return values.map((v) => ({ value: v, label: labels?.[v] ?? v }));
}

export function useDirectoryOptions() {
  const { data } = useApi<Array<{ id: string; name: string }>>('/teams');
  const teams = (data ?? []).map((t) => ({ value: t.id, label: t.name }));
  return { teams };
}

export interface LookupGroups {
  LEAD_STATUS: Array<{ id: string; name: string; color: string | null }>;
  LEAD_SOURCE: Array<{ id: string; name: string; color: string | null }>;
  DEAL_TYPE: Array<{ id: string; name: string; color: string | null }>;
  INDUSTRY: Array<{ id: string; name: string; color: string | null }>;
  LOST_REASON: Array<{ id: string; name: string; color: string | null }>;
}

/** Agent-provided lookup options (custom lead statuses, sources, industries...). */
export function useLookups() {
  const { data } = useApi<LookupGroups>('/lookups');
  return data;
}

export function withFallback(options: Option[], fallback: readonly string[] | string[]): Option[] {
  if (options.length > 0) return options;
  return fallback.map((v) => ({ value: v, label: v }));
}

// ---------------------------------------------------------------------------
// Custom fields
// ---------------------------------------------------------------------------

export interface CustomFieldDef {
  id: string;
  module: string;
  name: string;
  label: string;
  fieldType: string;
  options: string[];
  isRequired: boolean;
  defaultValue: string | null;
  isVisible: boolean;
  position: number;
}

export function useCustomFields(module: CustomFieldModule) {
  const { canAny } = useAuth();
  const enabled = canAny(['custom_fields.view', 'custom_fields.manage']);
  const { data } = useApi<CustomFieldDef[]>('/custom-fields', { module }, { enabled });
  return React.useMemo(() => (data ?? []).filter((f) => f.isVisible), [data]);
}

export type CustomFieldValue = string | number | boolean | string[] | null;
export type CustomFieldValues = Record<string, CustomFieldValue>;

export function CustomFieldInputs({
  module,
  values,
  onChange,
}: {
  module: CustomFieldModule;
  values: CustomFieldValues;
  onChange: (next: CustomFieldValues) => void;
}) {
  const fields = useCustomFields(module);
  if (fields.length === 0) return null;
  const set = (name: string, value: CustomFieldValue) => onChange({ ...values, [name]: value });

  return (
    <FormSection title="Additional information">
      <FormGrid>
        {fields.map((f) => {
          const id = `cf-${module.toLowerCase()}-${f.name}`;
          const val = values[f.name];
          if (f.fieldType === 'CHECKBOX') {
            return (
              <div key={f.id} className="flex items-center pt-5">
                <Checkbox checked={Boolean(val)} onChange={(c) => set(f.name, c)} label={f.label} />
              </div>
            );
          }
          if (f.fieldType === 'LONG_TEXT') {
            return (
              <Field key={f.id} label={f.label} htmlFor={id} required={f.isRequired} className="sm:col-span-2">
                <Textarea id={id} rows={2} value={String(val ?? '')} onChange={(e) => set(f.name, e.target.value)} required={f.isRequired} />
              </Field>
            );
          }
          if (f.fieldType === 'DROPDOWN' || f.fieldType === 'RADIO') {
            return (
              <Field key={f.id} label={f.label} htmlFor={id} required={f.isRequired}>
                <Select id={id} value={String(val ?? '')} onChange={(e) => set(f.name, e.target.value)} placeholder="Select…" required={f.isRequired}>
                  {f.options.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </Select>
              </Field>
            );
          }
          if (f.fieldType === 'MULTI_SELECT') {
            const selected: string[] = Array.isArray(val) ? (val as string[]) : typeof val === 'string' && val ? val.split(',').map((s) => s.trim()).filter(Boolean) : [];
            return (
              <Field key={f.id} label={f.label} htmlFor={id} required={f.isRequired} hint="Select all that apply">
                <div id={id} className="flex flex-wrap gap-x-4 gap-y-2 rounded-[10px] border border-border bg-surface px-3 py-2.5">
                  {f.options.map((o) => (
                    <Checkbox
                      key={o}
                      checked={selected.includes(o)}
                      onChange={(c) => set(f.name, c ? [...selected, o] : selected.filter((s) => s !== o))}
                      label={o}
                    />
                  ))}
                </div>
              </Field>
            );
          }
          const type =
            f.fieldType === 'NUMBER' || f.fieldType === 'CURRENCY' || f.fieldType === 'PERCENTAGE'
              ? 'number'
              : f.fieldType === 'DATE'
                ? 'date'
                : f.fieldType === 'DATETIME'
                  ? 'datetime-local'
                  : f.fieldType === 'EMAIL'
                    ? 'email'
                    : f.fieldType === 'URL'
                      ? 'url'
                      : 'text';
          return (
            <Field key={f.id} label={f.label} htmlFor={id} required={f.isRequired}>
              <Input
                id={id}
                type={type}
                step={f.fieldType === 'NUMBER' || f.fieldType === 'CURRENCY' || f.fieldType === 'PERCENTAGE' ? 'any' : undefined}
                value={val === null || val === undefined ? '' : String(val)}
                onChange={(e) => set(f.name, f.fieldType === 'NUMBER' || f.fieldType === 'CURRENCY' || f.fieldType === 'PERCENTAGE' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
                required={f.isRequired}
              />
            </Field>
          );
        })}
      </FormGrid>
    </FormSection>
  );
}

/** Build the customFields payload: blank strings are dropped so optional fields stay empty. */
export function cleanCustomFields(values: CustomFieldValues): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === '' || v === undefined) continue;
    if (Array.isArray(v)) {
      if (v.length > 0) out[k] = v.join(', ');
      continue;
    }
    out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Record pickers (async search over a module list endpoint)
// ---------------------------------------------------------------------------

export interface PickerOption {
  value: string;
  label: string;
  hint?: string;
}

/**
 * Loads the first N records of a module list for relation dropdowns.
 * List endpoints cap pageSize at 100, which is plenty for relational pickers in a picker-first UX.
 */
export function useRecordOptions(
  endpoint: string,
  map: (row: any) => PickerOption,
  enabled = true,
  query?: Record<string, string | number | boolean | undefined>,
): PickerOption[] {
  const { data } = useApi<{ data?: any[] } | any[]>(endpoint, { pageSize: 100, ...query }, { enabled });
  return React.useMemo(() => {
    const rows = Array.isArray(data) ? data : data?.data ?? [];
    return rows.map(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
}

export function OwnerSelect({
  id,
  value,
  onChange,
  members,
  placeholder = 'Unassigned',
  allowUnassigned = true,
}: {
  id?: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  members: Array<{ id: string; firstName: string; lastName: string; email: string }>;
  placeholder?: string;
  allowUnassigned?: boolean;
}) {
  return (
    <Select
      id={id}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      placeholder={allowUnassigned ? placeholder : undefined}
    >
      {allowUnassigned ? <option value="">{placeholder}</option> : null}
      {members.map((m) => (
        <option key={m.id} value={m.id}>
          {`${m.firstName} ${m.lastName}`.trim() || m.email}
        </option>
      ))}
    </Select>
  );
}
