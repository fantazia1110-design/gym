import { eq, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { sequences } from '../db/schema';
import { AppError } from '../shared/errors';

export function nextNumber(tx: Tx, name: string, nowIso = new Date().toISOString()): string {
  const updated = tx
    .update(sequences)
    .set({ nextValue: sql`${sequences.nextValue} + 1`, updatedAt: nowIso })
    .where(eq(sequences.name, name))
    .returning({ prefix: sequences.prefix, padding: sequences.padding, nextValue: sequences.nextValue })
    .get();
  if (!updated) {
    throw new AppError('INTEGRITY_ERROR', `Sequence '${name}' is not initialized.`);
  }
  const allocated = updated.nextValue - 1;
  return `${updated.prefix}${String(allocated).padStart(updated.padding, '0')}`;
}

export function peekNextNumber(tx: Tx, name: string): string {
  const row = tx.select().from(sequences).where(eq(sequences.name, name)).get();
  if (!row) throw new AppError('INTEGRITY_ERROR', `Sequence '${name}' is not initialized.`);
  return `${row.prefix}${String(row.nextValue).padStart(row.padding, '0')}`;
}
