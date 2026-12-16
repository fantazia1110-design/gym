import { z } from 'zod';
import { DEFAULT_CURRENCY, DEFAULT_DATE_FORMAT, DEFAULT_LOCALE, DEFAULT_TIMEZONE, LIMITS } from '../constants';

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm (24-hour)');
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Expected ISO-4217 code');
const minorNonNeg = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const bps = z.number().int().min(0).max(10_000);

export const WIZARD_STEPS = [
  { step: 1, key: 'gym-profile', titleAr: 'بيانات الجيم والمواعيد', titleEn: 'Gym profile & schedule' },
  { step: 2, key: 'owner-account', titleAr: 'حساب المالك والاسترداد', titleEn: 'Owner account & recovery' },
  { step: 3, key: 'finance-basics', titleAr: 'الخزينة وأساسيات المالية', titleEn: 'Cashbox & finance basics' },
  { step: 4, key: 'database-backup', titleAr: 'قاعدة البيانات والنسخة الأولى', titleEn: 'Database & first verified backup' },
  { step: 5, key: 'initial-theme', titleAr: 'المظهر واللغة الافتراضية', titleEn: 'Initial theme & language' },
] as const;

export type WizardStepNumber = (typeof WIZARD_STEPS)[number]['step'];

export const workingDaySchema = z.object({
  closed: z.boolean(),
  open: hm,
  close: hm,
});

export const wizardStep1Schema = z.object({
  name: z.string().trim().min(2).max(120),
  nameEn: z.string().trim().max(120).optional().or(z.literal('')),
  legalName: z.string().trim().max(160).optional().or(z.literal('')),
  phone: z.string().trim().min(5).max(25),
  phoneAlt: z.string().trim().max(25).optional().or(z.literal('')),
  email: z.string().trim().email().max(160).optional().or(z.literal('')),
  address: z.string().trim().max(300).default(''),
  city: z.string().trim().max(80).optional().or(z.literal('')),
  country: z.string().length(2).default('EG'),
  taxRegistrationNo: z.string().trim().max(60).optional().or(z.literal('')),
  commercialRegistrationNo: z.string().trim().max(60).optional().or(z.literal('')),
  logoRelativePath: z.string().trim().max(260).optional(),
  logoImageDataUrl: z.string().max(1_000_000).optional().default(''),
  defaultCurrencyCode: currencyCode.default(DEFAULT_CURRENCY),
  nonBaseExchangeRateMicros: z.number().int().min(1).max(1_000_000_000_000).optional(),
  timezone: z.string().trim().min(1).max(64).default(DEFAULT_TIMEZONE),
  dateFormat: z.enum(['yyyy-MM-dd', 'dd/MM/yyyy', 'dd-MM-yyyy', 'MM/dd/yyyy']).default(DEFAULT_DATE_FORMAT),
  numberFormat: z.enum(['latn', 'arab']).default('latn'),
  weekStartsOn: z.number().int().min(0).max(6).default(6),
  workingHours: z.record(z.enum(['0', '1', '2', '3', '4', '5', '6']), workingDaySchema).default({
    '0': { closed: false, open: '08:00', close: '23:00' },
    '1': { closed: false, open: '08:00', close: '23:00' },
    '2': { closed: false, open: '08:00', close: '23:00' },
    '3': { closed: false, open: '08:00', close: '23:00' },
    '4': { closed: false, open: '08:00', close: '23:00' },
    '5': { closed: false, open: '09:00', close: '23:00' },
    '6': { closed: false, open: '08:00', close: '23:00' },
  }),
  holidays: z.array(ymd).max(120).default([]),
});

export const wizardStep2Schema = z.object({
  username: z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9._-]{2,31}$/, 'Username must start with a letter and be 3..32 chars'),
  displayName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(25).optional().or(z.literal('')),
  email: z.string().trim().email().max(160).optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  recoveryKeySaved: z.literal(true),
});

export const PLAN_KIND_PRESET_TERMS: Partial<
  Record<'daily' | 'weekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual' | 'visits' | 'custom', { durationDays?: number; durationMonths?: number }>
> = {
  daily: { durationDays: 1 },
  weekly: { durationDays: 7 },
  monthly: { durationMonths: 1 },
  quarterly: { durationMonths: 3 },
  semiannual: { durationMonths: 6 },
  annual: { durationMonths: 12 },
};

