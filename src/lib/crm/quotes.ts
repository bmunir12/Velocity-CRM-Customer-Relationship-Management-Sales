import 'server-only';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, notFound, parseListParams } from '@/lib/api';
import type { AuthContext } from '@/lib/auth';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { nextNumber } from '@/lib/numbering';
import { calculateQuoteTotals } from '@/lib/quotes';
import { generateQuotePdf } from '@/lib/pdf';
import { round2 } from '@/lib/utils';
import { QUOTE_STATUSES } from '@/lib/constants';
import type { quoteSchema } from '@/lib/validation';
import { USER_BRIEF, normalizeOptional, buildPaginationMeta, sortOrder, parseDateRange, dateWhere } from './common';

type QuoteInput = z.infer<typeof quoteSchema>;
type QuoteUpdateInput = Partial<QuoteInput>;

const LIST_INCLUDE = {
  owner: { select: USER_BRIEF },
  company: { select: { id: true, name: true } },
  contact: { select: { id: true, firstName: true, lastName: true, email: true } },
  deal: { select: { id: true, name: true } },
  _count: { select: { items: true } },
} satisfies Prisma.QuoteInclude;

const DETAIL_INCLUDE = {
  owner: { select: USER_BRIEF },
  company: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, state: true, country: true } },
  contact: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, address: true, city: true, state: true, country: true } },
  deal: { select: { id: true, name: true, value: true } },
  items: { orderBy: { position: 'asc' } },
} satisfies Prisma.QuoteInclude;

export async function listQuotes(ctx: AuthContext, url: URL) {
  const list = parseListParams(url, { defaultPageSize: 20 });
  const base: Prisma.QuoteWhereInput = { organizationId: ctx.organizationId };
  const deleted = url.searchParams.get('deleted');
  if (deleted === 'only') base.deletedAt = { not: null };
  else if (deleted !== 'true') base.deletedAt = null;
  const and: Prisma.QuoteWhereInput[] = [];
  if (list.search) {
    and.push({
      OR: [
        { title: { contains: list.search, mode: 'insensitive' } },
        { quoteNumber: { contains: list.search, mode: 'insensitive' } },
        { company: { name: { contains: list.search, mode: 'insensitive' } } },
        { contact: { firstName: { contains: list.search, mode: 'insensitive' } } },
        { contact: { lastName: { contains: list.search, mode: 'insensitive' } } },
      ],
    });
  }
  const status = url.searchParams.get('status');
  if (status) and.push({ status: { in: status.split(',').filter(Boolean) } });
  const ownerId = url.searchParams.get('ownerId');
  if (ownerId === 'me') and.push({ ownerId: ctx.user.id });
  else if (ownerId) and.push({ ownerId });
  for (const key of ['dealId', 'contactId', 'companyId'] as const) {
    const v = url.searchParams.get(key);
    if (v) and.push({ [key]: v });
  }
  const created = dateWhere(parseDateRange(url));
  if (created) and.push({ issueDate: created });
  const where: Prisma.QuoteWhereInput = and.length ? { AND: [base, ...and] } : base;
  const sortField = list.sortBy && ['createdAt', 'grandTotal', 'validUntil', 'issueDate', 'status', 'title', 'quoteNumber'].includes(list.sortBy) ? list.sortBy : 'createdAt';

  const [total, rows, groups] = await Promise.all([
    prisma.quote.count({ where }),
    prisma.quote.findMany({ where, include: LIST_INCLUDE, orderBy: [{ [sortField]: sortOrder(list.sortDir) }, { createdAt: 'desc' }], skip: list.skip, take: list.pageSize }),
    prisma.quote.groupBy({ by: ['status'], where: base, _count: { _all: true }, _sum: { grandTotal: true } }),
  ]);
  const statusCounts: Record<string, number> = {};
  const statusValues: Record<string, number> = {};
  for (const g of groups) {
    statusCounts[g.status] = g._count._all;
    statusValues[g.status] = round2(g._sum.grandTotal ?? 0);
  }
  return { data: rows, meta: { ...buildPaginationMeta(total, list.page, list.pageSize), statusCounts, statusValues } };
}

export async function getQuote(ctx: AuthContext, id: string) {
  const quote = await prisma.quote.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null }, include: DETAIL_INCLUDE });
  if (!quote) throw notFound('Quote not found.');
  return quote;
}

