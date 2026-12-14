import type { GymDatabase } from '../../db/client';
import type { DashboardMemberRowDto, DashboardSummaryDto } from '../../shared/ipc/contracts';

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

  private getMemberRoster(today: string): DashboardMemberRowDto[] {
    const rows = this.db.raw.prepare(`
      SELECT m.id AS memberId, m.member_no AS memberNo, m.full_name AS fullName,
        ms.membership_no AS membershipNo, ms.start_date AS startDate, ms.end_date AS endDate,
        ms.lifecycle AS lifecycle, mp.name AS planName, mp.name_en AS planNameEn,
        CASE WHEN ms.lifecycle = 'active' THEN CAST(julianday(ms.end_date) - julianday(?) AS INTEGER) ELSE NULL END AS daysRemaining
      FROM members m
      LEFT JOIN memberships ms ON ms.id = (
        SELECT x.id FROM memberships x WHERE x.member_id = m.id
        ORDER BY CASE
          WHEN x.lifecycle = 'active' AND x.start_date <= ? AND x.end_date >= ? THEN 0
          WHEN x.lifecycle = 'active' AND x.start_date > ? THEN 1
          WHEN x.lifecycle = 'active' AND x.end_date < ? THEN 2
          ELSE 3 END,
          CASE WHEN x.lifecycle = 'active' THEN x.end_date END ASC,
          x.created_at DESC
        LIMIT 1
      )
      LEFT JOIN membership_plans mp ON mp.id = ms.plan_id
      WHERE m.archived_at IS NULL
      ORDER BY CASE
        WHEN ms.lifecycle = 'active' AND ms.start_date <= ? AND ms.end_date >= ? THEN 0
        WHEN ms.lifecycle = 'active' AND ms.end_date < ? THEN 1
        WHEN ms.lifecycle = 'active' AND ms.start_date > ? THEN 2
        WHEN ms.id IS NULL THEN 4
        ELSE 3 END,
        CASE WHEN ms.lifecycle = 'active' THEN ms.end_date END ASC,
        m.created_at DESC
      LIMIT 20
    `).all(today, today, today, today, today, today, today, today) as Array<{
      memberId: string; memberNo: string; fullName: string; membershipNo: string | null;
      startDate: string | null; endDate: string | null; lifecycle: string | null;
      planName: string | null; planNameEn: string | null; daysRemaining: number | null;
    }>;
    return rows.map((row) => {
      const lifecycle = row.lifecycle;
      const membershipStatus: DashboardMemberRowDto['membershipStatus'] = !lifecycle
        ? 'none'
        : lifecycle === 'active'
          ? row.startDate && row.startDate > today
            ? 'upcoming'
            : row.endDate && row.endDate < today ? 'expired' : 'active'
          : lifecycle === 'cancelled' || lifecycle === 'suspended' || lifecycle === 'completed' ? lifecycle : 'none';
      return {
        memberId: row.memberId, memberNo: row.memberNo, fullName: row.fullName,
        planName: row.planName, planNameEn: row.planNameEn, membershipNo: row.membershipNo,
        startDate: row.startDate, endDate: row.endDate,
        daysRemaining: lifecycle === 'active' && membershipStatus !== 'upcoming' ? row.daysRemaining : null,
        membershipStatus,
      };
    });
  }

  getSummary(range: DashboardRange, includeMemberRoster = false): DashboardSummaryDto {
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
      memberRoster: includeMemberRoster ? this.getMemberRoster(today) : [],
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
