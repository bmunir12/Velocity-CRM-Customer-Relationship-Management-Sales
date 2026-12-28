import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, diffFields, actorFromCtx } from '@/lib/audit';
import { nextNumber } from '@/lib/numbering';
import { attachTags, setRecordTags, attachCustomFields, saveCustomFieldValues, validateRequiredCustomFields } from '@/lib/records';
import { emitDomainEvent } from '@/lib/events';
import { fullName } from '@/lib/utils';
import type { contactSchema } from '@/lib/validation';
import {
  USER_BRIEF, normalizeOptional, pickDefined, assertRecordAccess, assertMember, parseDateRange, dateWhere,
  buildPaginationMeta, sortOrder, tagRecordIds,
} from './common';

type ContactInput = z.infer<typeof contactSchema>;
type ContactUpdateInput = Partial<ContactInput>;

const FIELDS = [
  'firstName', 'lastName', 'email', 'secondaryEmail', 'phone', 'mobile', 'jobTitle', 'department', 'companyId', 'ownerId',
  'address', 'city', 'state', 'country', 'linkedin', 'website', 'description',
];
const SORT_FIELDS: Record<string, string> = {
  createdAt: 'createdAt', updatedAt: 'updatedAt', firstName: 'firstName', lastName: 'lastName', email: 'email',
  jobTitle: 'jobTitle', company: 'companyId', contactNumber: 'contactNumber',
};

const LIST_INCLUDE = {
  owner: { select: USER_BRIEF },
  company: { select: { id: true, name: true } },
} satisfies Prisma.ContactInclude;

const DETAIL_INCLUDE = {
  owner: { select: USER_BRIEF },
  company: { select: { id: true, name: true, industry: true, website: true } },
  createdBy: { select: USER_BRIEF },
  convertedFromLead: { select: { id: true, leadNumber: true, firstName: true, lastName: true } },
  deals: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, value: true, currency: true, stage: { select: { id: true, name: true, color: true, isWon: true, isLost: true } }, pipeline: { select: { id: true, name: true } }, expectedCloseDate: true },
  },
  quotes: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, quoteNumber: true, title: true, status: true, grandTotal: true, currency: true } },
} satisfies Prisma.ContactInclude;

async function buildWhere(ctx: AuthContext, url: URL, search: string | null): Promise<Prisma.ContactWhereInput> {
  const base: Prisma.ContactWhereInput = { organizationId: ctx.organizationId };
  const deleted = url.searchParams.get('deleted');
  if (deleted === 'only') base.deletedAt = { not: null };
  else if (deleted !== 'true') base.deletedAt = null;

  const and: Prisma.ContactWhereInput[] = [];
  if (search) {
    and.push({
      OR: [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { mobile: { contains: search, mode: 'insensitive' } },
        { jobTitle: { contains: search, mode: 'insensitive' } },
        { contactNumber: { contains: search, mode: 'insensitive' } },
        { company: { name: { contains: search, mode: 'insensitive' } } },
      ],
    });
  }
  const ownerId = url.searchParams.get('ownerId');
  if (ownerId === 'unassigned') and.push({ ownerId: null });
  else if (ownerId === 'me') and.push({ ownerId: ctx.user.id });
  else if (ownerId) and.push({ ownerId });
  const companyId = url.searchParams.get('companyId');
  if (companyId) and.push({ companyId });
  const country = url.searchParams.get('country');
  if (country) and.push({ country });
  const created = dateWhere(parseDateRange(url));
  if (created) and.push({ createdAt: created });
  const tag = url.searchParams.get('tag');
  if (tag) {
    const ids = (await tagRecordIds(ctx.organizationId, tag, 'contact')).map((t) => t.recordId);
    and.push({ id: { in: ids } });
  }
  return and.length > 0 ? { AND: [base, ...and] } : base;
}

