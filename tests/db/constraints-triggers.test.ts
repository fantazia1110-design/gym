import { afterEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import { normalizePhoneForEgypt, normalizeSearchText, toFtsTrigramQuery } from '../../src/domain/text/normalize';

let handle: TestDatabaseHandle | undefined;
let raw: import('node:sqlite').DatabaseSync;

function seedOwnerAndCashbox(): void {
  raw.prepare("INSERT INTO users (id, username, username_norm, display_name, password_hash, role_id) VALUES ('u-owner','owner','owner','المالك','hash','role-owner')").run();
  raw.prepare("INSERT INTO cashboxes (id, code, name, opening_balance_minor, current_balance_minor, is_default) VALUES ('cb1','MAIN','الخزينة الرئيسية', 100000, 100000, 1)").run();
}

afterEach(() => {
  handle?.cleanup();
  handle = undefined;
});

describe('PHASE 03 — constraints, indexes & immutability triggers', () => {
  it('enforces FK, UNIQUE, CHECK and partial unique open-attendance constraints', () => {
    handle = createTestDatabase();
    raw = handle.db.raw;
    seedOwnerAndCashbox();

    expect(() =>
      raw.prepare("INSERT INTO members (id, member_no, full_name, phone, join_date, barcode, qr_code, created_by) VALUES ('m-badfk','MEM-X','اختبار','01000000000','2026-12-09','B1','Q1','missing-user')").run(),
    ).toThrowError(/FOREIGN KEY constraint failed/i);

    const insMember = raw.prepare("INSERT INTO members (id, member_no, full_name, phone, phone_norm, join_date, barcode, qr_code, created_by) VALUES (?, ?, ?, ?, ?, '2026-12-09', ?, ?, 'u-owner')");
    insMember.run('m1', 'MEM-000001', 'أحمد محمد', '01001234567', '01001234567', 'BC-1', 'QR-1');
    expect(() => insMember.run('m2', 'MEM-000001', 'سارة علي', '01009998877', '01009998877', 'BC-2', 'QR-2')).toThrowError(/UNIQUE constraint/i);
    expect(() => insMember.run('m2', 'MEM-000002', 'سارة علي', '01009998877', '01009998877', 'BC-1', 'QR-2')).toThrowError(/UNIQUE constraint/i);
    insMember.run('m2', 'MEM-000002', 'سارة علي', '01009998877', '01009998877', 'BC-2', 'QR-2');

    // Minor without guardian is rejected; with guardian succeeds.
    expect(() =>
      raw.prepare("INSERT INTO members (id, member_no, full_name, phone, join_date, barcode, qr_code, is_minor) VALUES ('m-min','MEM-3','ناشئ','01011112222','2026-12-09','BC-3','QR-3',1)").run(),
    ).toThrowError(/CHECK constraint/i);

    raw.prepare("INSERT INTO membership_plans (id, code, name, kind, duration_months, price_minor) VALUES ('pl1','M1','شهري','monthly',1,50000)").run();
    raw.prepare("INSERT INTO memberships (id, membership_no, member_id, plan_id, start_date, end_date, base_end_date, list_price_minor, net_amount_minor, total_amount_minor) VALUES ('ms1','SUB-000001','m1','pl1','2026-12-01','2026-12-31','2026-12-31',50000,50000,50000)").run();
    expect(() =>
      raw.prepare("UPDATE memberships SET paid_amount_minor = 60000 WHERE id='ms1'").run(),
    ).toThrowError(/CHECK constraint/i);

    raw.prepare("INSERT INTO attendance (id, member_id, membership_id, check_in_at, business_date, method, checked_in_by) VALUES ('a1','m1','ms1','2026-12-09T10:00:00.000Z','2026-12-09','barcode','u-owner')").run();
    expect(() =>
      raw.prepare("INSERT INTO attendance (id, member_id, membership_id, check_in_at, business_date, method, checked_in_by) VALUES ('a2','m1','ms1','2026-12-09T10:05:00.000Z','2026-12-09','qr','u-owner')").run(),
    ).toThrowError(/UNIQUE constraint/i);
    raw.prepare("UPDATE attendance SET check_out_at='2026-12-09T11:00:00.000Z', duration_minutes=60 WHERE id='a1'").run();
    raw.prepare("INSERT INTO attendance (id, member_id, membership_id, check_in_at, business_date, method, checked_in_by) VALUES ('a2','m1','ms1','2026-12-09T12:00:00.000Z','2026-12-09','qr','u-owner')").run();
    expect(raw.prepare('SELECT count(*) n FROM attendance').get()).toMatchObject({ n: 2 });
  });

  it('blocks UPDATE/DELETE on audit_logs, payments, posted cash transactions and inventory movements', () => {
    handle = createTestDatabase();
    raw = handle.db.raw;
    seedOwnerAndCashbox();

    raw.prepare("INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entry_hash) VALUES ('au1','u-owner','test.seed','system','h1')").run();
    expect(() => raw.prepare("UPDATE audit_logs SET action='tamper' WHERE id='au1'").run()).toThrowError(/append-only/i);
    expect(() => raw.prepare("DELETE FROM audit_logs WHERE id='au1'").run()).toThrowError(/append-only/i);

    raw.prepare(`INSERT INTO cash_transactions (id, entry_no, cashbox_id, payment_method_id, direction, entry_kind, amount_minor, signed_amount_minor, balance_after_minor, source_type, occurred_at, business_date, description, created_by)
      VALUES ('tx1','TX-000001','cb1','pm-cash','in','receipt',50000,50000,150000,'manual','2026-12-09T10:00:00Z','2026-12-09','قبض','u-owner')`).run();
    expect(() => raw.prepare("UPDATE cash_transactions SET amount_minor=1 WHERE id='tx1'").run()).toThrowError(/cannot be modified/i);
    expect(() => raw.prepare("DELETE FROM cash_transactions WHERE id='tx1'").run()).toThrowError(/cannot be deleted/i);
    expect(() => raw.prepare("UPDATE schema_migrations SET sha256=printf('%064d',0) WHERE version=1").run()).toThrowError(/append-only/i);

    raw.prepare(`INSERT INTO payments (id, receipt_no, direction, purpose, amount_minor, payment_method_id, cashbox_id, paid_at, business_date, created_by)
      VALUES ('pay1','RCP-000001','in','membership',50000,'pm-cash','cb1','2026-12-09T10:00:00Z','2026-12-09','u-owner')`).run();
    expect(() => raw.prepare("UPDATE payments SET amount_minor=100 WHERE id='pay1'").run()).toThrowError(/reversal payment/i);
    expect(() => raw.prepare("DELETE FROM payments WHERE id='pay1'").run()).toThrowError(/reversal payment/i);

    // Invalid reversal (same direction / wrong amount) is rejected by trigger.
    expect(() =>
      raw.prepare(`INSERT INTO cash_transactions (id, entry_no, cashbox_id, payment_method_id, direction, entry_kind, amount_minor, signed_amount_minor, balance_after_minor, source_type, reverses_id, occurred_at, business_date, reason, description, created_by)
        VALUES ('tx-badrev','TX-2','cb1','pm-cash','in','reversal',40000,40000,190000,'reversal','tx1','2026-12-09T11:00:00Z','2026-12-09','تصحيح خطأ','عكس','u-owner')`).run(),
    ).toThrowError(/invalid cash transaction reversal target/i);

    raw.prepare(`INSERT INTO cash_transactions (id, entry_no, cashbox_id, payment_method_id, direction, entry_kind, amount_minor, signed_amount_minor, balance_after_minor, source_type, reverses_id, occurred_at, business_date, reason, description, created_by)
      VALUES ('tx-rev','TX-3','cb1','pm-cash','out','reversal',50000,-50000,100000,'reversal','tx1','2026-12-09T11:00:00Z','2026-12-09','تصحيح خطأ','عكس القيد','u-owner')`).run();
    expect(() =>
      raw.prepare(`INSERT INTO cash_transactions (id, entry_no, cashbox_id, payment_method_id, direction, entry_kind, amount_minor, signed_amount_minor, balance_after_minor, source_type, reverses_id, occurred_at, business_date, reason, description, created_by)
        VALUES ('tx-rev2','TX-4','cb1','pm-cash','out','reversal',50000,-50000,50000,'reversal','tx1','2026-12-09T11:05:00Z','2026-12-09','محاولة ثانية','عكس مكرر','u-owner')`).run(),
    ).toThrowError(/UNIQUE constraint/i);
  });

  it('allows only approve/reject transition on pending_approval cash entries, never amount edits', () => {
    handle = createTestDatabase();
    raw = handle.db.raw;
    seedOwnerAndCashbox();
    raw.prepare(`INSERT INTO cash_transactions (id, entry_no, cashbox_id, payment_method_id, direction, entry_kind, amount_minor, signed_amount_minor, balance_after_minor, source_type, occurred_at, business_date, status, description, created_by)
      VALUES ('txp','TX-P','cb1','pm-cash','out','expense',20000,-20000,100000,'manual','2026-12-09T09:00:00Z','2026-12-09','pending_approval','مصروف بانتظار الاعتماد','u-owner')`).run();
    expect(() => raw.prepare("UPDATE cash_transactions SET amount_minor=15000, signed_amount_minor=-15000, status='posted', approved_by='u-owner', approved_at='2026-12-09T10:00:00Z' WHERE id='txp'").run()).toThrowError(/only be approved or rejected/i);
    raw.prepare("UPDATE cash_transactions SET status='posted', balance_after_minor=80000, approved_by='u-owner', approved_at='2026-12-09T10:00:00Z' WHERE id='txp'").run();
    expect(() => raw.prepare("UPDATE cash_transactions SET description='صامت' WHERE id='txp'").run()).toThrowError(/cannot be modified/i);
  });

  it('locks posted invoice amounts/items and prevents deleting members with history', () => {
    handle = createTestDatabase();
    raw = handle.db.raw;
    seedOwnerAndCashbox();
    raw.prepare("INSERT INTO members (id, member_no, full_name, phone, join_date, barcode, qr_code) VALUES ('m1','MEM-1','عضو أول','01000000001','2026-12-09','B1','Q1')").run();
    raw.prepare("INSERT INTO invoices (id, invoice_no, kind, member_id, issue_date, subtotal_minor, total_minor, created_by) VALUES ('inv1','INV-1','membership','m1','2026-12-09',50000,50000,'u-owner')").run();
    raw.prepare("INSERT INTO invoice_items (id, invoice_id, line_no, description, item_type, unit_price_minor, line_total_minor) VALUES ('ii1','inv1',1,'اشتراك شهري','plan',50000,50000)").run();
    expect(() => raw.prepare("UPDATE invoices SET total_minor=40000 WHERE id='inv1'").run()).toThrowError(/amounts and identity cannot be modified/i);
    expect(() => raw.prepare("UPDATE invoice_items SET line_total_minor=1 WHERE id='ii1'").run()).toThrowError(/posted invoice cannot be modified/i);
    expect(() => raw.prepare("DELETE FROM invoices WHERE id='inv1'").run()).toThrowError(/cannot be deleted/i);
    expect(() => raw.prepare("DELETE FROM members WHERE id='m1'").run()).toThrowError(/archive instead/i);
    raw.prepare("UPDATE invoices SET paid_minor=20000, status='partially_paid' WHERE id='inv1'").run();
    expect(raw.prepare("SELECT paid_minor, status FROM invoices WHERE id='inv1'").get()).toMatchObject({ paid_minor: 20000, status: 'partially_paid' });
  });

  it('matches partial Arabic, phone fragments and member numbers in trigram FTS5 while escaping MATCH syntax', () => {
    handle = createTestDatabase();
    raw = handle.db.raw;
    expect(normalizeSearchText('أَحْمَد  مُحَمَّد ٠١٠٠١٢٣')).toBe('احمد محمد 0100123');
    expect(normalizePhoneForEgypt('0100 123 4567')).toEqual({ e164: '+201001234567', national: '01001234567' });
    expect(normalizePhoneForEgypt('+20 100 123 4567')?.e164).toBe('+201001234567');
    expect(toFtsTrigramQuery('أحمد" محمد')).toBe('"احمد" AND "محمد"');
    expect(toFtsTrigramQuery('OR * "')).toBeUndefined();

    const ins = raw.prepare('INSERT INTO global_search_fts (entity_type, entity_id, required_permission, title, searchable) VALUES (?,?,?,?,?)');
    ins.run('member', 'm1', 'members:view', 'أحمد محمد', 'احمد محمد mem-000184 01001234567');
    ins.run('member', 'm2', 'members:view', 'Sara Ali', 'sara ali mem-000185 01009998877');
    for (const q of ['احمد', 'محمد', '012345', 'mem-000', '00184']) {
      const fts = toFtsTrigramQuery(q)!;
      const rows = raw.prepare('SELECT entity_id FROM global_search_fts WHERE global_search_fts MATCH ?').all(fts);
      expect(rows.map((r) => (r as { entity_id: string }).entity_id)).toContain('m1');
    }
    const sara = raw.prepare('SELECT entity_id FROM global_search_fts WHERE global_search_fts MATCH ?').all(toFtsTrigramQuery('sara')!);
    expect(sara).toHaveLength(1);
  });
});
