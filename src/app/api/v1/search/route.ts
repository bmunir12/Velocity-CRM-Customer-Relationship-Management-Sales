import { protectedRoute } from '@/lib/api';
import { prisma } from '@/lib/prisma';
import { hasPermission } from '@/lib/rbac';

interface SearchItem {
  id: string;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  link: string;
}

/** Global search across the modules the current user can view. Returns grouped, ready-to-render results. */
export const GET = protectedRoute(
  async (req, ctx) => {
    const q = (new URL(req.url).searchParams.get('q') || '').trim();
    if (q.length < 2) return { query: q, groups: [], total: 0 };
    const contains = { contains: q, mode: 'insensitive' as const };
    const orgId = ctx.organizationId;
    const can = (p: string) => hasPermission(ctx.permissions, p);
    const limit = 5;

    const [leads, contacts, companies, deals, tasks, products, quotes] = await Promise.all([
      can('leads.view')
        ? prisma.lead.findMany({
            where: { organizationId: orgId, deletedAt: null, OR: [{ firstName: contains }, { lastName: contains }, { email: contains }, { companyName: contains }, { leadNumber: contains }] },
            select: { id: true, firstName: true, lastName: true, email: true, companyName: true, status: true, leadNumber: true },
            orderBy: { updatedAt: 'desc' }, take: limit,
          })
        : Promise.resolve([]),
      can('contacts.view')
        ? prisma.contact.findMany({
            where: { organizationId: orgId, deletedAt: null, OR: [{ firstName: contains }, { lastName: contains }, { email: contains }, { phone: contains }, { jobTitle: contains }, { company: { name: contains } }] },
            select: { id: true, firstName: true, lastName: true, email: true, jobTitle: true, company: { select: { name: true } } },
            orderBy: { updatedAt: 'desc' }, take: limit,
          })
        : Promise.resolve([]),
      can('companies.view')
        ? prisma.company.findMany({
            where: { organizationId: orgId, deletedAt: null, OR: [{ name: contains }, { website: contains }, { industry: contains }, { email: contains }] },
            select: { id: true, name: true, industry: true, website: true },
            orderBy: { updatedAt: 'desc' }, take: limit,
          })
        : Promise.resolve([]),
      can('deals.view')
        ? prisma.deal.findMany({
            where: { organizationId: orgId, deletedAt: null, OR: [{ name: contains }, { dealNumber: contains }, { company: { name: contains } }, { contact: { firstName: contains } }, { contact: { lastName: contains } }] },
            select: { id: true, name: true, value: true, currency: true, dealNumber: true, stage: { select: { name: true } }, company: { select: { name: true } } },
            orderBy: { updatedAt: 'desc' }, take: limit,
          })
        : Promise.resolve([]),
      can('tasks.view')
        ? prisma.task.findMany({
            where: { organizationId: orgId, deletedAt: null, OR: [{ title: contains }, { description: contains }] },
            select: { id: true, title: true, status: true, dueDate: true },
            orderBy: { updatedAt: 'desc' }, take: limit,
          })
        : Promise.resolve([]),
      can('products.view')
        ? prisma.product.findMany({
            where: { organizationId: orgId, deletedAt: null, OR: [{ name: contains }, { sku: contains }, { category: contains }] },
            select: { id: true, name: true, sku: true, unitPrice: true, currency: true },
            orderBy: { updatedAt: 'desc' }, take: limit,
          })
        : Promise.resolve([]),
      can('quotes.view')
        ? prisma.quote.findMany({
            where: { organizationId: orgId, deletedAt: null, OR: [{ title: contains }, { quoteNumber: contains }, { company: { name: contains } }] },
            select: { id: true, title: true, quoteNumber: true, status: true, grandTotal: true, currency: true },
            orderBy: { updatedAt: 'desc' }, take: limit,
          })
        : Promise.resolve([]),
    ]);

    const groups: Array<{ type: string; label: string; items: SearchItem[] }> = [];
    const add = (type: string, label: string, items: SearchItem[]) => { if (items.length > 0) groups.push({ type, label, items }); };
    add('leads', 'Leads', leads.map((l) => ({ id: l.id, title: `${l.firstName} ${l.lastName}`, subtitle: [l.companyName, l.email].filter(Boolean).join(' · ') || null, meta: `${l.leadNumber} · ${l.status}`, link: `/leads/${l.id}` })));
    add('contacts', 'Contacts', contacts.map((c) => ({ id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: [c.jobTitle, c.company?.name, c.email].filter(Boolean).join(' · ') || null, link: `/contacts/${c.id}` })));
    add('companies', 'Companies', companies.map((c) => ({ id: c.id, title: c.name, subtitle: [c.industry, c.website].filter(Boolean).join(' · ') || null, link: `/companies/${c.id}` })));
    add('deals', 'Deals', deals.map((d) => ({ id: d.id, title: d.name, subtitle: [d.company?.name, d.stage?.name].filter(Boolean).join(' · ') || null, meta: d.dealNumber, link: `/deals/${d.id}` })));
    add('tasks', 'Tasks', tasks.map((t) => ({ id: t.id, title: t.title, subtitle: t.dueDate ? `Due ${t.dueDate.toISOString().slice(0, 10)}` : null, meta: t.status, link: `/tasks?task=${t.id}` })));
    add('products', 'Products', products.map((p) => ({ id: p.id, title: p.name, subtitle: p.sku, meta: `${p.currency} ${p.unitPrice}`, link: `/products?product=${p.id}` })));
    add('quotes', 'Quotes', quotes.map((q) => ({ id: q.id, title: q.title, subtitle: q.quoteNumber, meta: q.status, link: `/quotes?open=${q.id}` })));
    return { query: q, groups, total: groups.reduce((n, g) => n + g.items.length, 0) };
  },
);