export async function listContacts(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 20 });
  const where = await buildWhere(ctx, url, list.search);
  const sortField = list.sortBy && SORT_FIELDS[list.sortBy] ? SORT_FIELDS[list.sortBy] : 'createdAt';
  const orderBy: Prisma.ContactOrderByWithRelationInput[] = [{ [sortField]: sortOrder(list.sortDir) }];
  if (sortField !== 'createdAt') orderBy.push({ createdAt: 'desc' });

  const [total, rows] = await Promise.all([
    prisma.contact.count({ where }),
    prisma.contact.findMany({ where, include: LIST_INCLUDE, orderBy, skip: list.skip, take: list.pageSize }),
  ]);
  const withTags = await attachTags(ctx.organizationId, 'contact', rows);
  const data = await attachCustomFields(ctx.organizationId, 'CONTACT', withTags);
  return { data, meta: buildPaginationMeta(total, list.page, list.pageSize) };
}

export async function getContact(ctx: AuthContext, id: string, opts: { includeDeleted?: boolean } = {}) {
  const contact = await prisma.contact.findFirst({
    where: { id, organizationId: ctx.organizationId, ...(opts.includeDeleted ? {} : { deletedAt: null }) },
    include: DETAIL_INCLUDE,
  });
  if (!contact) throw notFound('Contact not found.');
  const [withTags] = await attachTags(ctx.organizationId, 'contact', [contact]);
  const [withFields] = await attachCustomFields(ctx.organizationId, 'CONTACT', [withTags]);
  return withFields;
}

async function assertCompany(organizationId: string, companyId: string | null | undefined): Promise<string | null> {
  if (!companyId) return null;
  const company = await prisma.company.findFirst({ where: { id: companyId, organizationId, deletedAt: null }, select: { id: true } });
  if (!company) throw new ApiError(422, 'The selected company was not found.', { companyId: 'Select an existing company.' });
  return companyId;
}

export async function createContact(ctx: AuthContext, rawInput: ContactInput) {
  const input = normalizeOptional(rawInput);
  await validateRequiredCustomFields(ctx.organizationId, 'CONTACT', input.customFields);
  const companyId = await assertCompany(ctx.organizationId, input.companyId);
  let ownerId: string | null = ctx.user.id;
  if (rawInput.ownerId !== undefined) ownerId = await assertMember(ctx.organizationId, rawInput.ownerId);

  const data = pickDefined(input, FIELDS) as Prisma.ContactUncheckedCreateInput;
  const contactNumber = await nextNumber(ctx.organizationId, 'contact', 'CT');
  const contact = await prisma.contact.create({
    data: { ...data, organizationId: ctx.organizationId, contactNumber, ownerId: ownerId ?? null, companyId: companyId ?? null, createdById: ctx.user.id },
  });
  await setRecordTags(ctx.organizationId, 'contact', contact.id, input.tags);
  await saveCustomFieldValues(ctx.organizationId, 'CONTACT', contact.id, input.customFields);
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'contacts', recordId: contact.id, recordLabel: `${fullName(contact.firstName, contact.lastName)} (${contact.contactNumber})`, after: data });
  await emitDomainEvent({ organizationId: ctx.organizationId, trigger: 'contact.created', entityType: 'contact', recordId: contact.id, actorId: ctx.user.id });
  return getContact(ctx, contact.id);
}

export async function updateContact(ctx: AuthContext, id: string, rawInput: ContactUpdateInput) {
  const existing = await prisma.contact.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Contact not found.');
  assertRecordAccess(ctx, 'contacts', existing.ownerId);
  const input = normalizeOptional(rawInput as Record<string, unknown>) as ContactUpdateInput;
  const data: Record<string, unknown> = pickDefined(input, FIELDS);
  if (rawInput.companyId !== undefined) data.companyId = await assertCompany(ctx.organizationId, rawInput.companyId);
  if (rawInput.ownerId !== undefined) data.ownerId = await assertMember(ctx.organizationId, rawInput.ownerId);

  await prisma.contact.update({ where: { id }, data: data as Prisma.ContactUncheckedUpdateInput });
  if (input.tags !== undefined) await setRecordTags(ctx.organizationId, 'contact', id, input.tags);
  if (input.customFields !== undefined) await saveCustomFieldValues(ctx.organizationId, 'CONTACT', id, input.customFields);
  const diff = diffFields(existing as unknown as Record<string, unknown>, { ...existing, ...data } as Record<string, unknown>);
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'contacts', recordId: id, recordLabel: `${fullName(existing.firstName, existing.lastName)} (${existing.contactNumber})`, before: diff?.before, after: diff?.after });
  return getContact(ctx, id);
}

