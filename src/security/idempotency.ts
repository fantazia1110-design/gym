import { and, eq } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { idempotencyKeys } from '../db/schema';
import { AppError } from '../shared/errors';
import { newId } from '../shared/ids';
import { hashCanonical } from './canonical-json';

export interface IdempotentOptions<TPayload> {
  operation: string;
  key?: string | null;
  actorUserId?: string | null;
  payload: TPayload;
  entityType?: string;
  nowIso?: string;
}

export interface IdempotentExecution<T> {
  value: T;
  entityId?: string;
}

export interface StoredIdempotentResult<T> {
  result: T;
  entityId?: string;
}

/**
 * Executes a financial/sensitive mutation at most once per (operation, key).
 * The idempotency record commits or rolls back in the SAME SQLite transaction as the business writes.
 */
export function runIdempotent<TPayload, TResult>(
  tx: Tx,
  options: IdempotentOptions<TPayload>,
  execute: (effectiveKey: string) => IdempotentExecution<TResult> | TResult,
): TResult {
  const key = options.key?.trim() || newId();
  if (key.length < 8 || key.length > 128) {
    throw new AppError('VALIDATION_ERROR', 'Idempotency key must be between 8 and 128 characters.', {
      fields: [{ path: 'idempotencyKey', message: 'Length must be 8..128' }],
    });
  }
  const requestHash = hashCanonical(options.payload);
  const existing = tx
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.operation, options.operation), eq(idempotencyKeys.key, key)))
    .get();

  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new AppError(
        'IDEMPOTENCY_CONFLICT',
        'This idempotency key was already used with a different request payload.',
        { messageKey: 'errors.idempotencyConflict' },
      );
    }
    const stored = JSON.parse(existing.responseJson) as StoredIdempotentResult<TResult>;
    return stored.result;
  }

  const produced = execute(key);
  const isWrapped = produced !== null && typeof produced === 'object' && 'value' in (produced as Record<string, unknown>) && Object.keys(produced as Record<string, unknown>).every((k) => k === 'value' || k === 'entityId');
  const value = (isWrapped ? (produced as IdempotentExecution<TResult>).value : produced) as TResult;
  const entityId = isWrapped ? (produced as IdempotentExecution<TResult>).entityId : undefined;
  const stored: StoredIdempotentResult<TResult> = { result: value, ...(entityId ? { entityId } : {}) };
  tx.insert(idempotencyKeys)
    .values({
      operation: options.operation,
      key,
      actorUserId: options.actorUserId ?? null,
      requestHash,
      status: 'completed',
      responseJson: JSON.stringify(stored),
      entityType: options.entityType ?? null,
      entityId: entityId ?? null,
      createdAt: options.nowIso ?? new Date().toISOString(),
    })
    .run();
  return value;
}
