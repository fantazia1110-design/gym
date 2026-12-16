import type { FieldIssue } from '@shared/errors';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import { formatMinorDecimal, parseDecimalToMinor } from '@shared/money/decimal';

export type WeekdayKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';
export type PlanKind = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual' | 'visits' | 'custom';

export interface WorkingDayForm {
  closed: boolean;
  open: string;
  close: string;
}

export interface PlanFormRow {
  localId: string;
  code: string;
  name: string;
  kind: PlanKind;
  priceMajor: string;
  durationDays: string;
  durationMonths: string;
  visitCount: string;
}

export interface WizardFormState {
  name: string;
  phone: string;
  country: string;
  logoImageDataUrl: string;
  defaultCurrencyCode: string;
  fxRateMajor: string;
  timezone: string;
  dateFormat: 'yyyy-MM-dd' | 'dd/MM/yyyy' | 'dd-MM-yyyy' | 'MM/dd/yyyy';
  weekStartsOn: number;
  workingHours: Record<WeekdayKey, WorkingDayForm>;
  holidaysText: string;

  username: string;
  displayName: string;
  ownerPhone: string;
  password: string;
  passwordConfirm: string;
  recoveryKeySaved: boolean;

  cashboxName: string;
  openingBalanceMajor: string;
  paymentMethodCodes: string[];
  defaultTaxPercent: string;
  pricesIncludeTax: boolean;
  plans: PlanFormRow[];

  backupDirectory: string;
  confirmedLocalOnlyDatabase: boolean;
}

