import { describe, expect, it } from 'vitest';
import { BUSINESS_RULES } from '../../src/shared/settings/policies';
import {
  calculateMembershipPricing,
  computeRefundQuote,
  computeTermEnd,
  computeUpgradeCredit,
  decideStartDate,
  deriveMembershipStatus,
  resolveRenewalAnchor,
  validateFreezeRequest,
} from '../../src/domain/memberships/engine';
import { evaluateEntry, type EntryEvaluationInput } from '../../src/domain/attendance/policy';

const msPolicy = BUSINESS_RULES['membership.general'].defaultValue;
const freezePolicy = BUSINESS_RULES['membership.freeze'].defaultValue;
const refundPolicy = BUSINESS_RULES['membership.refund'].defaultValue;
const attPolicy = BUSINESS_RULES['attendance.access'].defaultValue;

describe('Domain memberships — dates, overlap, status, pricing, upgrade, freeze, refund', () => {
  it('computes inclusive term ends across plan kinds', () => {
    expect(computeTermEnd('2026-12-10', { kind: 'daily', durationDays: 1 })).toEqual({ endDate: '2026-12-10', timeBound: true });
    expect(computeTermEnd('2026-12-10', { kind: 'monthly', durationMonths: 1 })).toEqual({ endDate: '2027-01-09', timeBound: true });
    expect(computeTermEnd('2026-01-01', { kind: 'quarterly', durationMonths: 3 })).toEqual({ endDate: '2026-03-31', timeBound: true });
    expect(computeTermEnd('2026-12-10', { kind: 'visits', visitCount: 12 })).toEqual({ endDate: '2026-12-10', timeBound: false });
  });

  it('queues renewal after active membership end, blocks overlap when configured, and anchors renewals', () => {
    const existing = [{ id: 'old', startDate: '2026-12-01', endDate: '2026-12-30', lifecycle: 'active' as const, usedVisits: 0 }];
    const queued = decideStartDate({
      todayYmd: '2026-12-09', operation: 'renewal',
      plan: { kind: 'monthly', durationMonths: 1 }, policy: msPolicy, existing,
    });
    expect(queued.startDate).toBe('2026-12-31');
    expect(queued.endDate).toBe('2027-01-30');
    expect(queued.queuedAfterMembershipId).toBe('old');
    expect(resolveRenewalAnchor(existing[0], '2026-12-09')).toBe('2026-12-31');
    expect(resolveRenewalAnchor(existing[0], '2027-01-05')).toBe('2027-01-05');

    expect(() =>
      decideStartDate({
        todayYmd: '2026-12-09', operation: 'new', plan: { kind: 'monthly', durationMonths: 1 },
        policy: { ...msPolicy, overlapMode: 'block_overlap' }, existing,
      }),
    ).toThrow(/overlaps/i);
  });

  it('derives all seven subscription statuses consistently', () => {
    const base = { lifecycle: 'active' as const, startDate: '2026-12-01', endDate: '2026-12-31', usedVisits: 0 };
    const st = (today: string, extra: Partial<Parameters<typeof deriveMembershipStatus>[1]> = {}, m = base) =>
      deriveMembershipStatus(m, { todayYmd: today, expiringSoonDays: 7, ...extra });
    expect(st('2026-11-30')).toBe('pending');
    expect(st('2026-12-10')).toBe('active');
    expect(st('2026-12-10', { hasActiveFreeze: true })).toBe('frozen');
    expect(st('2026-12-26')).toBe('expiring_soon');
    expect(st('2027-01-01')).toBe('expired');
    expect(st('2026-12-10', {}, { ...base, lifecycle: 'cancelled' })).toBe('cancelled');
    expect(st('2026-12-10', {}, { ...base, lifecycle: 'suspended' })).toBe('suspended');
    expect(st('2026-12-10', {}, { ...base, totalVisits: 10, usedVisits: 10 })).toBe('expired');
  });

  it('prices subscriptions with discount, fee, upgrade credit and tax', () => {
    expect(
      calculateMembershipPricing({ listPriceMinor: 100_000, discountMinor: 10_000, feeMinor: 5_000, creditMinor: 20_000, taxRateBps: 1400 }),
    ).toEqual({
      listPriceMinor: 100_000, discountMinor: 10_000, feeMinor: 5_000, creditMinor: 20_000,
      netAmountMinor: 75_000, taxMinor: 10_500, totalAmountMinor: 85_500,
    });
    expect(() => calculateMembershipPricing({ listPriceMinor: 1000, discountMinor: 1001 })).toThrow(/cannot exceed/);
    expect(calculateMembershipPricing({ listPriceMinor: 1000, creditMinor: 5000 }).totalAmountMinor).toBe(0);
  });

  it('computes conservative upgrade credit (min of remaining days and visits) and full credit before start', () => {
    const credit = computeUpgradeCredit({
      totalPaidMinor: 90_000, alreadyRefundedMinor: 0,
      startDate: '2026-12-01', endDate: '2026-12-30', todayYmd: '2026-12-16',
    });
    expect(credit.totalDays).toBe(30);
    expect(credit.remainingDays).toBe(15);
    expect(credit.creditMinor).toBe(45_000);
    const visitsCap = computeUpgradeCredit({
      totalPaidMinor: 90_000, alreadyRefundedMinor: 0,
      startDate: '2026-12-01', endDate: '2026-12-30', todayYmd: '2026-12-16',
      totalVisits: 30, usedVisits: 25,
    });
    expect(visitsCap.creditMinor).toBe(15_000);
    expect(visitsCap.basis).toBe('min_of_remaining_days_and_visits');
    expect(
      computeUpgradeCredit({ totalPaidMinor: 50_000, alreadyRefundedMinor: 5_000, startDate: '2026-12-20', endDate: '2027-01-19', todayYmd: '2026-12-09' }).creditMinor,
    ).toBe(45_000);
  });

  it('enforces freeze limits, extends end date by inclusive frozen days, and requires approval above threshold', () => {
    const res = validateFreezeRequest({
      requestedDays: 10, membershipStartYmd: '2026-12-01', membershipEndYmd: '2026-12-31', todayYmd: '2026-12-10',
      frozenDaysUsedThisTerm: 0, freezesUsedThisTerm: 0, frozenDaysThisCalendarYear: 0,
      planMaxFreezeDays: 30, planMaxFreezesPerTerm: 2, planMinFreezeDays: 3, policy: freezePolicy, actorCanApprove: false,
    });
    expect(res.newEndDate).toBe('2027-01-10');
    expect(() =>
      validateFreezeRequest({
        requestedDays: 20, membershipStartYmd: '2026-12-01', membershipEndYmd: '2026-12-31', todayYmd: '2026-12-10',
        frozenDaysUsedThisTerm: 0, freezesUsedThisTerm: 0, frozenDaysThisCalendarYear: 0,
        planMaxFreezeDays: 30, planMaxFreezesPerTerm: 2, planMinFreezeDays: 3, policy: freezePolicy, actorCanApprove: false,
      }),
    ).toThrowError(/requires membership approval/i);
    expect(() =>
      validateFreezeRequest({
        requestedDays: 25, membershipStartYmd: '2026-12-01', membershipEndYmd: '2026-12-31', todayYmd: '2026-12-10',
        frozenDaysUsedThisTerm: 10, freezesUsedThisTerm: 1, frozenDaysThisCalendarYear: 0,
        planMaxFreezeDays: 30, planMaxFreezesPerTerm: 2, planMinFreezeDays: 3, policy: freezePolicy, actorCanApprove: true,
      }),
    ).toThrow(/exceed plan limit/);
  });

  it('quotes full refund before start/within grace and prorated refund net of cancellation fee', () => {
    const base = {
      startDate: '2026-12-01', endDate: '2026-12-30', totalAmountMinor: 90_000, paidAmountMinor: 90_000,
      refundedMinor: 0, usedVisits: 0, createdAt: '2026-12-01T10:00:00Z', lifecycle: 'active' as const,
    };
    expect(computeRefundQuote({ membership: { ...base, startDate: '2026-12-20' }, policy: refundPolicy, todayYmd: '2026-12-09' }).eligibleMinor).toBe(90_000);
    expect(computeRefundQuote({ membership: base, policy: refundPolicy, todayYmd: '2026-12-02' }).eligibleMinor).toBe(90_000);
    const mid = computeRefundQuote({ membership: base, policy: refundPolicy, todayYmd: '2026-12-16' });
    // 15 remaining days of 30 = 45,000; 10% cancellation fee = 4,500 -> 40,500.
    expect(mid).toMatchObject({ netPaidMinor: 90_000, consumedMinor: 45_000, feeMinor: 4_500, eligibleMinor: 40_500 });
    const late = computeRefundQuote({ membership: base, policy: refundPolicy, todayYmd: '2026-12-28' });
    expect(late.eligibleMinor).toBe(0);
    expect(late.reasonCode).toBe('DEPLETED_BEYOND_THRESHOLD');
  });
});

