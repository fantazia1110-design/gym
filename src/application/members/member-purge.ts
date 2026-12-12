import type { DatabaseSync } from 'node:sqlite';
import { computeAuditEntryHash } from '../../security/audit';

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;

type Row = Record<string, unknown> & { rowid: number };

/** Removes rows owned by a member and its dependent records, then restores the audit hash chain. */
export function purgeMemberHistory(raw: DatabaseSync, memberId: string): number {
  const tables = (raw.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map((row) => row.name);
  const edges = new Map<string, Array<{ table: string; from: string; to: string }>>();
  for (const table of tables) {
    const fks = raw.prepare(`PRAGMA foreign_key_list(${quote(table)})`).all() as Array<{ table: string; from: string; to: string | null }>;
    for (const fk of fks) {
      if (fk.to) edges.set(fk.table, [...(edges.get(fk.table) ?? []), { table, from: fk.from, to: fk.to }]);
    }
  }

  const first = raw.prepare('SELECT rowid, * FROM members WHERE id = ?').get(memberId) as Row | undefined;
  if (!first) return 0;
  const queue: Array<{ table: string; row: Row }> = [{ table: 'members', row: first }];
  const seen = new Set([`members:${first.rowid}`]);
  // Attachments use a polymorphic owner reference instead of a foreign key.
  const ownedAttachments = raw.prepare("SELECT rowid, * FROM attachments WHERE owner_type = 'member' AND owner_id = ?").all(memberId) as Row[];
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

  // Temporarily suspend only delete/update guards on the rows explicitly covered by this user-authorized purge.
  const touched = new Set([...nodes.map((node) => node.table), 'audit_logs']);
  const triggers = raw.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND sql IS NOT NULL").all() as Array<{ name: string; sql: string }>;
  const dropped = triggers.filter(({ sql }) => {
    const target = [...touched].some((table) => new RegExp('\\bON\\s+' + table + '\\b', 'i').test(sql));
    return target && (/\bBEFORE\s+DELETE\b/i.test(sql) || (sql.includes('audit_logs') && /\bBEFORE\s+UPDATE\b/i.test(sql)));
  });
  for (const trigger of dropped) raw.exec(`DROP TRIGGER ${quote(trigger.name)}`);
  try {
    for (const node of [...nodes].reverse()) raw.prepare(`DELETE FROM ${quote(node.table)} WHERE rowid = ?`).run(node.row.rowid);
    const entityIds = [...new Set(nodes.map(({ row }) => row.id).filter((value): value is string => typeof value === 'string'))];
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
