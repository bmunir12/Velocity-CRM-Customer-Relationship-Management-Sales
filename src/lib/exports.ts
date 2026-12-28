import 'server-only';
import { prisma } from '@/lib/prisma';
import type { AuthContext } from '@/lib/auth';
import { toCsv } from '@/lib/tabular';
import { buildWorkbook } from '@/lib/excel';
import { format } from 'date-fns';
import { writeAudit, actorFromCtx } from '@/lib/audit';
import { REPORT_TYPES } from '@/lib/constants';
import { buildReport, resolveReportFilters, type BuiltReport, type ReportColumn } from '@/lib/reports';
import { generateReportPdf } from '@/lib/pdf';

export type ExportModule = 'leads' | 'contacts' | 'companies' | 'deals' | 'products' | 'activities' | 'tasks' | 'quotes';

export interface ExportColumn {
  key: string;
  label: string;
  width?: number;
}

export interface ExportResult {
  buffer: Buffer;
  fileName: string;
  contentType: string;
  rowCount: number;
}

const MAX_EXPORT_ROWS = 10000;

function nameOf(u: { firstName: string; lastName: string } | null | undefined): string {
  return u ? `${u.firstName} ${u.lastName}`.trim() : '';
}

function dateStr(d: Date | null | undefined): string {
  return d ? format(d, 'yyyy-MM-dd HH:mm') : '';
}