export async function deleteContact(ctx: AuthContext, id: string) {
  const existing = await prisma.contact.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Contact not found.');
  assertRecordAccess(ctx, 'contacts', existing.ownerId);
  await prisma.contact.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'contacts', recordId: id, recordLabel: `${fullName(existing.firstName, existing.lastName)} (${existing.contactNumber})` });
  return { id, deleted: true };
}

export async function restoreContact(ctx: AuthContext, id: string) {
  const existing = await prisma.contact.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: { not: null } } });
  if (!existing) throw notFound('Deleted contact not found.');
  await prisma.contact.update({ where: { id }, data: { deletedAt: null } });
  await writeAudit(actorFromCtx(ctx), { action: 'restore', module: 'contacts', recordId: id, recordLabel: `${fullName(existing.firstName, existing.lastName)}` });
  return getContact(ctx, id);
}

export async function bulkContacts(
  ctx: AuthContext,
  input: { ids: string[]; action: 'delete' | 'restore' | 'assign' | 'update' | 'add_tag'; ownerId?: string | null; tag?: string | null; fields?: Record<string, string | number | null> },
) {
  const contacts = await prisma.contact.findMany({
    where: { organizationId: ctx.organizationId, id: { in: input.ids }, ...(input.action === 'restore' ? { deletedAt: { not: null } } : { deletedAt: null }) },
  });
  let affected = 0;
  let skipped = input.ids.length - contacts.length;
  for (const c of contacts) {
    try {
      if (input.action !== 'restore') assertRecordAccess(ctx, 'contacts', c.ownerId);
    } catch {
      skipped += 1;
      continue;
    }
    if (input.action === 'delete') await prisma.contact.update({ where: { id: c.id }, data: { deletedAt: new Date() } });
    else if (input.action === 'restore') await prisma.contact.update({ where: { id: c.id }, data: { deletedAt: null } });
    else if (input.action === 'assign') await prisma.contact.update({ where: { id: c.id }, data: { ownerId: await assertMember(ctx.organizationId, input.ownerId ?? null) } });
    else if (input.action === 'update') {
      const allowed = ['jobTitle', 'department', 'country', 'city'];
      const data: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input.fields ?? {})) if (allowed.includes(k) && v !== null && v !== '') data[k] = v;
      if (Object.keys(data).length === 0) {
        skipped += 1;
        continue;
      }
      await prisma.contact.update({ where: { id: c.id }, data });
    } else if (input.action === 'add_tag') {
      const tag = input.tag?.trim();
      if (!tag) {
        skipped += 1;
        continue;
      }
      const tagRow = await prisma.tag.upsert({ where: { organizationId_name: { organizationId: ctx.organizationId, name: tag } }, update: {}, create: { organizationId: ctx.organizationId, name: tag, color: '#7657F6' } });
      await prisma.recordTag.upsert({ where: { tagId_recordType_recordId: { tagId: tagRow.id, recordType: 'contact', recordId: c.id } }, update: {}, create: { tagId: tagRow.id, recordType: 'contact', recordId: c.id } });
    }
    affected += 1;
  }
  await writeAudit(actorFromCtx(ctx), { action: `bulk_${input.action}`, module: 'contacts', after: { ids: input.ids, affected, skipped } });
  return { affected, skipped };
}

