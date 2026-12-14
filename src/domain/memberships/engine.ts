import { AppError } from '../../shared/errors';
import type { FreezePolicy, MembershipPolicy, RefundPolicy } from '../../shared/settings/policies';
import {
  addDaysYmd,
  assertYmd,
  compareYmd,
  daysTermEndYmd,
  diffDaysYmd,
  maxYmd,
  monthTermEndYmd,
} from '../dates/gym-date';
import { assertMinorInt, mulBps, ratioOf } from '../money/minor';

export type MembershipStatus =
  | 'pending'
  | 'active'
  | 'frozen'
  | 'expiring_soon'
  | 'expired'
  | 'cancelled'
  | 'suspended';

export const MEMBERSHIP_STATUS_LABELS: Record<MembershipStatus, { ar: string; en: string; token: string }> = {
  pending: { ar: 'لم يبدأ بعد', en: 'Pending', token: 'sub-pending' },
  active: { ar: 'نشط', en: 'Active', token: 'sub-active' },
  frozen: { ar: 'مجمّد', en: 'Frozen', token: 'sub-frozen' },
  expiring_soon: { ar: 'قارب على الانتهاء', en: 'Expiring Soon', token: 'sub-expiring' },
  expired: { ar: 'منتهي', en: 'Expired', token: 'sub-expired' },
  cancelled: { ar: 'ملغى', en: 'Cancelled', token: 'sub-cancelled' },
  suspended: { ar: 'موقوف', en: 'Suspended', token: 'sub-suspended' },
};

export interface PlanTermInput {
  kind: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual' | 'visits' | 'custom';
  durationDays?: number | null;
  durationMonths?: number | null;
  visitCount?: number | null;
}

export interface MembershipStateInput {
  lifecycle: 'active' | 'cancelled' | 'suspended' | 'completed';
  startDate: string;
  endDate: string;
  totalVisits?: number | null;
  usedVisits: number;
}

/**
 * Inclusive end date: a 1-day plan starting 2026-12-10 ends 2026-12-10;
 * a 1-month plan starting 2026-01-15 ends 2026-02-14 (clamped at month end for Jan 31).
 * Visits-only plans without a duration use startDate as base date and do not expire by time.
 */
export function computeTermEnd(startYmd: string, plan: PlanTermInput): { endDate: string; timeBound: boolean } {
  assertYmd(startYmd, 'startDate');
  if (plan.durationMonths && plan.durationMonths > 0) {
    return { endDate: monthTermEndYmd(startYmd, plan.durationMonths), timeBound: true };
  }
  if (plan.durationDays && plan.durationDays > 0) {
    return { endDate: daysTermEndYmd(startYmd, plan.durationDays), timeBound: true };
  }
  const presetDays: Partial<Record<PlanTermInput['kind'], number>> = {
    daily: 1,
    weekly: 7,
  };
  const presetMonths: Partial<Record<PlanTermInput['kind'], number>> = {
    monthly: 1,
    quarterly: 3,
    semiannual: 6,
    annual: 12,
  };
  const pd = presetDays[plan.kind];
  if (pd) return { endDate: daysTermEndYmd(startYmd, pd), timeBound: true };
  const pm = presetMonths[plan.kind];
  if (pm) return { endDate: monthTermEndYmd(startYmd, pm), timeBound: true };
  if (plan.kind === 'visits' && plan.visitCount && plan.visitCount > 0) {
    return { endDate: startYmd, timeBound: false };
  }
  throw new AppError('VALIDATION_ERROR', 'Plan must define a positive duration in days/months or a visit count.', {
    fields: [{ path: 'plan', message: 'Missing duration or visits' }],
  });
}

export interface ActiveMembershipWindow {
  id: string;
  startDate: string;
  endDate: string;
  lifecycle: MembershipStateInput['lifecycle'];
  totalVisits?: number | null;
  usedVisits: number;
  timeBound?: boolean;
}

