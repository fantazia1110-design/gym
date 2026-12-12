import { describe, expect, it } from 'vitest';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import { buildStepData, createInitialWizardForm, newPlanRow } from '@renderer/features/setup/wizard-form';

const info: BootstrapInfoDto = {
  appVersion: '1.0.0-test', platform: 'linux', gymName: null, gymNameEn: null,
  setup: {
    setupCompleted: false, setupCompletedAt: null, hasOwner: false, pendingFirstBackup: false, nextStep: 1,
    database: { currentVersion: 5, latestVersion: 5, upToDate: true, integrityOk: true, foreignKeysOk: true },
    firstVerifiedBackupId: null,
  },
  defaultBackupDir: '/backups',
  defaults: { currencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', locale: 'ar', themeKey: 'dark-professional', density: 'comfortable' },
  catalogs: {
    currencies: [
      { code: 'EGP', nameAr: 'جنيه', nameEn: 'Pound', symbol: 'EGP', symbolAr: 'ج.م', fractionDigits: 2, isBase: true, isActive: true },
      { code: 'KWD', nameAr: 'دينار', nameEn: 'Dinar', symbol: 'KWD', symbolAr: 'د.ك', fractionDigits: 3, isBase: false, isActive: false },
    ],
    paymentMethods: [{ code: 'cash', name: 'نقدي', nameEn: 'Cash', kind: 'cash', requiresReference: false, isActive: true }],
    incomeCategories: [], expenseCategories: [], themes: [],
  },
};

describe('Wizard pure form conversions', () => {
  it('converts major strings to minor units/bps/micros exactly per currency fraction digits', () => {
    const base = createInitialWizardForm(info);
    const egp = buildStepData(
      3,
      {
        ...base,
        openingBalanceMajor: '٢٬٥٠٠٫٧٥',
        defaultTaxPercent: '14.5',
        plans: [{ ...newPlanRow('monthly'), code: 'm1', name: 'شهري', priceMajor: '800.00' }],
      },
      info,
      { themeKey: 'emerald', locale: 'ar', density: 'comfortable' },
    );
    expect(egp.errors).toEqual({});
    expect(egp.data).toMatchObject({
      openingBalanceMinor: 250075,
      defaultTaxBps: 1450,
      initialPlans: [{ code: 'M1', priceMinor: 80000, durationMonths: 1 }],
    });

    const kwd = buildStepData(
      3,
      { ...base, defaultCurrencyCode: 'KWD', openingBalanceMajor: '12.345', defaultTaxPercent: '0' },
      info,
      { themeKey: 'emerald', locale: 'ar', density: 'comfortable' },
    );
    expect(kwd.errors).toEqual({});
    expect(kwd.data).toMatchObject({ openingBalanceMinor: 12345 });

    const badEgp = buildStepData(
      3,
      { ...base, openingBalanceMajor: '10.001', defaultTaxPercent: '0' },
      info,
      { themeKey: 'emerald', locale: 'ar', density: 'comfortable' },
    );
    expect(badEgp.errors['openingBalanceMinor']).toMatch(/max 2 decimal/);
  });

  it('catches password confirmation mismatch and FX micro conversion locally', () => {
    const base = createInitialWizardForm(info);
    const s2 = buildStepData(
      2,
      { ...base, username: 'owner1', displayName: 'Owner', password: 'Abcdef#12345', passwordConfirm: 'Abcdef#12346', recoveryKeySaved: true },
      info,
      { themeKey: 'emerald', locale: 'ar', density: 'comfortable' },
    );
    expect(s2.errors['passwordConfirm']).toBe('PASSWORD_MISMATCH');

    const s1 = buildStepData(
      1,
      { ...base, name: 'نادي', phone: '01001234567', defaultCurrencyCode: 'KWD', fxRateMajor: '0.006417', holidaysText: '2027-01-07، 2027-04-25' },
      info,
      { themeKey: 'emerald', locale: 'ar', density: 'comfortable' },
    );
    expect(s1.errors).toEqual({});
    expect(s1.data).toMatchObject({ nonBaseExchangeRateMicros: 6417, holidays: ['2027-01-07', '2027-04-25'] });
  });
});
