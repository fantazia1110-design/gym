import { z } from 'zod';
import { DEFAULT_BACKUP_RETENTION } from '../constants';

const bpsSchema = z.number().int().min(0).max(10_000);
const minorSchema = z.number().int().min(0).max(1_000_000_000_000);
const dateDaySchema = z.number().int().min(0).max(365);

export const membershipPolicySchema = z.object({
  overlapMode: z.enum(['queue_after_active', 'block_overlap', 'allow_parallel']),
  expiringSoonDays: z.number().int().min(1).max(60),
  allowFutureStart: z.boolean(),
  maxFutureStartDays: z.number().int().min(1).max(365),
  transferVisitsRequiresSameMember: z.boolean(),
});
export type MembershipPolicy = z.infer<typeof membershipPolicySchema>;

export const freezePolicySchema = z.object({
  minDays: z.number().int().min(1).max(90),
  maxDaysPerFreeze: z.number().int().min(1).max(180),
  maxDaysPerYear: z.number().int().min(0).max(365),
  requiresApprovalAboveDays: z.number().int().min(0).max(180),
  allowWhileOverdue: z.boolean(),
});
export type FreezePolicy = z.infer<typeof freezePolicySchema>;

export const discountPolicySchema = z.object({
  maxPercentBps: bpsSchema,
  maxAmountMinor: minorSchema,
  requiresApprovalAboveBps: bpsSchema,
  requiresApprovalAboveMinor: minorSchema,
  allowStacking: z.boolean(),
});
export type DiscountPolicy = z.infer<typeof discountPolicySchema>;

export const refundPolicySchema = z.object({
  method: z.enum(['prorated_remaining_days', 'full_if_unused', 'no_refund']),
  fullRefundWithinDays: dateDaySchema,
  feeBps: bpsSchema,
  fixedFeeMinor: minorSchema,
  nonRefundableAfterUsedBps: bpsSchema,
  countUsedVisits: z.boolean(),
  requireApproval: z.boolean(),
});
export type RefundPolicy = z.infer<typeof refundPolicySchema>;

export const attendancePolicySchema = z.object({
  blockExpired: z.boolean(),
  useGracePeriod: z.boolean(),
  blockOutsidePlanHours: z.boolean(),
  blockOutsidePlanDays: z.boolean(),
  blockWhenNoVisits: z.boolean(),
  blockOverdueDebt: z.boolean(),
  overdueDebtThresholdMinor: minorSchema,
  overdueDays: z.number().int().min(1).max(365),
  blockBlacklisted: z.boolean(),
  duplicateScanWindowSec: z.number().int().min(0).max(600),
  autoCheckoutAfterHours: z.number().int().min(1).max(24),
  allowManualWithPermission: z.boolean(),
});
export type AttendancePolicy = z.infer<typeof attendancePolicySchema>;

export const commissionPolicySchema = z.object({
  salesNewMembershipBps: bpsSchema,
  salesRenewalBps: bpsSchema,
  salesPosBps: bpsSchema,
  accrueOn: z.enum(['payment_posted', 'service_completed']),
});
export type CommissionPolicy = z.infer<typeof commissionPolicySchema>;

export const approvalPolicySchema = z.object({
  refundAboveMinor: minorSchema,
  expenseAboveMinor: minorSchema,
  voidSaleAboveMinor: minorSchema,
  discountAboveMinor: minorSchema,
});
export type ApprovalPolicy = z.infer<typeof approvalPolicySchema>;

export const notificationPolicySchema = z.object({
  membershipExpiringDays: z.number().int().min(1).max(60),
  membershipReminderOffsetsDays: z.array(z.number().int().min(0).max(60)).min(1).max(6),
  debtOverdueDays: z.number().int().min(0).max(90),
  lowStockEnabled: z.boolean(),
  ptReminderMinutes: z.number().int().min(5).max(1440),
  classReminderMinutes: z.number().int().min(5).max(1440),
  payrollDueDay: z.number().int().min(1).max(28),
  maintenanceLookaheadDays: z.number().int().min(1).max(90),
  warrantyLookaheadDays: z.number().int().min(1).max(180),
  backupOverdueHours: z.number().int().min(4).max(168),
  soundEnabled: z.boolean(),
});
export type NotificationPolicy = z.infer<typeof notificationPolicySchema>;