export const PLAN_KINDS: readonly PlanKind[] = ['daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'visits', 'custom'];

export const PLAN_KIND_LABELS: Record<PlanKind, { ar: string; en: string }> = {
  daily: { ar: 'يومي', en: 'Daily' },
  weekly: { ar: 'أسبوعي', en: 'Weekly' },
  monthly: { ar: 'شهري', en: 'Monthly' },
  quarterly: { ar: 'ربع سنوي', en: 'Quarterly' },
  semiannual: { ar: 'نصف سنوي', en: 'Semi-annual' },
  annual: { ar: 'سنوي', en: 'Annual' },
  visits: { ar: 'بعدد زيارات', en: 'Visit-count' },
  custom: { ar: 'مخصص', en: 'Custom' },
};

export const COUNTRY_OPTIONS = [
  { code: 'EG', timezone: 'Africa/Cairo', ar: 'مصر', en: 'Egypt' },
  { code: 'SA', timezone: 'Asia/Riyadh', ar: 'السعودية', en: 'Saudi Arabia' },
  { code: 'AE', timezone: 'Asia/Dubai', ar: 'الإمارات العربية المتحدة', en: 'United Arab Emirates' },
  { code: 'KW', timezone: 'Asia/Kuwait', ar: 'الكويت', en: 'Kuwait' },
  { code: 'QA', timezone: 'Asia/Qatar', ar: 'قطر', en: 'Qatar' },
  { code: 'BH', timezone: 'Asia/Bahrain', ar: 'البحرين', en: 'Bahrain' },
  { code: 'OM', timezone: 'Asia/Muscat', ar: 'عُمان', en: 'Oman' },
  { code: 'JO', timezone: 'Asia/Amman', ar: 'الأردن', en: 'Jordan' },
  { code: 'LB', timezone: 'Asia/Beirut', ar: 'لبنان', en: 'Lebanon' },
  { code: 'IQ', timezone: 'Asia/Baghdad', ar: 'العراق', en: 'Iraq' },
  { code: 'PS', timezone: 'Asia/Gaza', ar: 'فلسطين', en: 'Palestine' },
  { code: 'YE', timezone: 'Asia/Aden', ar: 'اليمن', en: 'Yemen' },
  { code: 'LY', timezone: 'Africa/Tripoli', ar: 'ليبيا', en: 'Libya' },
  { code: 'SD', timezone: 'Africa/Khartoum', ar: 'السودان', en: 'Sudan' },
  { code: 'TN', timezone: 'Africa/Tunis', ar: 'تونس', en: 'Tunisia' },
  { code: 'DZ', timezone: 'Africa/Algiers', ar: 'الجزائر', en: 'Algeria' },
  { code: 'MA', timezone: 'Africa/Casablanca', ar: 'المغرب', en: 'Morocco' },
  { code: 'TR', timezone: 'Europe/Istanbul', ar: 'تركيا', en: 'Türkiye' },
  { code: 'GB', timezone: 'Europe/London', ar: 'المملكة المتحدة', en: 'United Kingdom' },
  { code: 'US', timezone: 'America/New_York', ar: 'الولايات المتحدة', en: 'United States' },
] as const;

let rowCounter = 0;
export function newPlanRow(kind: PlanKind = 'monthly'): PlanFormRow {
  rowCounter += 1;
  return {
    localId: `plan-row-${rowCounter}`,
    code: '',
    name: '',
    kind,
    priceMajor: '',
    durationDays: kind === 'custom' || kind === 'visits' ? '' : kind === 'daily' ? '1' : kind === 'weekly' ? '7' : '',
    durationMonths: ['monthly', 'quarterly', 'semiannual', 'annual'].includes(kind)
      ? kind === 'monthly' ? '1' : kind === 'quarterly' ? '3' : kind === 'semiannual' ? '6' : '12'
      : '',
    visitCount: kind === 'visits' ? '12' : '',
  };
}

export function createInitialWizardForm(info: BootstrapInfoDto): WizardFormState {
  const availableMethods = info.catalogs.paymentMethods.map((m) => m.code);
  const hours = {} as Record<WeekdayKey, WorkingDayForm>;
  for (const d of ['0', '1', '2', '3', '4', '5', '6'] as const) {
    hours[d] = { closed: false, open: d === '5' ? '10:00' : '08:00', close: '23:00' };
  }
  const country = info.clubProfile?.country || 'EG';
  const timezone = COUNTRY_OPTIONS.find((option) => option.code === country)?.timezone ?? info.defaults.timezone;
  const dateFormat = info.clubProfile?.dateFormat ?? (country === 'EG' ? 'dd/MM/yyyy' : info.defaults.dateFormat);
  return {
    name: '', phone: '', country, logoImageDataUrl: '',
    defaultCurrencyCode: info.clubProfile?.defaultCurrencyCode || (country === 'EG' ? 'EGP' : info.defaults.currencyCode),
    fxRateMajor: '',
    timezone,
    dateFormat: (['yyyy-MM-dd', 'dd/MM/yyyy', 'dd-MM-yyyy', 'MM/dd/yyyy'].includes(dateFormat)
      ? dateFormat
      : 'dd/MM/yyyy') as WizardFormState['dateFormat'],
    weekStartsOn: 6,
    workingHours: hours,
    holidaysText: '',

    username: '', displayName: '', ownerPhone: '', password: '', passwordConfirm: '', recoveryKeySaved: false,

    cashboxName: 'الخزينة الرئيسية',
    openingBalanceMajor: '0',
    paymentMethodCodes: availableMethods.length > 0 ? availableMethods : ['cash', 'card', 'instapay', 'wallet', 'bank_transfer'],
    defaultTaxPercent: '0',
    pricesIncludeTax: false,
    plans: [],

    backupDirectory: info.setup.pendingFirstBackup ? info.defaultBackupDir : '',
    confirmedLocalOnlyDatabase: false,
  };
}

export function fractionDigitsOf(info: BootstrapInfoDto, code: string): number {
  return info.catalogs.currencies.find((c) => c.code === code)?.fractionDigits ?? 2;
}

export function selectedCurrencyNeedsRate(info: BootstrapInfoDto, code: string): boolean {
  const c = info.catalogs.currencies.find((item) => item.code === code);
  return Boolean(c && !c.isBase && !c.isActive);
}

export interface BuiltStep {
  data?: unknown;
  errors: Record<string, string>;
}

function parseMinorField(
  raw: string,
  digits: number,
  path: string,
  errors: Record<string, string>,
  opts: { allowBlank?: boolean; label: string },
): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    if (opts.allowBlank) return undefined;
    errors[path] = `${opts.label}: required`;
    return undefined;
  }
  const r = parseDecimalToMinor(trimmed, digits);
  if (!r.ok) {
    errors[path] =
      r.reason === 'precision'
        ? `${opts.label}: max ${digits} decimal place(s)`
        : r.reason === 'range'
          ? `${opts.label}: out of range`
          : `${opts.label}: invalid number`;
    return undefined;
  }
  if (r.minor < 0) {
    errors[path] = `${opts.label}: cannot be negative`;
    return undefined;
  }
  return r.minor;
}

function optionalPositiveInt(raw: string, path: string, errors: Record<string, string>): number | undefined {
  const t = raw.trim();
  if (!t) return undefined;
  if (!/^\d+$/.test(t)) {
    errors[path] = 'Must be a positive whole number';
    return undefined;
  }
  const n = Number(t);
  if (!Number.isSafeInteger(n) || n < 1) {
    errors[path] = 'Must be a positive whole number';
    return undefined;
  }
  return n;
}

