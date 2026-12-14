import type { AttendancePolicy } from '../../shared/settings/policies';
import { compareYmd, diffDaysYmd, isTimeInWindow } from '../dates/gym-date';
import { deriveMembershipStatus, type MembershipStateInput } from '../memberships/engine';

export type EntryDenyCode =
  | 'MEMBER_NOT_FOUND'
  | 'INVALID_BARCODE'
  | 'MEMBER_ARCHIVED'
  | 'BLACKLISTED'
  | 'NO_MEMBERSHIP'
  | 'PENDING_START'
  | 'EXPIRED'
  | 'FROZEN'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'NO_VISITS_LEFT'
  | 'OUTSIDE_ALLOWED_DAYS'
  | 'OUTSIDE_ALLOWED_HOURS'
  | 'ALREADY_INSIDE'
  | 'DUPLICATE_SCAN'
  | 'DEBT_BLOCK'
  | 'MANUAL_NOT_ALLOWED';

export interface EntryDenial {
  allowed: false;
  reasonCode: EntryDenyCode;
  messageAr: string;
  messageEn: string;
}

export interface EntryAllowance {
  allowed: true;
  consumeVisit: boolean;
  viaGracePeriod: boolean;
  warnings: string[];
}

export type EntryDecision = EntryAllowance | EntryDenial;

export interface EntryEvaluationInput {
  member?: {
    id: string;
    archivedAt?: string | null;
    status: 'active' | 'inactive' | 'vip' | 'blacklisted';
  } | null;
  membership?: (MembershipStateInput & { id: string }) | null;
  plan?: {
    gracePeriodDays: number;
    allowedDays?: readonly number[] | null;
    allowedStartTime?: string | null;
    allowedEndTime?: string | null;
  } | null;
  hasActiveFreeze?: boolean;
  timeBound?: boolean;
  openAttendanceId?: string | null;
  lastScanIso?: string | null;
  overdueDebtMinor?: number;
  nowIso: string;
  todayYmd: string;
  weekday: number;
  hm: string;
  policy: AttendancePolicy;
  isManual?: boolean;
  canManual?: boolean;
}

const DENY_TEXT: Record<EntryDenyCode, { ar: string; en: string }> = {
  MEMBER_NOT_FOUND: { ar: 'لم يتم العثور على العضو بهذا الرقم أو الرمز.', en: 'No member matches this number or code.' },
  INVALID_BARCODE: { ar: 'الباركود غير صالح أو ملغى أو تم استبداله.', en: 'Barcode is invalid, cancelled, or replaced.' },
  MEMBER_ARCHIVED: { ar: 'ملف العضو مؤرشف؛ يجب استعادته قبل تسجيل الدخول.', en: 'Member is archived; restore the profile before check-in.' },
  BLACKLISTED: { ar: 'العضو موقوف إداريًا (قائمة الحظر). راجع الإدارة.', en: 'Member is blacklisted. Contact management.' },
  NO_MEMBERSHIP: { ar: 'لا يوجد اشتراك صالح لهذا العضو.', en: 'Member has no valid membership.' },
  PENDING_START: { ar: 'الاشتراك لم يبدأ بعد بتاريخ اليوم.', en: 'Membership has not started yet.' },
  EXPIRED: { ar: 'انتهت صلاحية الاشتراك.', en: 'Membership has expired.' },
  FROZEN: { ar: 'الاشتراك مجمّد حاليًا.', en: 'Membership is currently frozen.' },
  SUSPENDED: { ar: 'الاشتراك موقوف إداريًا.', en: 'Membership is suspended.' },
  CANCELLED: { ar: 'الاشتراك ملغى.', en: 'Membership is cancelled.' },
  NO_VISITS_LEFT: { ar: 'استُهلك عدد زيارات الباقة بالكامل.', en: 'All visits in this package have been used.' },
  OUTSIDE_ALLOWED_DAYS: { ar: 'اليوم الحالي خارج الأيام المسموح بها في الباقة.', en: 'Today is outside the allowed days for this plan.' },
  OUTSIDE_ALLOWED_HOURS: { ar: 'الوقت الحالي خارج ساعات الدخول المسموح بها للباقة.', en: 'Current time is outside the plan access hours.' },
  ALREADY_INSIDE: { ar: 'العضو مسجّل دخول بالفعل ولم يُسجَّل خروجه.', en: 'Member is already checked in and has not checked out.' },
  DUPLICATE_SCAN: { ar: 'تم تسجيل المسح للتو؛ انتظر قليلًا لتجنب التكرار غير المقصود.', en: 'Duplicate scan within the protection window.' },
  DEBT_BLOCK: { ar: 'توجد مديونية متأخرة تتجاوز الحد المسموح لدخول الجيم.', en: 'Overdue balance exceeds the access threshold.' },
  MANUAL_NOT_ALLOWED: { ar: 'التسجيل اليدوي يتطلب صلاحية خاصة أو معطل.', en: 'Manual check-in is disabled or requires permission.' },
};

