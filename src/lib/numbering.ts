import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

type Tx = Prisma.TransactionClient | typeof prisma;

/**
 * Generate the next sequential human-readable number for an organization, e.g.
 * LD-0001, CT-0007, DL-0042. Uses an atomic counter row inside a transaction.
 */
export async function nextNumber(organizationId: string, key: string, prefix: string, tx?: Tx): Promise<string> {
  const client = tx ?? prisma;
  const current = await client.counter.findUnique({
    where: { organizationId_key: { organizationId, key } },
  });
  let value: number;
  if (!current) {
    const created = await client.counter.create({ data: { organizationId, key, value: 1 } });
    value = created.value;
  } else {
    const updated = await client.counter.update({
      where: { organizationId_key: { organizationId, key } },
      data: { value: { increment: 1 } },
    });
    value = updated.value;
  }
  return `${prefix}-${String(value).padStart(4, '0')}`;
}