export interface StartDateDecision {
  startDate: string;
  endDate: string;
  queuedAfterMembershipId?: string;
  timeBound: boolean;
}

export function decideStartDate(input: {
  todayYmd: string;
  requestedStartYmd?: string | null;
  operation: 'new' | 'renewal' | 'upgrade' | 'downgrade';
  plan: PlanTermInput;
  policy: MembershipPolicy;
  existing: readonly ActiveMembershipWindow[];
}): StartDateDecision {
  const today = assertYmd(input.todayYmd, 'today');
  const live = input.existing.filter((m) => {
    if (m.lifecycle !== 'active') return false;
    const visitsLeft = m.totalVisits == null || m.usedVisits < m.totalVisits;
    const notEnded = m.timeBound === false || compareYmd(m.endDate, today) >= 0;
    return visitsLeft && notEnded;
  });
  const requested = input.requestedStartYmd ? assertYmd(input.requestedStartYmd, 'startDate') : undefined;

  if (requested && compareYmd(requested, today) > 0) {
    if (!input.policy.allowFutureStart || diffDaysYmd(today, requested) > input.policy.maxFutureStartDays) {
      throw new AppError('BUSINESS_RULE_VIOLATION', `Future start date exceeds the allowed ${input.policy.maxFutureStartDays}-day window.`);
    }
  }

  let start = requested ?? today;
  let queuedAfterMembershipId: string | undefined;

  if (live.length > 0 && input.operation !== 'upgrade' && input.operation !== 'downgrade') {
    const overlaps = (s: string, e: string) =>
      live.some((m) => {
        const mEnd = m.timeBound === false ? '9999-12-31' : m.endDate;
        return compareYmd(s, mEnd) <= 0 && compareYmd(m.startDate, e) <= 0;
      });
    if (input.policy.overlapMode === 'block_overlap') {
      const probe = computeTermEnd(start, input.plan);
      if (overlaps(start, probe.endDate)) {
        throw new AppError('STATE_CONFLICT', 'An active membership already overlaps this period.', {
          messageKey: 'errors.membershipOverlap',
        });
      }
    } else if (input.policy.overlapMode === 'queue_after_active') {
      const timeBoundLive = live.filter((m) => m.timeBound !== false);
      if (timeBoundLive.length > 0) {
        const latest = [...timeBoundLive].sort((a, b) => compareYmd(a.endDate, b.endDate)).at(-1)!;
        const candidate = compareYmd(latest.endDate, start) >= 0 ? addDaysYmd(latest.endDate, 1) : start;
        if (compareYmd(candidate, start) > 0) {
          start = candidate;
          queuedAfterMembershipId = latest.id;
        }
      } else {
        throw new AppError(
          'STATE_CONFLICT',
          'An open-ended visits-only membership is still active; consume its visits or close it before queueing a time-bound plan.',
          { messageKey: 'errors.openVisitsMembershipActive' },
        );
      }
    }
  }

  const term = computeTermEnd(start, input.plan);
  return {
    startDate: start,
    endDate: term.endDate,
    ...(queuedAfterMembershipId ? { queuedAfterMembershipId } : {}),
    timeBound: term.timeBound,
  };
}

export function deriveMembershipStatus(
  ms: MembershipStateInput,
  opts: { todayYmd: string; expiringSoonDays: number; hasActiveFreeze?: boolean; timeBound?: boolean },
): MembershipStatus {
  const today = assertYmd(opts.todayYmd, 'today');
  if (ms.lifecycle === 'cancelled') return 'cancelled';
  if (ms.lifecycle === 'suspended') return 'suspended';
  if (ms.lifecycle === 'completed') return 'expired';
  const visitsExhausted = ms.totalVisits != null && ms.usedVisits >= ms.totalVisits;
  if (visitsExhausted) return 'expired';
  const timeBound = opts.timeBound ?? true;
  if (timeBound && compareYmd(today, ms.endDate) > 0) return 'expired';
  if (compareYmd(today, ms.startDate) < 0) return 'pending';
  if (opts.hasActiveFreeze) return 'frozen';
  if (timeBound) {
    const daysLeft = diffDaysYmd(today, ms.endDate);
    if (daysLeft <= opts.expiringSoonDays) return 'expiring_soon';
  }
  return 'active';
}

