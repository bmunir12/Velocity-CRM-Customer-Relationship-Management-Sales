import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, forbidden } from '@/lib/api';
import { canManageRecord, hasPermission } from '@/lib/rbac';
import type { AuthContext } from '@/lib/auth';
import { parseDateParam } from '@/lib/api';

export const USER_BRIEF = { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } as const;

/** Convert empty strings to null so optional fields are stored cleanly. */
export function normalizeOptional<T extends Record<string, unknown>>(input: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    out[k] = typeof v === 'string' && v.trim() === '' ? null : typeof v === 'string' ? v.trim() : v;
  }
  return out as T;
}

/** Pick only the keys that are present (not undefined) in the input object. */
export function pickDefined<T extends Record<string, unknown>>(input: T, keys: string[]): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (input[key] !== undefined) out[key] = input[key];
  }
  return out as Partial<T>;
}

export function assertRecordAccess(ctx: AuthContext, module: string, ownerId: string | null | undefined): void {
  if (!canManageRecord(ctx.permissions, module, ownerId, ctx.user.id)) {
    throw forbidden('You can only modify records that you own or that are unassigned.');
  }
}

/** Validate that a user id belongs to an active member of the organization. */
export async function assertMember(organizationId: string, userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const member = await prisma.organizationMember.findFirst({ where: { organizationId, userId, status: 'ACTIVE' }, select: { id: true } });
  if (!member) throw new ApiError(422, 'The selected user is not an active member of this organization.', { ownerId: 'Select an active organization member.' });
  return userId;
}

export interface DateRange {
  from: Date | null;
  to: Date | null;
}

/** Parse `from`/`to` query params; `to` is inclusive of the whole day when a date-only string is given. */
export function parseDateRange(url: URL): DateRange {
  const fromRaw = url.searchParams.get('from');
  const toRaw = url.searchParams.get('to');
  const from = parseDateParam(fromRaw);
  let to = parseDateParam(toRaw);
  if (to && toRaw && /^\d{4}-\d{2}-\d{2}$/.test(toRaw)) {
    to = new Date(to.getTime() + 24 * 60 * 60 * 1000 - 1);
  }
  return { from, to };
}

export function dateWhere(range: DateRange): { gte?: Date; lte?: Date } | undefined {
  if (!range.from && !range.to) return undefined;
  return { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lte: range.to } : {}) };
}

export function buildPaginationMeta(total: number, page: number, pageSize: number): Record<string, number> {
  return { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Resolve status options for a module from LookupOption (falling back to defaults). */
export async function lookupNames(organizationId: string, type: string, defaults: string[]): Promise<string[]> {
  const rows = await prisma.lookupOption.findMany({ where: { organizationId, type }, orderBy: { position: 'asc' }, select: { name: true } });
  return rows.length > 0 ? rows.map((r) => r.name) : defaults;
}

export function hasPerm(ctx: AuthContext, permission: string): boolean {
  return hasPermission(ctx.permissions, permission);
}

export function sortOrder(sortDir: 'asc' | 'desc'): Prisma.SortOrder {
  return sortDir === 'asc' ? 'asc' : 'desc';
}

export function tagRecordIds(organizationId: string, tagName: string, recordType: string): Promise<Array<{ recordId: string }>> {
  return prisma.recordTag.findMany({ where: { recordType, tag: { organizationId, name: { equals: tagName, mode: 'insensitive' } } }, select: { recordId: true } });
}