function deny(code: EntryDenyCode): EntryDenial {
  const text = DENY_TEXT[code];
  return { allowed: false, reasonCode: code, messageAr: text.ar, messageEn: text.en };
}

export function evaluateEntry(input: EntryEvaluationInput): EntryDecision {
  const p = input.policy;
  if (input.isManual && (!p.allowManualWithPermission || !input.canManual)) return deny('MANUAL_NOT_ALLOWED');
  const member = input.member;
  if (!member) return deny('MEMBER_NOT_FOUND');
  if (member.archivedAt) return deny('MEMBER_ARCHIVED');
  if (p.blockBlacklisted && member.status === 'blacklisted') return deny('BLACKLISTED');
  if (input.openAttendanceId) return deny('ALREADY_INSIDE');

  if (input.lastScanIso && p.duplicateScanWindowSec > 0) {
    const elapsedMs = new Date(input.nowIso).getTime() - new Date(input.lastScanIso).getTime();
    if (elapsedMs >= 0 && elapsedMs < p.duplicateScanWindowSec * 1000) return deny('DUPLICATE_SCAN');
  }

  const ms = input.membership;
  const plan = input.plan;
  if (!ms || !plan) return deny('NO_MEMBERSHIP');

  if (ms.lifecycle === 'cancelled') return deny('CANCELLED');
  if (ms.lifecycle === 'suspended') return deny('SUSPENDED');
  if (compareYmd(input.todayYmd, ms.startDate) < 0) return deny('PENDING_START');
  if (input.hasActiveFreeze) return deny('FROZEN');

  const timeBound = input.timeBound ?? true;
  let viaGracePeriod = false;
  if (timeBound && compareYmd(input.todayYmd, ms.endDate) > 0) {
    const daysPastEnd = diffDaysYmd(ms.endDate, input.todayYmd);
    const inGrace = p.useGracePeriod && plan.gracePeriodDays > 0 && daysPastEnd <= plan.gracePeriodDays;
    if (!inGrace && p.blockExpired) return deny('EXPIRED');
    if (inGrace) viaGracePeriod = true;
  }

  const visitsLimited = ms.totalVisits != null;
  if (visitsLimited && ms.usedVisits >= ms.totalVisits! && p.blockWhenNoVisits) return deny('NO_VISITS_LEFT');

  const status = deriveMembershipStatus(ms, {
    todayYmd: input.todayYmd,
    expiringSoonDays: 0,
    hasActiveFreeze: input.hasActiveFreeze,
    timeBound,
  });
  if (status === 'expired' && visitsLimited && ms.usedVisits >= ms.totalVisits! && p.blockWhenNoVisits) return deny('NO_VISITS_LEFT');

  if (p.blockOutsidePlanDays && plan.allowedDays && plan.allowedDays.length > 0 && !plan.allowedDays.includes(input.weekday)) {
    return deny('OUTSIDE_ALLOWED_DAYS');
  }
  if (p.blockOutsidePlanHours && !isTimeInWindow(input.hm, plan.allowedStartTime, plan.allowedEndTime)) {
    return deny('OUTSIDE_ALLOWED_HOURS');
  }

  if (
    p.blockOverdueDebt &&
    (input.overdueDebtMinor ?? 0) > p.overdueDebtThresholdMinor &&
    (input.overdueDebtMinor ?? 0) > 0
  ) {
    return deny('DEBT_BLOCK');
  }

  const warnings: string[] = [];
  if (viaGracePeriod) warnings.push('GRACE_PERIOD');
  if (timeBound && diffDaysYmd(input.todayYmd, ms.endDate) <= 3 && diffDaysYmd(input.todayYmd, ms.endDate) >= 0) {
    warnings.push('EXPIRING_SOON');
  }
  return {
    allowed: true,
    consumeVisit: visitsLimited && !viaGracePeriod,
    viaGracePeriod,
    warnings,
  };
}