export interface MembershipPricingInput {
  listPriceMinor: number;
  discountMinor?: number;
  feeMinor?: number;
  creditMinor?: number;
  taxRateBps?: number;
  pricesIncludeTax?: boolean;
}

export interface MembershipPricingResult {
  listPriceMinor: number;
  discountMinor: number;
  feeMinor: number;
  creditMinor: number;
  netAmountMinor: number;
  taxMinor: number;
  totalAmountMinor: number;
}

export function calculateMembershipPricing(input: MembershipPricingInput): MembershipPricingResult {
  const list = assertMinorInt(input.listPriceMinor, 'listPriceMinor');
  const discount = assertMinorInt(input.discountMinor ?? 0, 'discountMinor');
  const fee = assertMinorInt(input.feeMinor ?? 0, 'feeMinor');
  const credit = assertMinorInt(input.creditMinor ?? 0, 'creditMinor');
  const bps = input.taxRateBps ?? 0;
  if ([list, discount, fee, credit].some((v) => v < 0)) throw new AppError('VALIDATION_ERROR', 'Pricing values cannot be negative.');
  if (discount > list + fee) throw new AppError('VALIDATION_ERROR', 'Discount cannot exceed price plus fees.');
  const afterDiscount = list + fee - discount;
  const net = Math.max(0, afterDiscount - credit);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new AppError('VALIDATION_ERROR', 'Invalid tax rate.');
  const tax = input.pricesIncludeTax && bps > 0 ? net - Math.round((net * 10_000) / (10_000 + bps)) : mulBps(net, bps);
  const total = input.pricesIncludeTax ? net : net + tax;
  return {
    listPriceMinor: list,
    discountMinor: discount,
    feeMinor: fee,
    creditMinor: Math.min(credit, afterDiscount),
    netAmountMinor: net,
    taxMinor: tax,
    totalAmountMinor: total,
  };
}

export interface UpgradeCreditInput {
  totalPaidMinor: number;
  alreadyRefundedMinor: number;
  startDate: string;
  endDate: string;
  todayYmd: string;
  totalVisits?: number | null;
  usedVisits?: number;
}

export function computeUpgradeCredit(input: UpgradeCreditInput): { creditMinor: number; basis: string; totalDays: number; remainingDays: number } {
  const netPaid = Math.max(0, assertMinorInt(input.totalPaidMinor) - assertMinorInt(input.alreadyRefundedMinor));
  if (compareYmd(input.todayYmd, input.startDate) < 0) {
    const totalDays = Math.max(1, diffDaysYmd(input.startDate, input.endDate) + 1);
    return { creditMinor: netPaid, basis: 'not_started_full_net_paid', totalDays, remainingDays: totalDays };
  }
  const totalDays = Math.max(1, diffDaysYmd(input.startDate, input.endDate) + 1);
  const remainingDays = Math.max(0, diffDaysYmd(input.todayYmd, input.endDate) + 1);
  let credit = ratioOf(netPaid, remainingDays, totalDays);
  let basis = 'prorated_remaining_inclusive_days';
  if (input.totalVisits != null && input.totalVisits > 0 && input.totalVisits > (input.usedVisits ?? 0)) {
    const byVisits = ratioOf(netPaid, input.totalVisits - (input.usedVisits ?? 0), input.totalVisits);
    if (byVisits < credit) {
      credit = byVisits;
      basis = 'min_of_remaining_days_and_visits';
    }
  }
  return { creditMinor: credit, basis, totalDays, remainingDays };
}

