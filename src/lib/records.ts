import 'server-only';
import type { CustomField } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError } from '@/lib/api';
import { CHART_PALETTE } from '@/lib/constants';

// ---------------------------------------------------------------------------
// Tags (polymorphic via RecordTag)
// ---------------------------------------------------------------------------

export interface RecordTagDTO {
  id: string;
  name: string;
  color: string;
}

export async function attachTags<T extends { id: string }>(
  organizationId: string,
  recordType: string,
  records: T[],
): Promise<Array<T & { tags: RecordTagDTO[] }>> {
  if (records.length === 0) return [];
  const ids = records.map((r) => r.id);
  const links = await prisma.recordTag.findMany({
    where: { recordType, recordId: { in: ids }, tag: { organizationId } },
    include: { tag: true },
  });
  const map = new Map<string, RecordTagDTO[]>();
  for (const link of links) {
    const list = map.get(link.recordId) ?? [];
    list.push({ id: link.tag.id, name: link.tag.name, color: link.tag.color });
    map.set(link.recordId, list);
  }
  return records.map((r) => ({ ...r, tags: map.get(r.id) ?? [] }));
}

export async function setRecordTags(organizationId: string, recordType: string, recordId: string, tagNames: string[] | undefined): Promise<void> {
  if (tagNames === undefined) return;
  const names = Array.from(new Set(tagNames.map((t) => t.trim()).filter(Boolean))).slice(0, 30);
  const tags = [];
  for (const name of names) {
    const existing = await prisma.tag.findUnique({ where: { organizationId_name: { organizationId, name } } });
    if (existing) {
      tags.push(existing);
    } else {
      const color = CHART_PALETTE[Math.abs(hashCode(name)) % CHART_PALETTE.length];
      tags.push(await prisma.tag.upsert({ where: { organizationId_name: { organizationId, name } }, update: {}, create: { organizationId, name, color } }));
    }
  }
  await prisma.$transaction([
    prisma.recordTag.deleteMany({ where: { recordType, recordId } }),
    ...tags.map((t) => prisma.recordTag.create({ data: { tagId: t.id, recordType, recordId } })),
  ]);
}

function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h << 5) - h + s.charCodeAt(i) | 0;
  return h;
}

// ---------------------------------------------------------------------------
// Custom fields
// ---------------------------------------------------------------------------

export function parseCustomFieldDef(field: CustomField) {
  return {
    id: field.id,
    module: field.module,
    name: field.name,
    label: field.label,
    fieldType: field.fieldType,
    options: safeParseArray(field.options),
    isRequired: field.isRequired,
    defaultValue: field.defaultValue,
    position: field.position,
    isVisible: field.isVisible,
    createdAt: field.createdAt,
    updatedAt: field.updatedAt,
  };
}

