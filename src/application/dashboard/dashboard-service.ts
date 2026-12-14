import type { GymDatabase } from '../../db/client';
import type { DashboardSummaryDto } from '../../shared/ipc/contracts';

export interface DashboardRange {
  fromDate: string;
  toDate: string;
  today: string;
}

type CountRow = { count: number | bigint };
type MoneyRow = { total: number | bigint | null };

function count(db: GymDatabase, query: string, ...params: string[]): number {
  const row = db.raw.prepare(query).get(...params) as CountRow | undefined;
  return Number(row?.count ?? 0);
}

function money(db: GymDatabase, query: string, ...params: string[]): number {
  const row = db.raw.prepare(query).get(...params) as MoneyRow | undefined;
  return Number(row?.total ?? 0);
}

/** Read-only, parameterized dashboard aggregates over the single local SQLite database. */
export class DashboardService {
  constructor(private readonly db: GymDatabase) {}

  getSummary(range: DashboardRange): DashboardSummaryDto {
    const { fromDate, toDate, today } = range;
    const memberTotal = count(this.db,
      'SELECT count(*) AS count FROM members WHERE archived_at IS NULL');
    const memberActive = count(this.db,
      "SELECT count(*) AS count FROM members WHERE archived_at IS NULL AND status IN ('active','vip')");
    const memberInactive = count(this.db,
      "SELECT count(*) AS count FROM members WHERE archived_at IS NULL AND status IN ('inactive','blacklisted')");
    const memberNew = count(this.db,
      'SELECT count(*) AS count FROM members WHERE archived_at IS NULL AND join_date BETWEEN ? AND ?', fromDate, toDate);

    const attendanceToday = count(this.db,
      'SELECT count(*) AS count FROM attendance WHERE business_date = ?', today);
    const membersInsideNow = count(this.db,
      'SELECT count(*) AS count FROM attendance WHERE check_out_at IS NULL');

    const activeMemberships = count(this.db,
      "SELECT count(*) AS count FROM memberships WHERE lifecycle = 'active' AND start_date <= ? AND end_date >= ?", today, today);
    const expiringMemberships = count(this.db,
      "SELECT count(*) AS count FROM memberships WHERE lifecycle = 'active' AND end_date BETWEEN ? AND date(?, '+7 days')", today, today);
    const expiredMemberships = count(this.db,
      "SELECT count(*) AS count FROM memberships WHERE lifecycle = 'active' AND end_date < ?", today);

    // Cash movement is intentionally not called profit: profit requires accrual/revenue recognition rules.
    const cashInMinor = money(this.db,
      "SELECT coalesce(sum(amount_minor), 0) AS total FROM cash_transactions WHERE status = 'posted' AND is_operational = 1 AND direction = 'in' AND business_date BETWEEN ? AND ?", fromDate, toDate);
    const cashOutMinor = money(this.db,
      "SELECT coalesce(sum(amount_minor), 0) AS total FROM cash_transactions WHERE status = 'posted' AND is_operational = 1 AND direction = 'out' AND business_date BETWEEN ? AND ?", fromDate, toDate);
    const outstandingReceivablesMinor = money(this.db,
      "SELECT coalesce(sum(max(total_minor - paid_minor, 0)), 0) AS total FROM invoices WHERE direction = 'receivable' AND status IN ('posted','partially_paid','paid')");

    return {
      range: { fromDate, toDate, today },
      members: { total: memberTotal, active: memberActive, inactive: memberInactive, newInRange: memberNew },
      attendance: { today: attendanceToday, insideNow: membersInsideNow },
      memberships: { active: activeMemberships, expiringIn7Days: expiringMemberships, expired: expiredMemberships },
      finance: {
        cashInMinor,
        cashOutMinor,
        netCashMovementMinor: cashInMinor - cashOutMinor,
        outstandingReceivablesMinor,
      },
    };
  }
}
