import type { z } from 'zod';
import type { firstRunPayloadSchema } from '../../src/shared/setup/wizard';

export const TEST_OWNER_PASSWORD = 'N7#kQ9!vR2#mX4';
export const TEST_NEW_OWNER_PASSWORD = 'Z4!pL8#wT6@qY9';

export type TestFirstRunPayload = z.input<typeof firstRunPayloadSchema>;

export function testFirstRunPayload(backupDir?: string): TestFirstRunPayload {
  return {
    profile: {
      name: 'نادي القوة للياقة البدنية',
      nameEn: 'Strength Fitness Club',
      phone: '01001234567',
      address: 'الجيزة — المهندسين',
      city: 'الجيزة',
      country: 'EG',
      defaultCurrencyCode: 'EGP',
      timezone: 'Africa/Cairo',
      dateFormat: 'yyyy-MM-dd',
      weekStartsOn: 6,
      workingHours: {
        '0': { closed: false, open: '08:00', close: '23:00' },
        '1': { closed: false, open: '08:00', close: '23:00' },
        '2': { closed: false, open: '08:00', close: '23:00' },
        '3': { closed: false, open: '08:00', close: '23:00' },
        '4': { closed: false, open: '08:00', close: '23:00' },
        '5': { closed: false, open: '10:00', close: '22:00' },
        '6': { closed: false, open: '08:00', close: '23:00' },
      },
      holidays: ['2027-01-07'],
    },
    owner: {
      username: 'gym.owner',
      displayName: 'مالك النادي',
      phone: '01001112233',
      password: TEST_OWNER_PASSWORD,
      recoveryKeySaved: true as const,
    },
    finance: {
      cashboxName: 'الخزينة الرئيسية',
      cashboxNameEn: 'Main Cashbox',
      openingBalanceMinor: 250_000,
      paymentMethodCodes: ['cash', 'card', 'instapay', 'wallet', 'bank_transfer'],
      customIncomeCategories: [],
      customExpenseCategories: [],
      initialPlans: [
        { code: 'MONTHLY', name: 'اشتراك شهري', kind: 'monthly' as const, priceMinor: 80_000, gracePeriodDays: 2, maxFreezeDays: 15 },
      ],
      defaultTaxBps: 1400,
      pricesIncludeTax: false,
    },
    database: {
      ...(backupDir ? { backupDirectory: backupDir } : {}),
      confirmedLocalOnlyDatabase: true as const,
    },
    appearance: { themeKey: 'dark-professional', locale: 'ar' as const, density: 'comfortable' as const },
  };
}