async function validateQuoteRefs(ctx: AuthContext, input: Partial<QuoteInput>) {
  const out: Record<string, string | null> = {};
  if (input.dealId !== undefined) {
    if (input.dealId) {
      const d = await prisma.deal.findFirst({ where: { id: input.dealId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!d) throw new ApiError(422, 'The selected deal was not found.', { dealId: 'Select an existing deal.' });
    }
    out.dealId = input.dealId ?? null;
  }
  if (input.contactId !== undefined) {
    if (input.contactId) {
      const c = await prisma.contact.findFirst({ where: { id: input.contactId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!c) throw new ApiError(422, 'The selected contact was not found.', { contactId: 'Select an existing contact.' });
    }
    out.contactId = input.contactId ?? null;
  }
  if (input.companyId !== undefined) {
    if (input.companyId) {
      const c = await prisma.company.findFirst({ where: { id: input.companyId, organizationId: ctx.organizationId, deletedAt: null }, select: { id: true } });
      if (!c) throw new ApiError(422, 'The selected company was not found.', { companyId: 'Select an existing company.' });
    }
    out.companyId = input.companyId ?? null;
  }
  return out;
}

async function validateItems(ctx: AuthContext, items: NonNullable<QuoteInput['items']>) {
  const productIds = items.map((i) => i.productId).filter((v): v is string => Boolean(v));
  if (productIds.length > 0) {
    const found = await prisma.product.findMany({ where: { organizationId: ctx.organizationId, id: { in: productIds }, deletedAt: null }, select: { id: true } });
    const ok = new Set(found.map((f) => f.id));
    for (const pid of productIds) {
      if (!ok.has(pid)) throw new ApiError(422, 'One or more products on the quote were not found.', { items: 'Remove products that no longer exist.' });
    }
  }
}

export async function createQuote(ctx: AuthContext, rawInput: QuoteInput) {
  const input = normalizeOptional(rawInput as Record<string, unknown>) as QuoteInput;
  input.title = rawInput.title;
  await validateItems(ctx, rawInput.items);
  const refs = await validateQuoteRefs(ctx, rawInput);
  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { currency: true } });
  const totals = calculateQuoteTotals(rawInput.items);
  const quoteNumber = await nextNumber(ctx.organizationId, 'quote', 'QT');

  const quote = await prisma.$transaction(async (tx) => {
    const created = await tx.quote.create({
      data: {
        organizationId: ctx.organizationId,
        quoteNumber,
        title: rawInput.title.trim(),
        ...refs,
        ownerId: ctx.user.id,
        status: 'DRAFT',
        currency: rawInput.currency || org?.currency || 'USD',
        issueDate: rawInput.issueDate ? new Date(rawInput.issueDate) : new Date(),
        validUntil: rawInput.validUntil ? new Date(rawInput.validUntil) : null,
        terms: rawInput.terms ?? null,
        notes: rawInput.notes ?? null,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
      },
    });
    await tx.quoteItem.createMany({
      data: rawInput.items.map((item, i) => ({
        quoteId: created.id,
        productId: item.productId ?? null,
        name: item.name.trim(),
        description: item.description ?? null,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent ?? 0,
        taxRate: item.taxRate ?? 0,
        lineTotal: totals.lines[i].lineTotal,
        position: i,
      })),
    });
    return created;
  });
  await writeAudit(actorFromCtx(ctx), { action: 'create', module: 'quotes', recordId: quote.id, recordLabel: `${quote.title} (${quoteNumber})`, after: { grandTotal: quote.grandTotal, currency: quote.currency } });
  return getQuote(ctx, quote.id);
}

export async function updateQuote(ctx: AuthContext, id: string, rawInput: QuoteUpdateInput) {
  const existing = await prisma.quote.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null }, include: { items: true } });
  if (!existing) throw notFound('Quote not found.');
  if (existing.status === 'ACCEPTED') throw new ApiError(409, 'Accepted quotes can no longer be edited. Duplicate the quote to create a revision.');
  const refs = await validateQuoteRefs(ctx, rawInput);
  if (rawInput.items !== undefined) await validateItems(ctx, rawInput.items);

  const data: Prisma.QuoteUncheckedUpdateInput = { ...refs };
  if (rawInput.title !== undefined) data.title = rawInput.title.trim();
  if (rawInput.currency !== undefined) data.currency = rawInput.currency;
  if (rawInput.issueDate !== undefined) data.issueDate = rawInput.issueDate ? new Date(rawInput.issueDate) : existing.issueDate;
  if (rawInput.validUntil !== undefined) data.validUntil = rawInput.validUntil ? new Date(rawInput.validUntil) : null;
  if (rawInput.terms !== undefined) data.terms = rawInput.terms ?? null;
  if (rawInput.notes !== undefined) data.notes = rawInput.notes ?? null;

  let totals = null as ReturnType<typeof calculateQuoteTotals> | null;
  if (rawInput.items !== undefined) {
    totals = calculateQuoteTotals(rawInput.items);
    Object.assign(data, { subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxTotal: totals.taxTotal, grandTotal: totals.grandTotal });
  }

  await prisma.$transaction(async (tx) => {
    await tx.quote.update({ where: { id }, data });
    if (rawInput.items !== undefined && totals) {
      await tx.quoteItem.deleteMany({ where: { quoteId: id } });
      await tx.quoteItem.createMany({
        data: rawInput.items.map((item, i) => ({
          quoteId: id,
          productId: item.productId ?? null,
          name: item.name.trim(),
          description: item.description ?? null,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountPercent: item.discountPercent ?? 0,
          taxRate: item.taxRate ?? 0,
          lineTotal: totals!.lines[i].lineTotal,
          position: i,
        })),
      });
    }
  });
  await writeAudit(actorFromCtx(ctx), { action: 'update', module: 'quotes', recordId: id, recordLabel: `${existing.title} (${existing.quoteNumber})`, before: { grandTotal: existing.grandTotal, status: existing.status }, after: { grandTotal: totals?.grandTotal ?? existing.grandTotal } });
  return getQuote(ctx, id);
}