describe('Domain attendance policy', () => {
  const base: EntryEvaluationInput = {
    member: { id: 'm1', status: 'active', archivedAt: null },
    membership: { id: 's1', lifecycle: 'active', startDate: '2026-12-01', endDate: '2026-12-31', totalVisits: null, usedVisits: 0 },
    plan: { gracePeriodDays: 0, allowedDays: [0, 1, 2, 3, 4, 6], allowedStartTime: '08:00', allowedEndTime: '23:00' },
    nowIso: '2026-12-10T10:00:00.000Z', todayYmd: '2026-12-10', weekday: 4, hm: '12:00', policy: attPolicy,
  };

  it('allows valid entry and consumes visits only for visit-count plans', () => {
    expect(evaluateEntry(base)).toMatchObject({ allowed: true, consumeVisit: false });
    const visits = evaluateEntry({
      ...base,
      membership: { ...base.membership!, totalVisits: 10, usedVisits: 9 },
    });
    expect(visits).toMatchObject({ allowed: true, consumeVisit: true });
  });

  it('rejects archived, blacklisted, already-inside, duplicate scan, missing/pending/frozen/expired, days, hours, visits and manual without permission', () => {
    const cases: Array<[Partial<EntryEvaluationInput>, string]> = [
      [{ member: null }, 'MEMBER_NOT_FOUND'],
      [{ member: { id: 'm1', status: 'active', archivedAt: '2026-12-01' } }, 'MEMBER_ARCHIVED'],
      [{ member: { id: 'm1', status: 'blacklisted' } }, 'BLACKLISTED'],
      [{ openAttendanceId: 'att-1' }, 'ALREADY_INSIDE'],
      [{ lastScanIso: '2026-12-10T09:59:40.000Z' }, 'DUPLICATE_SCAN'],
      [{ membership: null }, 'NO_MEMBERSHIP'],
      [{ membership: { ...base.membership!, startDate: '2026-12-20', endDate: '2027-01-19' } }, 'PENDING_START'],
      [{ hasActiveFreeze: true }, 'FROZEN'],
      [{ membership: { ...base.membership!, lifecycle: 'suspended' } }, 'SUSPENDED'],
      [{ membership: { ...base.membership!, lifecycle: 'cancelled' } }, 'CANCELLED'],
      [{ todayYmd: '2027-01-02' }, 'EXPIRED'],
      [{ membership: { ...base.membership!, totalVisits: 10, usedVisits: 10 } }, 'NO_VISITS_LEFT'],
      [{ weekday: 5 }, 'OUTSIDE_ALLOWED_DAYS'],
      [{ hm: '07:30' }, 'OUTSIDE_ALLOWED_HOURS'],
      [{ isManual: true, canManual: false }, 'MANUAL_NOT_ALLOWED'],
      [{ policy: { ...attPolicy, blockOverdueDebt: true }, overdueDebtMinor: 500_000 }, 'DEBT_BLOCK'],
    ];
    for (const [patch, code] of cases) {
      const d = evaluateEntry({ ...base, ...patch });
      expect(d.allowed, code).toBe(false);
      if (!d.allowed) expect(d.reasonCode).toBe(code);
    }
  });

  it('supports grace period entry with warning and no extra visit consumption after end date', () => {
    const d = evaluateEntry({
      ...base,
      todayYmd: '2027-01-02',
      membership: { ...base.membership!, totalVisits: 10, usedVisits: 5 },
      plan: { ...base.plan!, gracePeriodDays: 3 },
    });
    expect(d).toMatchObject({ allowed: true, viaGracePeriod: true, consumeVisit: false });
    expect(evaluateEntry({ ...base, todayYmd: '2027-01-05', plan: { ...base.plan!, gracePeriodDays: 3 } })).toMatchObject({
      allowed: false, reasonCode: 'EXPIRED',
    });
  });

  it('supports overnight access windows at reception', () => {
    expect(evaluateEntry({ ...base, hm: '23:30', plan: { ...base.plan!, allowedStartTime: '22:00', allowedEndTime: '02:00' } }).allowed).toBe(true);
    expect(evaluateEntry({ ...base, hm: '12:00', plan: { ...base.plan!, allowedStartTime: '22:00', allowedEndTime: '02:00' } })).toMatchObject({
      allowed: false, reasonCode: 'OUTSIDE_ALLOWED_HOURS',
    });
  });
});
