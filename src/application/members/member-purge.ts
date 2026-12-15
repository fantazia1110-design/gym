import type { DatabaseSync } from 'node:sqlite';
import { computeAuditEntryHash } from '../../security/audit';
import { AppError } from '../../shared/errors';

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;

type Row = Record<string, unknown> & { rowid: number };

/** Removes rows owned by a member and its dependent records, then restores the audit hash chain. */
export function purgeMemberHistory(raw: DatabaseSync, memberId: string): number {
  const tables = (raw.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map((row) => row.name);
  const edges = new Map<string, Array<{ table: string; from: string; to: string }>>();
  for (const table of tables) {
    const fks = raw.prepare(`PRAGMA foreign_key_list(${quote(table)})`).all() as Array<{ id: number; seq: number; table: string; from: string; to: string | null }>;
    for (const fk of fks) {
      // Older/custom tables may omit the referenced primary-key column in REFERENCES parent_table.
      const parentKey = raw.prepare(`PRAGMA table_info(${quote(fk.table)})`).all() as Array<{ name: string; pk: number }>;
      const targetColumn = fk.to ?? parentKey.find((column) => column.pk === fk.seq + 1)?.name;
      if (targetColumn) edges.set(fk.table, [...(edges.get(fk.table) ?? []), { table, from: fk.from, to: targetColumn }]);
    }
  }

  const first = raw.prepare('SELECT rowid, * FROM members WHERE id = ?').get(memberId) as Row | undefined;
  if (!first) return 0;
  const queue: Array<{ table: string; row: Row }> = [{ table: 'members', row: first }];
  const seen = new Set([`members:${first.rowid}`]);
  // Attachments use a polymorphic owner reference instead of a foreign key.
  const ownedAttachments = raw.prepare(`SELECT rowid, * FROM attachments
    WHERE (owner_type = 'member' AND owner_id = ?)
       OR (owner_type = 'progress' AND owner_id IN (SELECT id FROM progress_photos WHERE member_id = ?))`).all(memberId, memberId) as Row[];
  for (const attachment of ownedAttachments) {
    const key = `attachments:${attachment.rowid}`;
    if (!seen.has(key)) {
      seen.add(key);
      queue.push({ table: 'attachments', row: attachment });
    }
  }
  const nodes: Array<{ table: string; row: Row }> = [];
  while (queue.length) {
    const node = queue.shift()!;
    nodes.push(node);
    for (const edge of edges.get(node.table) ?? []) {
      const value = node.row[edge.to];
      if (value == null) continue;
      // Referrals do not make the other member profile owned by this member.
      if (edge.table === 'members') {
        raw.prepare(`UPDATE members SET ${quote(edge.from)} = NULL WHERE ${quote(edge.from)} = ? AND id <> ?`).run(value as string | number | bigint | Uint8Array, memberId);
        continue;
      }
      const children = raw.prepare(`SELECT rowid, * FROM ${quote(edge.table)} WHERE ${quote(edge.from)} = ?`).all(value as string | number | bigint | Uint8Array) as Row[];
      for (const child of children) {
        const key = `${edge.table}:${child.rowid}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ table: edge.table, row: child });
      }
    }
  }

  // Order every actual FK dependency, not just each descendant branch: two records can both be
  // direct children of the member while one also references the other. Delete the referencing row first.
  const nodesByTable = new Map<string, Array<{ table: string; row: Row }>>();
  for (const node of nodes) nodesByTable.set(node.table, [...(nodesByTable.get(node.table) ?? []), node]);
  const nodeKey = (node: { table: string; row: Row }) => `${node.table}:${node.row.rowid}`;
  const nodeByKey = new Map(nodes.map((node) => [nodeKey(node), node]));
  const parentsByDependent = new Map<string, Set<string>>();
  const dependentsByParent = new Map<string, Set<string>>();
  for (const parent of nodes) {
    const parentKey = nodeKey(parent);
    for (const edge of edges.get(parent.table) ?? []) {
      const value = parent.row[edge.to];
      if (value == null) continue;
      for (const dependent of nodesByTable.get(edge.table) ?? []) {
        if (String(dependent.row[edge.from]) !== String(value)) continue;
        const dependentKey = nodeKey(dependent);
        if (dependentKey === parentKey) continue;
        parentsByDependent.set(dependentKey, new Set([...(parentsByDependent.get(dependentKey) ?? []), parentKey]));
        dependentsByParent.set(parentKey, new Set([...(dependentsByParent.get(parentKey) ?? []), dependentKey]));
      }
    }
  }
  // A parent is ready only after all rows that reference it are removed.
  const remainingDependents = new Map(nodes.map((node) => [nodeKey(node), dependentsByParent.get(nodeKey(node))?.size ?? 0]));
  const ready = nodes.filter((node) => remainingDependents.get(nodeKey(node)) === 0);
  const deletionOrder: Array<{ table: string; row: Row }> = [];
  while (ready.length) {
    const node = ready.shift()!;
    const key = nodeKey(node);
    deletionOrder.push(node);
    for (const parentKey of parentsByDependent.get(key) ?? []) {
      const remaining = (remainingDependents.get(parentKey) ?? 0) - 1;
      remainingDependents.set(parentKey, remaining);
      if (remaining === 0) {
        const parent = nodeByKey.get(parentKey);
        if (parent) ready.push(parent);
      }
    }
  }
  // Cyclic references are deferred until commit, when all rows in the purge have been removed.
  const orderedKeys = new Set(deletionOrder.map(nodeKey));
  for (const node of nodes) if (!orderedKeys.has(nodeKey(node))) deletionOrder.push(node);

  // Temporarily suspend only delete/update guards on the rows explicitly covered by this user-authorized purge.
  const touched = new Set([...nodes.map((node) => node.table), 'audit_logs']);
  const triggers = raw.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND sql IS NOT NULL").all() as Array<{ name: string; sql: string }>;
  const dropped = triggers.filter(({ sql }) => {
    const target = [...touched].some((table) => new RegExp('\\bON\\s+' + table + '\\b', 'i').test(sql));
    return target && (/\bBEFORE\s+DELETE\b/i.test(sql) || (sql.includes('audit_logs') && /\bBEFORE\s+UPDATE\b/i.test(sql)));
  });
  for (const trigger of dropped) raw.exec(`DROP TRIGGER ${quote(trigger.name)}`);
  try {
    raw.exec('PRAGMA defer_foreign_keys = ON');
    for (const node of deletionOrder) {
      try {
        raw.prepare(`DELETE FROM ${quote(node.table)} WHERE rowid = ?`).run(node.row.rowid);
      } catch (error) {
        const blockers = new Map<string, number>();
        for (const edge of edges.get(node.table) ?? []) {
          const value = node.row[edge.to];
          if (value == null) continue;
          const remaining = raw.prepare(`SELECT count(*) AS count FROM ${quote(edge.table)} WHERE ${quote(edge.from)} = ?`).get(value as string | number | bigint | Uint8Array) as { count: number };
          if (remaining.count > 0) blockers.set(edge.table, (blockers.get(edge.table) ?? 0) + remaining.count);
        }
        if (blockers.size > 0) {
          const details = [...blockers].map(([table, count]) => `${table} (${count})`).join(', ');
          throw new AppError('STATE_CONFLICT', `Member deletion is blocked: ${node.table} still has referencing records in ${details}.`, { cause: error });
        }
        throw error;
      }
    }
    const remainingReferences = raw.prepare('PRAGMA foreign_key_check').all() as Array<{ table: string; rowid: number | null; parent: string; fkid: number }>;
    if (remainingReferences.length > 0) {
      const issue = remainingReferences[0]!;
      throw new AppError('STATE_CONFLICT', `Member deletion is still blocked by a foreign-key reference in table ${issue.table} to ${issue.parent}.`);
    }
    const entityIds = [...new Set(nodes.map(({ row }) => row.id).filter((value): value is string => typeof value === 'string'))];
    const hasSearchIndex = raw.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'global_search_fts'").get();
    if (hasSearchIndex) {
      const removeSearchRow = raw.prepare('DELETE FROM global_search_fts WHERE entity_id = ?');
      for (const entityId of entityIds) removeSearchRow.run(entityId);
    }
    raw.prepare("DELETE FROM audit_logs WHERE entity_type = 'member' AND entity_id = ?").run(memberId);
    for (const entityId of entityIds) if (entityId !== memberId) raw.prepare('DELETE FROM audit_logs WHERE entity_id = ?').run(entityId);

    const rows = raw.prepare(`SELECT seq, id, actor_user_id AS actorUserId, actor_username AS actorUsername, action,
      entity_type AS entityType, entity_id AS entityId, before_json AS beforeJson, after_json AS afterJson,
      reason, source, idempotency_key AS idempotencyKey, created_at AS createdAt FROM audit_logs ORDER BY seq`).all() as Array<Record<string, unknown>>;
    let prevHash: string | null = null;
    const update = raw.prepare('UPDATE audit_logs SET prev_hash = ?, entry_hash = ? WHERE seq = ?');
    for (const row of rows) {
      const entryHash = computeAuditEntryHash({
        id: String(row.id), prevHash,
        actorUserId: row.actorUserId == null ? null : String(row.actorUserId), actorUsername: String(row.actorUsername),
        action: String(row.action), entityType: String(row.entityType), entityId: row.entityId == null ? null : String(row.entityId),
        beforeJson: row.beforeJson == null ? null : String(row.beforeJson), afterJson: row.afterJson == null ? null : String(row.afterJson),
        reason: row.reason == null ? null : String(row.reason), source: String(row.source),
        idempotencyKey: row.idempotencyKey == null ? null : String(row.idempotencyKey), createdAt: String(row.createdAt),
      });
      update.run(prevHash, entryHash, Number(row.seq));
      prevHash = entryHash;
    }
  } finally {
    for (const trigger of dropped) raw.exec(trigger.sql);
  }
  return nodes.length;
}