async function buildModuleTable(ctx: AuthContext, module: ExportModule, url: URL): Promise<{ columns: ExportColumn[]; rows: Array<Record<string, unknown>> }> {
  const orgId = ctx.organizationId;
  const q = (url.searchParams.get('q') || '').trim();
  const status = url.searchParams.get('status');
  const ownerId = url.searchParams.get('ownerId');
  const ci = { contains: q, mode: 'insensitive' as const };
  const ownerWhere = (ownerId === 'me' ? ctx.user.id : ownerId && ownerId !== 'all' && ownerId !== 'unassigned' ? ownerId : ownerId === 'unassigned' ? null : undefined);

  if (module === 'leads') {
    const rows = await prisma.lead.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        ...(q ? { OR: [{ firstName: ci }, { lastName: ci }, { email: ci }, { companyName: ci }, { phone: ci }, { leadNumber: ci }] } : {}),
        ...(status ? { status: { in: status.split(',') } } : {}),
        ...(ownerWhere !== undefined ? { ownerId: ownerWhere } : {}),
      },
      include: { owner: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS,
    });
    return {
      columns: [
        { key: 'leadNumber', label: 'Lead Number' }, { key: 'firstName', label: 'First Name' }, { key: 'lastName', label: 'Last Name' },
        { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'mobile', label: 'Mobile' }, { key: 'companyName', label: 'Company' },
        { key: 'jobTitle', label: 'Job Title' }, { key: 'industry', label: 'Industry' }, { key: 'source', label: 'Source' }, { key: 'status', label: 'Status' },
        { key: 'rating', label: 'Rating' }, { key: 'score', label: 'Score' }, { key: 'estimatedBudget', label: 'Estimated Budget' },
        { key: 'expectedPurchaseDate', label: 'Expected Purchase Date' }, { key: 'owner', label: 'Owner' }, { key: 'city', label: 'City' },
        { key: 'state', label: 'State' }, { key: 'country', label: 'Country' }, { key: 'description', label: 'Description' }, { key: 'createdAt', label: 'Created At' },
      ],
      rows: rows.map((r) => ({ ...r, expectedPurchaseDate: r.expectedPurchaseDate ? format(r.expectedPurchaseDate, 'yyyy-MM-dd') : '', owner: nameOf(r.owner), createdAt: dateStr(r.createdAt) })),
    };
  }
  if (module === 'contacts') {
    const rows = await prisma.contact.findMany({
      where: {
        organizationId: orgId, deletedAt: null,
        ...(q ? { OR: [{ firstName: ci }, { lastName: ci }, { email: ci }, { company: { name: ci } }] } : {}),
        ...(ownerWhere !== undefined ? { ownerId: ownerWhere } : {}),
      },
      include: { owner: true, company: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS,
    });
    return {
      columns: [
        { key: 'contactNumber', label: 'Contact Number' }, { key: 'firstName', label: 'First Name' }, { key: 'lastName', label: 'Last Name' },
        { key: 'email', label: 'Email' }, { key: 'secondaryEmail', label: 'Secondary Email' }, { key: 'phone', label: 'Phone' }, { key: 'mobile', label: 'Mobile' },
        { key: 'jobTitle', label: 'Job Title' }, { key: 'department', label: 'Department' }, { key: 'company', label: 'Company' }, { key: 'owner', label: 'Owner' },
        { key: 'address', label: 'Address' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' }, { key: 'country', label: 'Country' },
        { key: 'linkedin', label: 'LinkedIn' }, { key: 'description', label: 'Description' }, { key: 'createdAt', label: 'Created At' },
      ],
      rows: rows.map((r) => ({ ...r, company: r.company?.name || '', owner: nameOf(r.owner), createdAt: dateStr(r.createdAt) })),
    };
  }
  if (module === 'companies') {
    const rows = await prisma.company.findMany({
      where: {
        organizationId: orgId, deletedAt: null,
        ...(q ? { OR: [{ name: ci }, { website: ci }, { industry: ci }, { email: ci }] } : {}),
        ...(ownerWhere !== undefined ? { ownerId: ownerWhere } : {}),
      },
      include: { owner: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS,
    });
    return {
      columns: [
        { key: 'companyNumber', label: 'Company Number' }, { key: 'name', label: 'Company Name' }, { key: 'website', label: 'Website' }, { key: 'industry', label: 'Industry' },
        { key: 'size', label: 'Size' }, { key: 'annualRevenue', label: 'Annual Revenue' }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' },
        { key: 'address', label: 'Address' }, { key: 'city', label: 'City' }, { key: 'state', label: 'State' }, { key: 'country', label: 'Country' },
        { key: 'taxNumber', label: 'Tax Number' }, { key: 'owner', label: 'Owner' }, { key: 'description', label: 'Description' }, { key: 'createdAt', label: 'Created At' },
      ],
      rows: rows.map((r) => ({ ...r, owner: nameOf(r.owner), createdAt: dateStr(r.createdAt) })),
    };
  }
  if (module === 'deals') {
    const pipelineId = url.searchParams.get('pipelineId');
    const stageId = url.searchParams.get('stageId');
    const rows = await prisma.deal.findMany({
      where: {
        organizationId: orgId, deletedAt: null,
        ...(q ? { OR: [{ name: ci }, { company: { name: ci } }, { dealNumber: ci }] } : {}),
        ...(ownerWhere !== undefined ? { ownerId: ownerWhere } : {}),
        ...(pipelineId ? { pipelineId } : {}),
        ...(stageId ? { stageId } : {}),
      },
      include: { owner: true, company: true, contact: true, pipeline: true, stage: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS,
    });
    return {
      columns: [
        { key: 'dealNumber', label: 'Deal Number' }, { key: 'name', label: 'Deal Name' }, { key: 'company', label: 'Company' }, { key: 'contact', label: 'Contact' },
        { key: 'owner', label: 'Owner' }, { key: 'pipeline', label: 'Pipeline' }, { key: 'stage', label: 'Stage' }, { key: 'value', label: 'Value' },
        { key: 'currency', label: 'Currency' }, { key: 'probability', label: 'Probability %' }, { key: 'expectedCloseDate', label: 'Expected Close Date' },
        { key: 'source', label: 'Source' }, { key: 'type', label: 'Type' }, { key: 'priority', label: 'Priority' }, { key: 'wonAt', label: 'Won At' },
        { key: 'lostAt', label: 'Lost At' }, { key: 'lostReason', label: 'Lost Reason' }, { key: 'description', label: 'Description' }, { key: 'createdAt', label: 'Created At' },
      ],
      rows: rows.map((r) => ({
        ...r,
        company: r.company?.name || '',
        contact: r.contact ? `${r.contact.firstName} ${r.contact.lastName}` : '',
        owner: nameOf(r.owner),
        pipeline: r.pipeline.name,
        stage: r.stage.name,
        expectedCloseDate: r.expectedCloseDate ? format(r.expectedCloseDate, 'yyyy-MM-dd') : '',
        wonAt: dateStr(r.wonAt), lostAt: dateStr(r.lostAt), createdAt: dateStr(r.createdAt),
      })),
    };
  }
  if (module === 'products') {
    const rows = await prisma.product.findMany({
      where: { organizationId: orgId, deletedAt: null, ...(q ? { OR: [{ name: ci }, { sku: ci }, { category: ci }] } : {}) },
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS,
    });
    return {
      columns: [
        { key: 'sku', label: 'SKU' }, { key: 'name', label: 'Name' }, { key: 'type', label: 'Type' }, { key: 'category', label: 'Category' },
        { key: 'unitPrice', label: 'Unit Price' }, { key: 'costPrice', label: 'Cost Price' }, { key: 'taxRate', label: 'Tax Rate %' },
        { key: 'currency', label: 'Currency' }, { key: 'status', label: 'Status' }, { key: 'description', label: 'Description' }, { key: 'createdAt', label: 'Created At' },
      ],
      rows: rows.map((r) => ({ ...r, createdAt: dateStr(r.createdAt) })),
    };
  }
  if (module === 'activities') {
    const rows = await prisma.activity.findMany({
      where: { organizationId: orgId, ...(q ? { OR: [{ title: ci }, { description: ci }] } : {}), ...(status ? { status: { in: status.split(',') } } : {}) },
      include: { assignedTo: true, lead: true, contact: true, company: true, deal: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS,
    });
    return {
      columns: [
        { key: 'type', label: 'Type' }, { key: 'title', label: 'Title' }, { key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' },
        { key: 'assignedTo', label: 'Assigned To' }, { key: 'related', label: 'Related To' }, { key: 'dueAt', label: 'Due At' }, { key: 'completedAt', label: 'Completed At' },
        { key: 'outcome', label: 'Outcome' }, { key: 'durationMinutes', label: 'Duration (min)' }, { key: 'callResult', label: 'Call Result' }, { key: 'description', label: 'Description' },
      ],
      rows: rows.map((r) => ({
        ...r,
        assignedTo: nameOf(r.assignedTo),
        related: r.deal?.name || (r.lead ? `${r.lead.firstName} ${r.lead.lastName}` : r.contact ? `${r.contact.firstName} ${r.contact.lastName}` : r.company?.name || ''),
        dueAt: dateStr(r.dueAt), completedAt: dateStr(r.completedAt),
      })),
    };
  }
  if (module === 'tasks') {
    const rows = await prisma.task.findMany({
      where: {
        organizationId: orgId, deletedAt: null,
        ...(q ? { OR: [{ title: ci }, { description: ci }] } : {}),
        ...(status ? { status: { in: status.split(',') } } : {}),
        ...(ownerWhere !== undefined ? { assignedToId: ownerWhere } : {}),
      },
      include: { assignedTo: true, lead: true, contact: true, company: true, deal: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_EXPORT_ROWS,
    });
    return {
      columns: [
        { key: 'title', label: 'Title' }, { key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' }, { key: 'assignedTo', label: 'Assigned To' },
        { key: 'related', label: 'Related To' }, { key: 'dueDate', label: 'Due Date' }, { key: 'completedAt', label: 'Completed At' }, { key: 'recurrence', label: 'Recurrence' },
        { key: 'recurrenceUntil', label: 'Recurrence Until' }, { key: 'description', label: 'Description' }, { key: 'createdAt', label: 'Created At' },
      ],
      rows: rows.map((r) => ({
        ...r,
        assignedTo: nameOf(r.assignedTo),
        related: r.deal?.name || (r.lead ? `${r.lead.firstName} ${r.lead.lastName}` : r.contact ? `${r.contact.firstName} ${r.contact.lastName}` : r.company?.name || ''),
        dueDate: dateStr(r.dueDate), completedAt: dateStr(r.completedAt), recurrenceUntil: r.recurrenceUntil ? format(r.recurrenceUntil, 'yyyy-MM-dd') : '', createdAt: dateStr(r.createdAt),
      })),
    };
  }
  const rows = await prisma.quote.findMany({
    where: { organizationId: orgId, deletedAt: null, ...(q ? { OR: [{ title: ci }, { quoteNumber: ci }] } : {}), ...(status ? { status: { in: status.split(',') } } : {}) },
    include: { owner: true, company: true, contact: true },
    orderBy: { createdAt: 'desc' },
    take: MAX_EXPORT_ROWS,
  });
  return {
    columns: [
      { key: 'quoteNumber', label: 'Quote Number' }, { key: 'title', label: 'Title' }, { key: 'status', label: 'Status' }, { key: 'company', label: 'Company' },
      { key: 'contact', label: 'Contact' }, { key: 'owner', label: 'Owner' }, { key: 'currency', label: 'Currency' }, { key: 'subtotal', label: 'Subtotal' },
      { key: 'discountTotal', label: 'Discount' }, { key: 'taxTotal', label: 'Tax' }, { key: 'grandTotal', label: 'Grand Total' }, { key: 'issueDate', label: 'Issue Date' },
      { key: 'validUntil', label: 'Valid Until' }, { key: 'createdAt', label: 'Created At' },
    ],
    rows: rows.map((r) => ({
      ...r,
      company: r.company?.name || '',
      contact: r.contact ? `${r.contact.firstName} ${r.contact.lastName}` : '',
      owner: nameOf(r.owner),
      issueDate: dateStr(r.issueDate), validUntil: r.validUntil ? format(r.validUntil, 'yyyy-MM-dd') : '', createdAt: dateStr(r.createdAt),
    })),
  };
}

export async function exportModuleData(ctx: AuthContext, module: ExportModule, formatName: 'csv' | 'xlsx', url: URL): Promise<ExportResult> {
  const { columns, rows } = await buildModuleTable(ctx, module, url);
  const stamp = format(new Date(), 'yyyy-MM-dd');
  await writeAudit(actorFromCtx(ctx), { action: 'export', module, after: { format: formatName, rows: rows.length } });
  if (formatName === 'csv') {
    return { buffer: Buffer.from(toCsv(columns, rows), 'utf8'), fileName: `${module}-${stamp}.csv`, contentType: 'text/csv; charset=utf-8', rowCount: rows.length };
  }
  const buffer = await buildWorkbook([{ name: module.charAt(0).toUpperCase() + module.slice(1), columns: columns.map((c) => ({ key: c.key, label: c.label, width: c.width ?? Math.min(40, Math.max(14, c.label.length + 4)) })), rows }], { title: `${module} export`, creator: ctx.user.email });
  return { buffer, fileName: `${module}-${stamp}.xlsx`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', rowCount: rows.length };
}

const numFmt = (v: unknown): number | string => (typeof v === 'number' ? v : String(v ?? ''));

/** Export a built report as CSV, XLSX or PDF. */
export async function exportReport(ctx: AuthContext, reportType: string, formatName: 'csv' | 'xlsx' | 'pdf' | 'json', params: URLSearchParams): Promise<ExportResult | { json: BuiltReport }> {
  if (formatName === 'json') {
    const filters = resolveReportFilters(ctx, params);
    return { json: await buildReport(ctx, reportType, filters) };
  }
  const filters = resolveReportFilters(ctx, params);
  const report = await buildReport(ctx, reportType, filters);
  const stamp = format(new Date(), 'yyyy-MM-dd');
  await writeAudit(actorFromCtx(ctx), { action: 'export', module: 'reports', recordLabel: report.title, after: { format: formatName, type: reportType } });

  if (formatName === 'csv') {
    const parts: string[] = [];
    parts.push(`"${report.title}"`);
    parts.push(`"Period","${report.periodLabel}"`);
    parts.push('');
    parts.push('"Summary"');
    parts.push('"Metric","Value"');
    for (const s of report.summary) parts.push(`${JSON.stringify(s.label)},${JSON.stringify(s.value)}`);
    parts.push('');
    for (const section of report.sections) {
      parts.push(`"${section.title}"`);
      parts.push(section.columns.map((c) => JSON.stringify(c.label)).join(','));
      for (const row of section.rows) parts.push(section.columns.map((c) => {
        const v = row[c.key];
        return JSON.stringify(v === null || v === undefined ? '' : v);
      }).join(','));
      parts.push('');
    }
    return { buffer: Buffer.from(`\uFEFF${parts.join('\r\n')}`, 'utf8'), fileName: `${reportType}-report-${stamp}.csv`, contentType: 'text/csv; charset=utf-8', rowCount: report.sections.reduce((s, sec) => s + sec.rows.length, 0) };
  }
  if (formatName === 'xlsx') {
    const sheets = [
      { name: 'Summary', columns: [{ key: 'label', label: 'Metric', width: 28 }, { key: 'value', label: 'Value', width: 24 }], rows: report.summary as unknown as Array<Record<string, unknown>> },
      ...report.sections.map((sec) => ({
        name: sec.title.slice(0, 31),
        columns: sec.columns.map((c) => ({ key: c.key, label: c.label, width: Math.min(36, Math.max(14, c.label.length + 4)) })),
        rows: sec.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? v : v === null ? '' : String(v)]))),
      })),
    ];
    const buffer = await buildWorkbook(sheets, { title: report.title, creator: ctx.user.email });
    return { buffer, fileName: `${reportType}-report-${stamp}.xlsx`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', rowCount: report.sections.reduce((s, sec) => s + sec.rows.length, 0) };
  }
  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { name: true } });
  const pdf = await generateReportPdf({
    title: report.title,
    organizationName: org?.name || 'Velocity CRM',
    periodLabel: report.periodLabel,
    generatedAt: new Date(report.generatedAt),
    summary: report.summary.map((s) => ({ label: s.label, value: s.value })),
    sections: report.sections.map((sec) => ({ title: sec.title, columns: sec.columns.map((c) => c.label), rows: sec.rows.map((r) => sec.columns.map((c) => formatCell(r[c.key], c))) , note: sec.note })),
  });
  return { buffer: pdf, fileName: `${reportType}-report-${stamp}.pdf`, contentType: 'application/pdf', rowCount: report.sections.reduce((s, sec) => s + sec.rows.length, 0) };
}

function formatCell(value: string | number | null, column: ReportColumn): string {
  if (value === null || value === undefined) return '—';
  if (typeof value !== 'number') return String(value);
  if (column.format === 'currency') return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (column.format === 'percent') return `${value}%`;
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function reportTypeLabel(id: string): string {
  return REPORT_TYPES.find((t) => t.id === id)?.label || id;
}

export { numFmt };