export interface FreezeCheckInput {
  requestedDays: number;
  membershipStartYmd: string;
  membershipEndYmd: string;
  todayYmd: string;
  frozenDaysUsedThisTerm: number;
  freezesUsedThisTerm: number;
  frozenDaysThisCalendarYear: number;
  planMaxFreezeDays: number;
  planMaxFreezesPerTerm: number;
  planMinFreezeDays: number;
  policy: FreezePolicy;
  actorCanApprove: boolean;
}

export function validateFreezeRequest(input: FreezeCheckInput): { days: number; newEndDate: string; requiresApproval: boolean } {
  const minDays = Math.max(1, input.planMinFreezeDays, input.policy.minDays);
  const maxDays = Math.min(input.planMaxFreezeDays, input.policy.maxDaysPerFreeze);
  const days = input.requestedDays;
  if (!Number.isInteger(days) || days < minDays) {
    throw new AppError('BUSINESS_RULE_VIOLATION', `Freeze must be at least ${minDays} day(s).`);
  }
  if (maxDays <= 0 || days > maxDays) {
    throw new AppError('BUSINESS_RULE_VIOLATION', `Freeze cannot exceed ${maxDays} day(s) per freeze for this plan/policy.`);
  }
  if (input.planMaxFreezesPerTerm > 0 && input.freezesUsedThisTerm >= input.planMaxFreezesPerTerm) {
    throw new AppError('BUSINESS_RULE_VIOLATION', `Plan allows at most ${input.planMaxFreezesPerTerm} freeze(s) per term.`);
  }
  if (input.planMaxFreezeDays > 0 && input.frozenDaysUsedThisTerm + days > input.planMaxFreezeDays) {
    throw new AppError('BUSINESS_RULE_VIOLATION', `Total freeze days would exceed plan limit (${input.planMaxFreezeDays}).`);
  }
  if (input.frozenDaysThisCalendarYear + days > input.policy.maxDaysPerYear) {
    throw new AppError('BUSINESS_RULE_VIOLATION', `Total freeze days would exceed yearly limit (${input.policy.maxDaysPerYear}).`);
  }
  if (compareYmd(input.todayYmd, input.membershipStartYmd) < 0) {
    throw new AppError('BUSINESS_RULE_VIOLATION', 'A membership that has not started cannot be frozen; change its start date instead.');
  }
  const remaining = diffDaysYmd(input.todayYmd, input.membershipEndYmd) + 1;
  if (remaining <= 0) throw new AppError('STATE_CONFLICT', 'Expired membership cannot be frozen.');
  const effectiveDays = Math.min(days, Math.max(1, remaining));
  const requiresApproval = days > input.policy.requiresApprovalAboveDays && !input.actorCanApprove;
  if (requiresApproval) {
    throw new AppError('APPROVAL_REQUIRED', `Freezing more than ${input.policy.requiresApprovalAboveDays} days requires membership approval permission.`);
  }
  return { days: effectiveDays, newEndDate: addDaysYmd(input.membershipEndYmd, effectiveDays), requiresApproval: false };
}

export interface RefundQuoteInput {
  membership: {
    startDate: string;
    endDate: string;
    totalAmountMinor: number;
    paidAmountMinor: number;
    refundedMinor: number;
    totalVisits?: number | null;
    usedVisits: number;
    createdAt: string;
    lifecycle: MembershipStateInput['lifecycle'];
  };
  policy: RefundPolicy;
  todayYmd: string;
}

export interface RefundQuote {
  eligibleMinor: number;
  netPaidMinor: number;
  consumedMinor: number;
  feeMinor: number;
  reasonCode: string;
  explanationAr: string;
}