export const accountingPolicySchema = z.object({
  profitBasis: z.enum(['cash', 'accrual']),
  defaultTaxBps: bpsSchema,
  pricesIncludeTax: z.boolean(),
  allowOverpayment: z.boolean(),
  allowNegativeCashbox: z.boolean(),
  lockClosedDates: z.boolean(),
});
export type AccountingPolicy = z.infer<typeof accountingPolicySchema>;

export const backupPolicySchema = z.object({
  dailyEnabled: z.boolean(),
  dailyTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  onCleanExitIfDirty: z.boolean(),
  beforeMigration: z.boolean(),
  beforeUpdate: z.boolean(),
  beforeRestore: z.boolean(),
  retentionDaily: z.number().int().min(1).max(90),
  retentionWeekly: z.number().int().min(1).max(52),
  retentionMonthly: z.number().int().min(1).max(60),
  verifyAfterCreate: z.boolean(),
});
export type BackupPolicy = z.infer<typeof backupPolicySchema>;

export const securityPolicySchema = z.object({
  minPasswordLength: z.number().int().min(8).max(32),
  maxFailedLogins: z.number().int().min(3).max(20),
  lockoutMinutes: z.number().int().min(1).max(1440),
  progressiveDelayMs: z.number().int().min(0).max(10_000),
  sessionHours: z.number().int().min(1).max(72),
  idleLockMinutes: z.number().int().min(0).max(480),
  recoveryMaxAttempts: z.number().int().min(3).max(10),
});
export type SecurityPolicy = z.infer<typeof securityPolicySchema>;

export const posPolicySchema = z.object({
  allowWalkIn: z.boolean(),
  allowNegativeStock: z.boolean(),
  maxDiscountBps: bpsSchema,
  receiptPaperSize: z.enum(['thermal80', 'thermal58', 'A4']),
  printAfterSale: z.boolean(),
});
export type PosPolicy = z.infer<typeof posPolicySchema>;

export interface BusinessRuleDef<S extends z.ZodType> {
  key: string;
  module: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  schema: S;
  defaultValue: z.infer<S>;
  requiredPermission: string;
}

function rule<S extends z.ZodType>(def: BusinessRuleDef<S>): BusinessRuleDef<S> {
  return def;
}