export const wizardPlanSchema = z
  .object({
    code: z.string().trim().regex(/^[A-Z0-9_-]{2,24}$/i).transform((s) => s.toUpperCase()),
    name: z.string().trim().min(2).max(100),
    nameEn: z.string().trim().max(100).optional().or(z.literal('')),
    kind: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'visits', 'custom']),
    durationDays: z.number().int().min(1).max(3650).optional(),
    durationMonths: z.number().int().min(1).max(60).optional(),
    visitCount: z.number().int().min(1).max(1000).optional(),
    priceMinor: minorNonNeg,
    taxRateBps: bps.optional(),
    gracePeriodDays: z.number().int().min(0).max(30).default(0),
    maxFreezeDays: z.number().int().min(0).max(180).default(0),
    allowInstallments: z.boolean().default(true),
  })
  .transform((plan) => {
    const preset = PLAN_KIND_PRESET_TERMS[plan.kind] ?? {};
    return {
      ...plan,
      durationDays: plan.durationDays ?? preset.durationDays,
      durationMonths: plan.durationMonths ?? preset.durationMonths,
    };
  })
  .superRefine((plan, ctx) => {
    if (!plan.durationDays && !plan.durationMonths && !plan.visitCount) {
      ctx.addIssue({ code: 'custom', path: ['durationDays'], message: 'Plan needs durationDays, durationMonths, or visitCount.' });
    }
  });

export const wizardStep3Schema = z.object({
  cashboxName: z.string().trim().min(2).max(80).default('الخزينة الرئيسية'),
  cashboxNameEn: z.string().trim().max(80).default('Main Cashbox'),
  openingBalanceMinor: minorNonNeg.default(0),
  paymentMethodCodes: z.array(z.string().trim().min(2).max(30)).min(1).default(['cash', 'card', 'instapay', 'wallet', 'bank_transfer']),
  customIncomeCategories: z
    .array(z.object({
      code: z.string().trim().regex(/^[a-z0-9_]{2,30}$/),
      name: z.string().trim().min(2).max(80),
      nameEn: z.string().trim().min(2).max(80),
      sourceType: z.enum(['service', 'other']).default('other'),
    }))
    .max(20)
    .default([]),
  customExpenseCategories: z
    .array(z.object({
      code: z.string().trim().regex(/^[a-z0-9_]{2,30}$/),
      name: z.string().trim().min(2).max(80),
      nameEn: z.string().trim().min(2).max(80),
      kind: z.enum(['rent', 'electricity', 'water', 'maintenance', 'marketing', 'taxes', 'other']).default('other'),
    }))
    .max(20)
    .default([]),
  initialPlans: z.array(wizardPlanSchema).max(30).default([]),
  defaultTaxBps: bps.default(0),
  pricesIncludeTax: z.boolean().default(false),
});

export const wizardStep4Schema = z.object({
  backupDirectory: z.string().trim().min(1).max(500).optional(),
  confirmedLocalOnlyDatabase: z.literal(true),
});

export const wizardStep5Schema = z.object({
  themeKey: z.string().trim().min(2).max(60).default('dark-professional'),
  locale: z.enum(['ar', 'en']).default(DEFAULT_LOCALE),
  density: z.enum(['compact', 'comfortable', 'spacious']).default('comfortable'),
});

export const firstRunPayloadSchema = z.object({
  profile: wizardStep1Schema,
  owner: wizardStep2Schema,
  finance: wizardStep3Schema,
  database: wizardStep4Schema,
  appearance: wizardStep5Schema,
  idempotencyKey: z.string().trim().min(8).max(LIMITS.reasonMax).optional(),
});

export type WizardStep1Input = z.input<typeof wizardStep1Schema>;
export type WizardStep2Input = z.input<typeof wizardStep2Schema>;
export type WizardStep3Input = z.input<typeof wizardStep3Schema>;
export type WizardStep4Input = z.input<typeof wizardStep4Schema>;
export type WizardStep5Input = z.input<typeof wizardStep5Schema>;
export type FirstRunPayload = z.output<typeof firstRunPayloadSchema>;

export interface SetupStatusDto {
  setupCompleted: boolean;
  setupCompletedAt: string | null;
  hasOwner: boolean;
  pendingFirstBackup: boolean;
  nextStep: WizardStepNumber | 'complete';
  database: {
    currentVersion: number;
    latestVersion: number;
    upToDate: boolean;
    integrityOk: boolean;
    foreignKeysOk: boolean;
  };
  firstVerifiedBackupId: string | null;
}