export function computeRefundQuote(input: RefundQuoteInput): RefundQuote {
  const m = input.membership;
  const p = input.policy;
  const netPaid = Math.max(0, m.paidAmountMinor - m.refundedMinor);
  const done = (eligible: number, consumed: number, fee: number, code: string, ar: string): RefundQuote => ({
    eligibleMinor: Math.max(0, Math.min(netPaid, eligible)),
    netPaidMinor: netPaid,
    consumedMinor: consumed,
    feeMinor: fee,
    reasonCode: code,
    explanationAr: ar,
  });
  if (netPaid <= 0) return done(0, 0, 0, 'NOTHING_TO_REFUND', 'لا توجد مدفوعات صافية قابلة للاسترداد.');
  if (p.method === 'no_refund') return done(0, netPaid, 0, 'POLICY_NO_REFUND', 'السياسة المعتمدة لا تسمح بالاسترداد.');
  if (m.lifecycle === 'cancelled') return done(0, netPaid, 0, 'ALREADY_CANCELLED', 'الاشتراك ملغى بالفعل.');
  const daysSinceStart = diffDaysYmd(m.startDate, input.todayYmd);
  if (compareYmd(input.todayYmd, m.startDate) < 0 || (daysSinceStart <= p.fullRefundWithinDays && m.usedVisits === 0)) {
    return done(netPaid, 0, 0, 'FULL_WITHIN_GRACE_OR_NOT_STARTED', 'استرداد كامل لعدم بدء الاستخدام أو لوقوعه خلال مهلة الاسترداد الكامل.');
  }
  if (p.method === 'full_if_unused') {
    if (m.usedVisits > 0 || daysSinceStart > p.fullRefundWithinDays) {
      return done(0, netPaid, 0, 'USED_BEYOND_GRACE', 'تم استخدام الاشتراك خارج مهلة الاسترداد الكامل.');
    }
    return done(netPaid, 0, 0, 'FULL_UNUSED', 'استرداد كامل لعدم الاستخدام.');
  }
  // Same inclusive-today convention as upgrade credit: full days before today are consumed;
  // today through endDate remain available unless visits have been consumed more heavily.
  const totalDays = Math.max(1, diffDaysYmd(m.startDate, m.endDate) + 1);
  const usedDays = Math.min(totalDays, Math.max(0, daysSinceStart));
  let remainingWeight = Math.max(0, totalDays - usedDays);
  let usedWeight = usedDays;
  if (p.countUsedVisits && m.totalVisits != null && m.totalVisits > 0 && m.usedVisits > 0) {
    const byVisitsUnconsumed = ratioOf(netPaid, Math.max(0, m.totalVisits - m.usedVisits), m.totalVisits);
    const byDaysUnconsumed = ratioOf(netPaid, remainingWeight, totalDays);
    if (byVisitsUnconsumed < byDaysUnconsumed) {
      const usedVisitsRatio = Math.min(totalDays, Math.round((m.usedVisits * totalDays) / m.totalVisits));
      usedWeight = usedVisitsRatio;
      remainingWeight = totalDays - usedWeight;
    }
  }
  const usedRatioBps = ratioOf(10_000, usedWeight, totalDays);
  if (usedRatioBps >= p.nonRefundableAfterUsedBps) {
    return done(0, netPaid, 0, 'DEPLETED_BEYOND_THRESHOLD', `تم استهلاك ${Math.floor(usedRatioBps / 100)}% من الاشتراك وتجاوز حد الاسترداد.`);
  }
  const unconsumed = ratioOf(netPaid, remainingWeight, totalDays);
  const consumed = netPaid - unconsumed;
  const fee = Math.min(unconsumed, mulBps(unconsumed, p.feeBps) + p.fixedFeeMinor);
  return done(unconsumed - fee, consumed, fee, 'PRORATED_NET_OF_FEE', 'يُحسب المتبقي بنسبة الأيام/الزيارات غير المستهلكة بعد خصم رسوم الإلغاء المعتمدة.');
}

export function resolveRenewalAnchor(
  current: ActiveMembershipWindow | undefined,
  todayYmd: string,
): string {
  if (!current || current.lifecycle !== 'active') return todayYmd;
  if (current.timeBound === false) return todayYmd;
  return compareYmd(current.endDate, todayYmd) >= 0 ? addDaysYmd(maxYmd(current.endDate, todayYmd), 1) : todayYmd;
}
