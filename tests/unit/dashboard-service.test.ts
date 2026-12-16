import { afterEach, describe, expect, it } from 'vitest';
import { DashboardService } from '../../src/application/dashboard/dashboard-service';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';

let handle: TestDatabaseHandle | null = null;
afterEach(() => {
  handle?.cleanup();
  handle = null;
});

describe('DashboardService', () => {
  it('calculates real member, attendance, membership, cash-movement and receivable totals from SQLite', () => {
    handle = createTestDatabase();
    const { db } = handle;
    const raw = db.raw;
    const addMember = raw.prepare(`INSERT INTO members
      (id,member_no,full_name,phone,join_date,barcode,qr_code,status,archived_at)
      VALUES (?,?,?,?,?,?,?,?,?)`);
    addMember.run('m-active', 'M-001', 'Active Member', '01000000001', '2026-12-10', 'BC-001', 'QR-001', 'active', null);
    addMember.run('m-inactive', 'M-002', 'Inactive Member', '01000000002', '2026-12-09', 'BC-002', 'QR-002', 'inactive', null);
    addMember.run('m-archived', 'M-003', 'Archived Member', '01000000003', '2026-12-10', 'BC-003', 'QR-003', 'active', '2026-12-10T01:00:00Z');

    raw.prepare(`INSERT INTO membership_plans (id,code,name,kind,duration_days)
      VALUES ('plan-1','P-1','Monthly plan','monthly',30)`).run();
    const addMembership = raw.prepare(`INSERT INTO memberships
      (id,membership_no,member_id,plan_id,start_date,end_date,base_end_date,lifecycle)
      VALUES (?,?,?,?,?,?,?,'active')`);
    addMembership.run('mem-active', 'S-001', 'm-active', 'plan-1', '2026-12-01', '2026-12-15', '2026-12-15');
    addMembership.run('mem-expired', 'S-002', 'm-inactive', 'plan-1', '2026-11-01', '2026-12-09', '2026-12-09');

    raw.prepare(`INSERT INTO attendance (id,member_id,membership_id,check_in_at,business_date,method)
      VALUES ('att-1','m-active','mem-active','2026-12-10T08:00:00Z','2026-12-10','manual')`).run();

    raw.prepare(`INSERT INTO cashboxes (id,code,name) VALUES ('cash-1','MAIN','Main cashbox')`).run();
    const addCash = raw.prepare(`INSERT INTO cash_transactions
      (id,entry_no,cashbox_id,direction,entry_kind,amount_minor,signed_amount_minor,balance_after_minor,
       is_operational,source_type,occurred_at,business_date,status,description)
      VALUES (?,?,?,?,?,?,?,?,1,'test','2026-12-10T09:00:00Z','2026-12-10','posted','dashboard test')`);
    addCash.run('tx-in', 'TX-001', 'cash-1', 'in', 'receipt', 5000, 5000, 5000);
    addCash.run('tx-out', 'TX-002', 'cash-1', 'out', 'expense', 2000, -2000, 3000);

    raw.prepare(`INSERT INTO invoices
      (id,invoice_no,kind,direction,issue_date,total_minor,paid_minor,status)
      VALUES ('inv-1','INV-001','membership','receivable','2026-12-10',8000,4000,'partially_paid')`).run();
    raw.prepare(`INSERT INTO invoices
      (id,invoice_no,kind,direction,issue_date,total_minor,paid_minor,status)
      VALUES ('inv-2','INV-002','membership','receivable','2026-12-10',3000,3000,'paid')`).run();

    const summary = new DashboardService(db).getSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-10',
      today: '2026-12-10',
    }, { includeMemberRoster: true, includeFinancials: true });

    expect(summary).toMatchObject({
      range: { fromDate: '2026-12-10', toDate: '2026-12-10', today: '2026-12-10' },
      trends: expect.arrayContaining([{ date: '2026-12-10', newMembers: 1, attendance: 1, cashInMinor: 5000, cashOutMinor: 2000 }]),
      members: { total: 2, active: 1, inactive: 1, newInRange: 1 },
      memberRoster: [
        { memberId: 'm-active', memberNo: 'M-001', fullName: 'Active Member', planName: 'Monthly plan', planNameEn: null, membershipNo: 'S-001', startDate: '2026-12-01', endDate: '2026-12-15', daysRemaining: 5, membershipStatus: 'active' },
        { memberId: 'm-inactive', memberNo: 'M-002', fullName: 'Inactive Member', planName: 'Monthly plan', planNameEn: null, membershipNo: 'S-002', startDate: '2026-11-01', endDate: '2026-12-09', daysRemaining: -1, membershipStatus: 'expired' },
      ],
      attendance: { today: 1, insideNow: 1 },
      memberships: { active: 1, expiringIn7Days: 1, expired: 1 },
      finance: { cashInMinor: 5000, cashOutMinor: 2000, netCashMovementMinor: 3000, outstandingReceivablesMinor: 4000 },
    });

    const restricted = new DashboardService(db).getSummary({ fromDate: '2026-12-10', toDate: '2026-12-10', today: '2026-12-10' });
    expect(restricted.finance).toEqual({ cashInMinor: 0, cashOutMinor: 0, netCashMovementMinor: 0, outstandingReceivablesMinor: 0 });
    expect(restricted.memberRoster).toEqual([]);
  });
});
