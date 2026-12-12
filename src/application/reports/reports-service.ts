import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission } from '../../security/rbac';
import { attendance, members, memberships, membershipPlans } from '../../db/schema';
import { AppError } from '../../shared/errors';
import type { ReportsOverviewDto } from '../../shared/ipc/contracts';

export class ReportsService {
  constructor(private readonly runtime: ServiceRuntime) {}

  overview(actor: Actor, range: { fromDate: string; toDate: string }): ReportsOverviewDto {
    requirePermission(actor, 'reports:view'); this.runtime.assertModuleEnabled('reports');
    if (range.fromDate > range.toDate) throw new AppError('VALIDATION_ERROR', 'End date must not precede start date.');
    const db = this.runtime.db.orm; const today = this.runtime.today();
    const day7 = new Date(`${today}T00:00:00Z`); day7.setUTCDate(day7.getUTCDate() + 7);
    const day30 = new Date(`${today}T00:00:00Z`); day30.setUTCDate(day30.getUTCDate() + 30);
    const until7 = day7.toISOString().slice(0, 10); const until30 = day30.toISOString().slice(0, 10);
    const counts = db.select({
      members: sql<number>`(select count(*) from ${members} where ${members.archivedAt} is null)`,
      activeMembers: sql<number>`(select count(*) from ${members} where ${members.archivedAt} is null and ${members.status} in ('active','vip'))`,
      activeMemberships: sql<number>`(select count(*) from ${memberships} where ${memberships.lifecycle}='active' and ${memberships.startDate}<=${today} and ${memberships.endDate}>=${today})`,
      expired: sql<number>`(select count(*) from ${memberships} where ${memberships.lifecycle}='active' and ${memberships.endDate}<${today})`,
      expiring7: sql<number>`(select count(*) from ${memberships} where ${memberships.lifecycle}='active' and ${memberships.endDate} between ${today} and ${until7})`,
      expiring30: sql<number>`(select count(*) from ${memberships} where ${memberships.lifecycle}='active' and ${memberships.endDate} between ${today} and ${until30})`,
      attendance: sql<number>`(select count(*) from ${attendance} where ${attendance.businessDate} between ${range.fromDate} and ${range.toDate})`,
      receivable: sql<number>`(select coalesce(sum(max(total_minor-paid_minor,0)),0) from invoices where direction='receivable' and status in ('posted','partially_paid'))`,
    }).from(members).get();
    const collected = this.runtime.db.raw.prepare("SELECT coalesce(sum(amount_minor),0) AS total FROM payments WHERE direction='in' AND status='posted' AND business_date BETWEEN ? AND ?").get(range.fromDate, range.toDate) as { total: number };
    const recentMembers = db.select({ id: members.id, memberNo: members.memberNo, fullName: members.fullName, joinDate: members.joinDate })
      .from(members).where(and(sql`${members.archivedAt} is null`, gte(members.joinDate, range.fromDate), lte(members.joinDate, range.toDate)))
      .orderBy(desc(members.joinDate), desc(members.createdAt)).limit(10).all();
    const expiryAlerts = db.select({ membershipNo: memberships.membershipNo, memberName: members.fullName, memberNo: members.memberNo,
      planName: membershipPlans.name, endDate: memberships.endDate, paidMinor: memberships.paidAmountMinor, totalMinor: memberships.totalAmountMinor })
      .from(memberships).innerJoin(members, eq(memberships.memberId, members.id)).innerJoin(membershipPlans, eq(memberships.planId, membershipPlans.id))
      .where(and(eq(memberships.lifecycle, 'active'), gte(memberships.endDate, today), lte(memberships.endDate, until30)))
      .orderBy(memberships.endDate).limit(100).all();
    const recentRenewals = db.select({ membershipNo: memberships.membershipNo, memberName: members.fullName, planName: membershipPlans.name, startDate: memberships.startDate, endDate: memberships.endDate })
      .from(memberships).innerJoin(members, eq(memberships.memberId, members.id)).innerJoin(membershipPlans, eq(memberships.planId, membershipPlans.id))
      .where(and(eq(memberships.operation, 'renewal'), gte(memberships.createdAt, `${range.fromDate}T00:00:00.000Z`), lte(memberships.createdAt, `${range.toDate}T23:59:59.999Z`)))
      .orderBy(desc(memberships.createdAt)).limit(10).all();
    return { range: { fromDate: range.fromDate, toDate: range.toDate, today }, summary: {
      totalMembers: counts?.members ?? 0, activeMembers: counts?.activeMembers ?? 0, activeMemberships: counts?.activeMemberships ?? 0,
      expiredMemberships: counts?.expired ?? 0, expiringIn7Days: counts?.expiring7 ?? 0, expiringIn30Days: counts?.expiring30 ?? 0,
      attendanceCount: counts?.attendance ?? 0, collectedMinor: Number(collected.total ?? 0), outstandingMinor: counts?.receivable ?? 0,
    }, recentMembers, recentRenewals, expiryAlerts };
  }
}