export async function findContactDuplicates(ctx: AuthContext, params: { email?: string | null; phone?: string | null; firstName?: string | null; lastName?: string | null; excludeId?: string | null }) {
  const or: Prisma.ContactWhereInput[] = [];
  if (params.email) or.push({ email: { equals: params.email, mode: 'insensitive' } }, { secondaryEmail: { equals: params.email, mode: 'insensitive' } });
  if (params.phone) or.push({ phone: params.phone }, { mobile: params.phone });
  if (params.firstName && params.lastName) or.push({ firstName: { equals: params.firstName, mode: 'insensitive' }, lastName: { equals: params.lastName, mode: 'insensitive' } });
  if (or.length === 0) return [];
  const rows = await prisma.contact.findMany({
    where: { organizationId: ctx.organizationId, deletedAt: null, ...(params.excludeId ? { id: { not: params.excludeId } } : {}), OR: or },
    include: LIST_INCLUDE,
    orderBy: { createdAt: 'desc' },
    take: 25,
  });
  return attachTags(ctx.organizationId, 'contact', rows);
}

export async function mergeContacts(ctx: AuthContext, primaryId: string, duplicateIds: string[]) {
  const ids = Array.from(new Set([primaryId, ...duplicateIds]));
  const contacts = await prisma.contact.findMany({ where: { organizationId: ctx.organizationId, id: { in: ids }, deletedAt: null } });
  const primary = contacts.find((c) => c.id === primaryId);
  if (!primary) throw notFound('Primary contact not found.');
  const duplicates = contacts.filter((c) => c.id !== primaryId);
  if (duplicates.length === 0) throw new ApiError(422, 'Select at least one duplicate contact to merge.');
  if (duplicates.length !== duplicateIds.length) throw new ApiError(422, 'Some of the selected contacts could not be found.');
  assertRecordAccess(ctx, 'contacts', primary.ownerId);

  const fillFields: Array<keyof typeof primary> = [
    'email', 'secondaryEmail', 'phone', 'mobile', 'jobTitle', 'department', 'companyId', 'ownerId', 'address', 'city', 'state', 'country', 'linkedin', 'website', 'description',
  ];
  const updates: Record<string, unknown> = {};
  const existingTagIds = new Set((await prisma.recordTag.findMany({ where: { recordType: 'contact', recordId: primaryId }, select: { tagId: true } })).map((t) => t.tagId));

  for (const dup of duplicates) {
    for (const field of fillFields) {
      const current = updates[field] !== undefined ? updates[field] : primary[field];
      if ((current === null || current === undefined || current === '') && dup[field] !== null && dup[field] !== undefined && dup[field] !== '') {
        updates[field] = dup[field];
      }
    }
    const dupTags = await prisma.recordTag.findMany({ where: { recordType: 'contact', recordId: dup.id }, select: { tagId: true } });
    for (const t of dupTags) {
      if (!existingTagIds.has(t.tagId)) {
        existingTagIds.add(t.tagId);
        await prisma.recordTag.create({ data: { tagId: t.tagId, recordType: 'contact', recordId: primaryId } }).catch(() => {});
      }
    }
    await prisma.$transaction([
      prisma.deal.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.quote.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.activity.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.task.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.note.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.attachment.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.email.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.calendarEvent.updateMany({ where: { organizationId: ctx.organizationId, contactId: dup.id }, data: { contactId: primaryId } }),
      prisma.lead.updateMany({ where: { organizationId: ctx.organizationId, convertedContactId: dup.id }, data: { convertedContactId: primaryId } }),
      prisma.contact.update({
        where: { id: dup.id },
        data: { deletedAt: new Date(), description: `${dup.description ? `${dup.description}\n\n` : ''}[Merged into ${primary.contactNumber} on ${new Date().toISOString().slice(0, 10)}]` },
      }),
    ]);
  }
  if (Object.keys(updates).length > 0) await prisma.contact.update({ where: { id: primaryId }, data: updates as Prisma.ContactUncheckedUpdateInput });
  await writeAudit(actorFromCtx(ctx), { action: 'merge', module: 'contacts', recordId: primaryId, recordLabel: `${fullName(primary.firstName, primary.lastName)} (${primary.contactNumber})`, after: { mergedIds: duplicateIds } });
  return getContact(ctx, primaryId);
}