export function buildStepData(
  step: 1 | 2 | 3 | 4 | 5,
  form: WizardFormState,
  info: BootstrapInfoDto,
  appearance: { themeKey: string; locale: 'ar' | 'en'; density: 'compact' | 'comfortable' | 'spacious' },
): BuiltStep {
  const errors: Record<string, string> = {};
  if (step === 1) {
    const digits = fractionDigitsOf(info, form.defaultCurrencyCode);
    void digits;
    const fxMicros = form.fxRateMajor.trim()
      ? parseMinorField(form.fxRateMajor, 6, 'nonBaseExchangeRateMicros', errors, { label: 'Exchange rate' })
      : undefined;
    if (fxMicros !== undefined && fxMicros <= 0) errors['nonBaseExchangeRateMicros'] = 'Exchange rate must be > 0';
    const holidays = form.holidaysText.split(/[\s,،;]+/).map((s) => s.trim()).filter(Boolean);
    return {
      errors,
      data: {
        name: form.name,
        phone: form.phone,
        country: form.country,
        logoImageDataUrl: form.logoImageDataUrl,
        defaultCurrencyCode: form.defaultCurrencyCode,
        ...(fxMicros !== undefined ? { nonBaseExchangeRateMicros: fxMicros } : {}),
        timezone: form.timezone,
        dateFormat: form.dateFormat,
        numberFormat: 'latn',
        weekStartsOn: form.weekStartsOn,
        workingHours: form.workingHours,
        holidays,
      },
    };
  }
  if (step === 2) {
    if (form.password !== form.passwordConfirm) errors['passwordConfirm'] = 'PASSWORD_MISMATCH';
    return {
      errors,
      data: {
        username: form.username,
        displayName: form.displayName,
        phone: form.ownerPhone,
        password: form.password,
        recoveryKeySaved: form.recoveryKeySaved,
      },
    };
  }
  if (step === 3) {
    const digits = fractionDigitsOf(info, form.defaultCurrencyCode);
    const opening = parseMinorField(form.openingBalanceMajor, digits, 'openingBalanceMinor', errors, { label: 'Opening balance' }) ?? 0;
    const taxBps = parseMinorField(form.defaultTaxPercent || '0', 2, 'defaultTaxBps', errors, { label: 'Tax %' }) ?? 0;
    if (taxBps > 10_000) errors['defaultTaxBps'] = 'Tax rate cannot exceed 100%';
    const initialPlans = form.plans.map((p, i) => {
      const base = `initialPlans.${i}`;
      const priceMinor = parseMinorField(p.priceMajor, digits, `${base}.priceMinor`, errors, { label: `Plan ${i + 1} price` }) ?? 0;
      const durationDays = optionalPositiveInt(p.durationDays, `${base}.durationDays`, errors);
      const durationMonths = optionalPositiveInt(p.durationMonths, `${base}.durationMonths`, errors);
      const visitCount = optionalPositiveInt(p.visitCount, `${base}.visitCount`, errors);
      if (!durationDays && !durationMonths && !visitCount) {
        errors[`${base}.durationDays`] = 'Enter days, months, or visits';
      }
      return {
        code: p.code.trim().toUpperCase(),
        name: p.name.trim(),
        kind: p.kind,
        ...(durationDays ? { durationDays } : {}),
        ...(durationMonths ? { durationMonths } : {}),
        ...(visitCount ? { visitCount } : {}),
        priceMinor,
        gracePeriodDays: 0,
        maxFreezeDays: 0,
        allowInstallments: true,
      };
    });
    return {
      errors,
      data: {
        cashboxName: form.cashboxName,
        cashboxNameEn: 'Main Cashbox',
        openingBalanceMinor: opening,
        paymentMethodCodes: form.paymentMethodCodes,
        customIncomeCategories: [],
        customExpenseCategories: [],
        initialPlans,
        defaultTaxBps: taxBps,
        pricesIncludeTax: form.pricesIncludeTax,
      },
    };
  }
  if (step === 4) {
    return {
      errors,
      data: {
        ...(form.backupDirectory.trim() ? { backupDirectory: form.backupDirectory.trim() } : {}),
        confirmedLocalOnlyDatabase: form.confirmedLocalOnlyDatabase,
      },
    };
  }
  return { errors, data: { ...appearance } };
}

export function mapServerStepFields(step: 1 | 2 | 3 | 4 | 5, fields: readonly FieldIssue[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  const prefixes: Record<number, string> = { 1: 'profile.', 2: 'owner.', 3: 'finance.', 4: 'database.', 5: 'appearance.' };
  const prefix = prefixes[step]!;
  for (const f of fields) {
    const key = f.path.startsWith(prefix) ? f.path.slice(prefix.length) : f.path;
    out[key] = f.message;
  }
  return out;
}

export function stepForServerPath(path: string): 1 | 2 | 3 | 4 | 5 | null {
  if (path.startsWith('profile.')) return 1;
  if (path === 'password' || path.startsWith('owner.')) return 2;
  if (path.startsWith('finance.')) return 3;
  if (path.startsWith('database.')) return 4;
  if (path.startsWith('appearance.')) return 5;
  return null;
}

export function minorToMajorInput(minor: number, digits: number): string {
  return formatMinorDecimal(minor, digits) ?? '0';
}