export async function updateQuoteStatus(ctx: AuthContext, id: string, status: (typeof QUOTE_STATUSES)[number]) {
  const existing = await prisma.quote.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Quote not found.');
  if (existing.status === status) return getQuote(ctx, id);
  if (existing.status === 'ACCEPTED' && status !== 'ACCEPTED') throw new ApiError(409, 'An accepted quote cannot be reopened.');
  await prisma.quote.update({ where: { id }, data: { status } });
  await writeAudit(actorFromCtx(ctx), { action: 'status_change', module: 'quotes', recordId: id, recordLabel: `${existing.title} (${existing.quoteNumber})`, before: { status: existing.status }, after: { status } });
  return getQuote(ctx, id);
}

export async function deleteQuote(ctx: AuthContext, id: string) {
  const existing = await prisma.quote.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
  if (!existing) throw notFound('Quote not found.');
  await prisma.quote.update({ where: { id }, data: { deletedAt: new Date() } });
  await writeAudit(actorFromCtx(ctx), { action: 'delete', module: 'quotes', recordId: id, recordLabel: `${existing.title} (${existing.quoteNumber})` });
  return { id, deleted: true };
}

export async function restoreQuote(ctx: AuthContext, id: string) {
  const existing = await prisma.quote.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: { not: null } } });
  if (!existing) throw notFound('Deleted quote not found.');
  await prisma.quote.update({ where: { id }, data: { deletedAt: null } });
  await writeAudit(actorFromCtx(ctx), { action: 'restore', module: 'quotes', recordId: id, recordLabel: existing.title });
  return getQuote(ctx, id);
}

export async function duplicateQuote(ctx: AuthContext, id: string) {
  const source = await getQuote(ctx, id);
  const quoteNumber = await nextNumber(ctx.organizationId, 'quote', 'QT');
  const totals = calculateQuoteTotals(source.items.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice, discountPercent: i.discountPercent, taxRate: i.taxRate })));
  const copy = await prisma.$transaction(async (tx) => {
    const created = await tx.quote.create({
      data: {
        organizationId: ctx.organizationId,
        quoteNumber,
        title: `${source.title} (Copy)`,
        dealId: source.dealId,
        contactId: source.contactId,
        companyId: source.companyId,
        ownerId: ctx.user.id,
        status: 'DRAFT',
        currency: source.currency,
        issueDate: new Date(),
        validUntil: source.validUntil,
        terms: source.terms,
        notes: source.notes,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
      },
    });
    await tx.quoteItem.createMany({
      data: source.items.map((item, i) => ({
        quoteId: created.id,
        productId: item.productId,
        name: item.name,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        taxRate: item.taxRate,
        lineTotal: totals.lines[i].lineTotal,
        position: i,
      })),
    });
    return created;
  });
  await writeAudit(actorFromCtx(ctx), { action: 'duplicate', module: 'quotes', recordId: copy.id, recordLabel: `${copy.title} (${copy.quoteNumber})`, after: { sourceId: source.id } });
  return getQuote(ctx, copy.id);
}

/** Build the quotation PDF from stored records (never cached/faked). */
export async function renderQuotePdf(ctx: AuthContext, id: string): Promise<{ buffer: Buffer; fileName: string }> {
  const quote = await getQuote(ctx, id);
  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId } });
  if (!org) throw notFound('Organization not found.');
  const customerName = quote.contact ? `${quote.contact.firstName} ${quote.contact.lastName}` : quote.company?.name || 'Valued Customer';
  const buffer = await generateQuotePdf({
    quoteNumber: quote.quoteNumber,
    title: quote.title,
    status: quote.status,
    currency: quote.currency,
    issueDate: quote.issueDate,
    validUntil: quote.validUntil,
    subtotal: quote.subtotal,
    discountTotal: quote.discountTotal,
    taxTotal: quote.taxTotal,
    grandTotal: quote.grandTotal,
    terms: quote.terms,
    notes: quote.notes,
    organization: org,
    customer: {
      name: customerName,
      company: quote.company?.name || null,
      email: quote.contact?.email || quote.company?.email || null,
      phone: quote.contact?.phone || quote.company?.phone || null,
      address: quote.contact
        ? [quote.contact.address, quote.contact.city, quote.contact.state, quote.contact.country].filter(Boolean).join(', ')
        : quote.company
          ? [quote.company.address, quote.company.city, quote.company.state, quote.company.country].filter(Boolean).join(', ')
          : null,
    },
    items: quote.items.map((i) => ({ name: i.name, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, discountPercent: i.discountPercent, taxRate: i.taxRate, lineTotal: i.lineTotal })),
  });
  return { buffer, fileName: `${quote.quoteNumber}.pdf` };
}
