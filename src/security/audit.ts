import { desc } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { auditLogs } from '../db/schema';
import { newId } from '../shared/ids';
import type { Actor } from './rbac';
import { canonicalJson, redactSecrets, sha256Hex } from './canonical-json';

export interface AuditEntryInput {
  actor: Actor;
  action: string;
  entityType: string;
  entityId?: string | null;
  summaryAr?: string;
  summaryEn?: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  idempotencyKey?: string | null;
  nowIso?: string;
}

function stringifyRedacted(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return JSON.stringify(redactSecrets(value));
}

export function computeAuditEntryHash(input: {
  id: string;
  prevHash: string | null;
  actorUserId: string | null;
  actorUsername: string;
  action: string;
  entityType: string;
  entityId: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  reason: string | null;
  source: string;
  idempotencyKey: string | null;
  createdAt: string;
}): string {
  return sha256Hex(canonicalJson(input));
}

/**
 * Writes a hash-chained audit row inside the caller's transaction.
 * Triggers in 0003 prevent any UPDATE/DELETE on audit_logs.
 */
export function writeAudit(tx: Tx, input: AuditEntryInput): string {
  const id = newId();
  const createdAt = input.nowIso ?? new Date().toISOString();
  const last = tx
    .select({ entryHash: auditLogs.entryHash })
    .from(auditLogs)
    .orderBy(desc(auditLogs.seq))
    .limit(1)
    .get();
  const prevHash = last?.entryHash ?? null;
  const beforeJson = stringifyRedacted(input.before);
  const afterJson = stringifyRedacted(input.after);
  const entityId = input.entityId ?? null;
  const reason = input.reason ?? null;
  const idempotencyKey = input.idempotencyKey ?? null;
  const actorUserId = input.actor.userId;
  const actorUsername = input.actor.username || 'system';
  const entryHash = computeAuditEntryHash({
    id,
    prevHash,
    actorUserId,
    actorUsername,
    action: input.action,
    entityType: input.entityType,
    entityId,
    beforeJson,
    afterJson,
    reason,
    source: input.actor.source,
    idempotencyKey,
    createdAt,
  });
  tx.insert(auditLogs)
    .values({
      id,
      actorUserId,
      actorUsername,
      action: input.action,
      entityType: input.entityType,
      entityId,
      summaryAr: input.summaryAr ?? '',
      summaryEn: input.summaryEn ?? '',
      beforeJson,
      afterJson,
      reason,
      source: input.actor.source,
      idempotencyKey,
      sessionId: input.actor.sessionId,
      prevHash,
      entryHash,
      createdAt,
    })
    .run();
  return id;
}

export function verifyAuditChain(
  rows: ReadonlyArray<{
    id: string;
    prevHash: string | null;
    entryHash: string;
    actorUserId: string | null;
    actorUsername: string;
    action: string;
    entityType: string;
    entityId: string | null;
    beforeJson: string | null;
    afterJson: string | null;
    reason: string | null;
    source: string;
    idempotencyKey: string | null;
    createdAt: string;
  }>,
): { valid: boolean; brokenAtSeq?: number; checked: number } {
  let prev: string | null = null;
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i]!;
    if (r.prevHash !== prev) return { valid: false, brokenAtSeq: i + 1, checked: i };
    const expected = computeAuditEntryHash({
      id: r.id,
      prevHash: r.prevHash,
      actorUserId: r.actorUserId,
      actorUsername: r.actorUsername,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      beforeJson: r.beforeJson,
      afterJson: r.afterJson,
      reason: r.reason,
      source: r.source,
      idempotencyKey: r.idempotencyKey,
      createdAt: r.createdAt,
    });
    if (expected !== r.entryHash) return { valid: false, brokenAtSeq: i + 1, checked: i };
    prev = r.entryHash;
  }
  return { valid: true, checked: rows.length };
}