function safeParseArray(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Load custom field values for records of one module, keyed by field name. */
export async function attachCustomFields<T extends { id: string }>(
  organizationId: string,
  module: string,
  records: T[],
): Promise<Array<T & { customFields: Record<string, unknown> }>> {
  if (records.length === 0) return [];
  const fields = await prisma.customField.findMany({ where: { organizationId, module }, orderBy: { position: 'asc' } });
  const byId = new Map(fields.map((f) => [f.id, f]));
  const values = await prisma.customFieldValue.findMany({
    where: { recordId: { in: records.map((r) => r.id) }, customField: { organizationId, module } },
  });
  const map = new Map<string, Record<string, unknown>>();
  for (const v of values) {
    const def = byId.get(v.customFieldId);
    if (!def) continue;
    const obj = map.get(v.recordId) ?? {};
    obj[def.name] = decodeCustomFieldValue(def.fieldType, v.value);
    map.set(v.recordId, obj);
  }
  return records.map((r) => ({ ...r, customFields: map.get(r.id) ?? {} }));
}

export function decodeCustomFieldValue(fieldType: string, raw: string): unknown {
  if (fieldType === 'CHECKBOX') return raw === 'true';
  if (fieldType === 'MULTI_SELECT') {
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }
  if (['NUMBER', 'CURRENCY', 'PERCENTAGE'].includes(fieldType)) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return raw;
}

function encodeCustomFieldValue(fieldType: string, value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (fieldType === 'CHECKBOX') return value === true || value === 'true' || value === 'on' ? 'true' : 'false';
  if (fieldType === 'MULTI_SELECT') {
    const arr = Array.isArray(value) ? value : typeof value === 'string' ? safeParseArray(value) : [];
    return arr.length ? JSON.stringify(arr.map(String)) : null;
  }
  return String(value);
}

/**
 * Validate and store custom field values for a record. `values` is keyed by
 * field name (the stable key), matching what the API returns.
 */
export async function saveCustomFieldValues(
  organizationId: string,
  module: string,
  recordId: string,
  values: Record<string, unknown> | undefined,
): Promise<void> {
  if (values === undefined) return;
  const fields = await prisma.customField.findMany({ where: { organizationId, module } });
  const errors: Record<string, string> = {};

  for (const field of fields) {
    const provided = Object.prototype.hasOwnProperty.call(values, field.name);
    const raw = provided ? values[field.name] : undefined;
    const encoded = encodeCustomFieldValue(field.fieldType, raw);
    const options = safeParseArray(field.options);

    if (encoded === null) {
      if (field.isRequired && provided) errors[`customFields.${field.name}`] = `${field.label} is required.`;
      if (provided) await prisma.customFieldValue.deleteMany({ where: { customFieldId: field.id, recordId } });
      continue;
    }

    if (['NUMBER', 'CURRENCY', 'PERCENTAGE'].includes(field.fieldType) && !Number.isFinite(Number(encoded))) {
      errors[`customFields.${field.name}`] = `${field.label} must be a number.`;
      continue;
    }
    if (field.fieldType === 'EMAIL' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(encoded)) {
      errors[`customFields.${field.name}`] = `${field.label} must be a valid email address.`;
      continue;
    }
    if (['DROPDOWN', 'RADIO'].includes(field.fieldType) && options.length > 0 && !options.includes(encoded)) {
      errors[`customFields.${field.name}`] = `${field.label} has an invalid option.`;
      continue;
    }
    if (field.fieldType === 'MULTI_SELECT' && options.length > 0) {
      const arr = safeParseArray(encoded);
      if (arr.some((v) => !options.includes(v))) {
        errors[`customFields.${field.name}`] = `${field.label} has an invalid option.`;
        continue;
      }
    }
    if (field.fieldType === 'URL' && !/^(https?:\/\/|www\.)/i.test(encoded)) {
      errors[`customFields.${field.name}`] = `${field.label} must be a valid URL.`;
      continue;
    }
    if (['DATE', 'DATETIME'].includes(field.fieldType) && Number.isNaN(new Date(encoded).getTime())) {
      errors[`customFields.${field.name}`] = `${field.label} must be a valid date.`;
      continue;
    }
    if (provided) {
      await prisma.customFieldValue.upsert({
        where: { customFieldId_recordId: { customFieldId: field.id, recordId } },
        update: { value: encoded },
        create: { customFieldId: field.id, recordId, value: encoded },
      });
    }
  }

  // Required-field check for fields that were not provided at all (on create).
  const existingCount = await prisma.customFieldValue.count({ where: { recordId } });
  if (existingCount === 0) {
    for (const field of fields) {
      if (field.isRequired && !Object.prototype.hasOwnProperty.call(values, field.name)) {
        errors[`customFields.${field.name}`] = `${field.label} is required.`;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ApiError(422, 'Please correct the highlighted custom fields.', errors);
  }
}

/** Validate required custom fields before creating a record. */
export async function validateRequiredCustomFields(organizationId: string, module: string, values: Record<string, unknown> | undefined) {
  const fields = await prisma.customField.findMany({ where: { organizationId, module, isRequired: true } });
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const v = values?.[field.name];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) {
      errors[`customFields.${field.name}`] = `${field.label} is required.`;
    }
  }
  if (Object.keys(errors).length > 0) throw new ApiError(422, 'Please correct the highlighted custom fields.', errors);
}