export const BUSINESS_RULES = {
  'membership.general': rule({
    key: 'membership.general', module: 'memberships',
    nameAr: 'قواعد الاشتراك والتجديد', nameEn: 'Subscription & renewal rules',
    descriptionAr: 'التعامل مع التداخل وبداية التجديد ونافذة قرب الانتهاء والاشتراك المستقبلي ونقل الزيارات.',
    descriptionEn: 'Overlap handling, renewal anchoring, expiring-soon window, future starts, and visit transfers.',
    schema: membershipPolicySchema, requiredPermission: 'control:update',
    defaultValue: { overlapMode: 'queue_after_active', expiringSoonDays: 7, allowFutureStart: true, maxFutureStartDays: 60, transferVisitsRequiresSameMember: true },
  }),
  'membership.freeze': rule({
    key: 'membership.freeze', module: 'memberships',
    nameAr: 'قواعد تجميد الاشتراك', nameEn: 'Membership freeze rules',
    descriptionAr: 'الحد الأدنى والأقصى لكل تجميد وإجمالي أيام السنة وحد طلب الموافقة والحالات المتأخرة ماليًا.',
    descriptionEn: 'Minimum/maximum days per freeze, yearly cap, approval threshold, and overdue-account handling.',
    schema: freezePolicySchema, requiredPermission: 'control:update',
    defaultValue: { minDays: 3, maxDaysPerFreeze: 30, maxDaysPerYear: 60, requiresApprovalAboveDays: 14, allowWhileOverdue: true },
  }),
  'membership.discount': rule({
    key: 'membership.discount', module: 'memberships',
    nameAr: 'قواعد الخصومات', nameEn: 'Discount rules',
    descriptionAr: 'أقصى خصم نسبي ومبلغي وحدود الموافقة ومنع جمع الخصومات.',
    descriptionEn: 'Maximum percentage/amount discounts, approval limits, and discount stacking rules.',
    schema: discountPolicySchema, requiredPermission: 'control:update',
    defaultValue: { maxPercentBps: 2500, maxAmountMinor: 50_000, requiresApprovalAboveBps: 1500, requiresApprovalAboveMinor: 30_000, allowStacking: false },
  }),
  'membership.refund': rule({
    key: 'membership.refund', module: 'memberships',
    nameAr: 'قواعد الإلغاء والاسترداد', nameEn: 'Cancellation & refund rules',
    descriptionAr: 'طريقة حساب المستحق عند الإلغاء، فترة الاسترداد الكامل، رسوم الإلغاء، وحد إلزام الموافقة.',
    descriptionEn: 'Refund calculation method, full-refund window, cancellation fees, and mandatory approval.',
    schema: refundPolicySchema, requiredPermission: 'control:update',
    defaultValue: { method: 'prorated_remaining_days', fullRefundWithinDays: 3, feeBps: 1000, fixedFeeMinor: 0, nonRefundableAfterUsedBps: 8000, countUsedVisits: true, requireApproval: true },
  }),
  'attendance.access': rule({
    key: 'attendance.access', module: 'attendance',
    nameAr: 'قواعد الحضور ومنع الدخول', nameEn: 'Attendance & access rules',
    descriptionAr: 'صلاحية الدخول عند الانتهاء أو فترة السماح أو الأوقات والأيام أو الزيارات أو المتأخرات ونافذة منع المسح المكرر.',
    descriptionEn: 'Access blocking on expiry, grace period, hours/days, remaining visits, overdue debt, and duplicate scans.',
    schema: attendancePolicySchema, requiredPermission: 'control:update',
    defaultValue: {
      blockExpired: true, useGracePeriod: true, blockOutsidePlanHours: true, blockOutsidePlanDays: true,
      blockWhenNoVisits: true, blockOverdueDebt: false, overdueDebtThresholdMinor: 100_000, overdueDays: 7,
      blockBlacklisted: true, duplicateScanWindowSec: 45, autoCheckoutAfterHours: 6, allowManualWithPermission: true,
    },
  }),
  'commission.rules': rule({
    key: 'commission.rules', module: 'trainers',
    nameAr: 'قواعد العمولات', nameEn: 'Commission rules',
    descriptionAr: 'نسب عمولة المبيعات على الاشتراك الجديد والتجديد ونقطة البيع وتوقيت استحقاق العمولة.',
    descriptionEn: 'Sales commission rates on new memberships, renewals, and POS, plus commission accrual timing.',
    schema: commissionPolicySchema, requiredPermission: 'control:update',
    defaultValue: { salesNewMembershipBps: 0, salesRenewalBps: 0, salesPosBps: 0, accrueOn: 'payment_posted' },
  }),
  'approval.thresholds': rule({
    key: 'approval.thresholds', module: 'finance',
    nameAr: 'حدود الموافقات', nameEn: 'Approval thresholds',
    descriptionAr: 'المبالغ التي تتطلب اعتمادًا صريحًا للاسترداد والمصروفات وإلغاء البيع والخصم.',
    descriptionEn: 'Amounts requiring explicit approval for refunds, expenses, sale voids, and discounts.',
    schema: approvalPolicySchema, requiredPermission: 'control:update',
    defaultValue: { refundAboveMinor: 500_000, expenseAboveMinor: 1_000_000, voidSaleAboveMinor: 200_000, discountAboveMinor: 50_000 },
  }),
  'notifications.thresholds': rule({
    key: 'notifications.thresholds', module: 'notifications',
    nameAr: 'حدود التنبيه والتذكير', nameEn: 'Alert & reminder thresholds',
    descriptionAr: 'أيام قرب الانتهاء والتأخر والصيانة والضمان ومواعيد الرواتب والجلسات وفشل النسخ الاحتياطي والصوت.',
    descriptionEn: 'Lookahead days for expiry, overdue debt, maintenance, warranty, payroll, sessions, backup alerts, and sound.',
    schema: notificationPolicySchema, requiredPermission: 'control:update',
    defaultValue: {
      membershipExpiringDays: 7, membershipReminderOffsetsDays: [7, 3, 1, 0], debtOverdueDays: 1,
      lowStockEnabled: true, ptReminderMinutes: 60, classReminderMinutes: 60, payrollDueDay: 28,
      maintenanceLookaheadDays: 7, warrantyLookaheadDays: 30, backupOverdueHours: 26, soundEnabled: false,
    },
  }),
  'accounting.policy': rule({
    key: 'accounting.policy', module: 'finance',
    nameAr: 'السياسة المحاسبية والضرائب', nameEn: 'Accounting & tax policy',
    descriptionAr: 'أساس احتساب صافي الربح (نقدي/استحقاقي)، الضريبة الافتراضية، تضمين السعر للضريبة، وقفل الأيام المغلقة.',
    descriptionEn: 'Net profit basis (cash vs simple accrual), default tax, tax-inclusive pricing, overpayment, and closed-day locking.',
    schema: accountingPolicySchema, requiredPermission: 'control:update',
    defaultValue: { profitBasis: 'cash', defaultTaxBps: 0, pricesIncludeTax: false, allowOverpayment: false, allowNegativeCashbox: false, lockClosedDates: true },
  }),
  'backup.policy': rule({
    key: 'backup.policy', module: 'backups',
    nameAr: 'جدولة النسخ وسياسة الاحتفاظ', nameEn: 'Backup schedule & retention',
    descriptionAr: 'النسخ اليومي وعند الإغلاق وقبل الترحيل والتحديث والاستعادة، مع احتفاظ 7 يومية / 4 أسبوعية / 12 شهرية.',
    descriptionEn: 'Daily, clean-exit, pre-migration, pre-update, and pre-restore backups with 7 daily / 4 weekly / 12 monthly GFS retention.',
    schema: backupPolicySchema, requiredPermission: 'backups:manage',
    defaultValue: {
      dailyEnabled: true, dailyTime: '23:30', onCleanExitIfDirty: true,
      beforeMigration: true, beforeUpdate: true, beforeRestore: true,
      retentionDaily: DEFAULT_BACKUP_RETENTION.daily, retentionWeekly: DEFAULT_BACKUP_RETENTION.weekly, retentionMonthly: DEFAULT_BACKUP_RETENTION.monthly,
      verifyAfterCreate: true,
    },
  }),
  'security.policy': rule({
    key: 'security.policy', module: 'security',
    nameAr: 'سياسة الأمان والجلسات', nameEn: 'Security & session policy',
    descriptionAr: 'طول كلمة المرور وحد محاولات الدخول والقفل المؤقت ومدة الجلسة وقفل الخمول ومحاولات الاسترداد.',
    descriptionEn: 'Password length, failed-login lockout, progressive delay, session duration, idle lock, and recovery attempt limits.',
    schema: securityPolicySchema, requiredPermission: 'control:manage',
    defaultValue: { minPasswordLength: 10, maxFailedLogins: 5, lockoutMinutes: 15, progressiveDelayMs: 750, sessionHours: 12, idleLockMinutes: 20, recoveryMaxAttempts: 5 },
  }),
  'pos.rules': rule({
    key: 'pos.rules', module: 'pos',
    nameAr: 'قواعد نقطة البيع', nameEn: 'Point of Sale rules',
    descriptionAr: 'البيع لزائر بلا عضوية، منع البيع بالسالب، أقصى خصم، مقاس إيصال الطباعة والطباعة التلقائية.',
    descriptionEn: 'Walk-in sales, negative-stock blocking, maximum POS discount, receipt paper size, and auto-printing.',
    schema: posPolicySchema, requiredPermission: 'control:update',
    defaultValue: { allowWalkIn: true, allowNegativeStock: false, maxDiscountBps: 2000, receiptPaperSize: 'thermal80', printAfterSale: false },
  }),
} as const;

export type BusinessRuleKey = keyof typeof BUSINESS_RULES;
export const BUSINESS_RULE_LIST: readonly BusinessRuleDef<z.ZodTypeAny>[] = Object.values(BUSINESS_RULES);
