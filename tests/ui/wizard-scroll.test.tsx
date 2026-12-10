import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_THEMES } from '@shared/design-tokens';
import { ok } from '@shared/errors';
import type { BootstrapInfoDto, FirstRunResultDto, GymBridge } from '@shared/ipc/contracts';
import { FirstRunWizard } from '@renderer/features/setup/FirstRunWizard';
import { SetupComplete } from '@renderer/features/setup/SetupComplete';
import { I18nProvider } from '@renderer/i18n/I18nProvider';
import { ThemeProvider } from '@renderer/theme/ThemeProvider';

const INFO: BootstrapInfoDto = {
  appVersion: '1.0.0-test',
  platform: 'browser-preview',
  gymName: '',
  gymNameEn: '',
  setup: {
    setupCompleted: false,
    setupCompletedAt: null,
    hasOwner: false,
    pendingFirstBackup: false,
    nextStep: 1,
    database: { currentVersion: 3, latestVersion: 3, upToDate: true, integrityOk: true, foreignKeysOk: true },
    firstVerifiedBackupId: null,
  },
  defaultBackupDir: '/backups',
  defaults: { currencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', locale: 'ar', themeKey: 'dark-professional', density: 'comfortable' },
  catalogs: {
    currencies: [{ code: 'EGP', nameAr: 'جنيه مصري', nameEn: 'Egyptian Pound', symbol: 'EGP', symbolAr: 'ج.م', fractionDigits: 2, isBase: true, isActive: true }],
    paymentMethods: [],
    incomeCategories: [],
    expenseCategories: [],
    themes: BUILT_IN_THEMES.map((t) => ({ key: t.key, name: t.name, nameAr: t.nameAr, mode: t.mode, isDefault: t.key === 'dark-professional' })),
  },
};

const COMPLETE: FirstRunResultDto = {
  ownerUserId: 'u-1',
  ownerUsername: 'owner',
  recoveryKey: '01234-56789-ABCDE-FGHJK-MNPQRS',
  recoveryKeyAlreadyIssued: false,
  setupCompletedAt: '2026-12-09T20:00:00.000Z',
  preflight: {
    currentVersion: 3, latestVersion: 3, appliedCount: 3, upToDate: true,
    seed: { roles: 8, permissions: 140, businessRules: 12, themes: 9, modules: 22 },
    integrity: { integrityOk: true, foreignKeysOk: true },
  },
  backup: {
    recordId: 'b-1', fileName: 'first.sqlite', filePath: '/backups/first.sqlite', manifestPath: '/backups/first.sqlite.manifest.json',
    sizeBytes: 1024, sha256: 'a'.repeat(64), dbSchemaVersion: 3, integrityOk: true, foreignKeysOk: true, durationMs: 10,
  },
};

describe('Nested app scroller reset (body is overflow:hidden)', () => {
  it('returns [data-app-scroll] to the top when advancing from a scrolled long step', async () => {
    const user = userEvent.setup();
    window.gym = {
      platform: 'browser-preview',
      invoke: vi.fn(async () => ok({ valid: true, fields: [] })),
      onEvent: () => () => undefined,
    } as unknown as GymBridge;

    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <div data-app-scroll>
            <FirstRunWizard info={INFO} onCompleted={vi.fn()} />
          </div>
        </ThemeProvider>
      </I18nProvider>,
    );
    const scroller = container.querySelector<HTMLElement>('[data-app-scroll]')!;
    scroller.scrollTop = 1400;

    await user.type(screen.getByLabelText(/اسم النادي/), 'نادي القوة');
    await user.type(screen.getByLabelText('هاتف النادي'), '01001234567');
    scroller.scrollTop = 1400;
    await user.click(screen.getByRole('button', { name: 'التالي' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'حساب المالك والاسترداد' })).toBeInTheDocument();
    expect(scroller.scrollTop).toBe(0);
  });

  it('returns [data-app-scroll] to the top when the one-time recovery screen mounts', async () => {
    let scroller: HTMLDivElement | null = null;
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <div
            data-app-scroll
            ref={(el) => {
              scroller = el;
              if (el) el.scrollTop = 600;
            }}
          >
            <SetupComplete result={COMPLETE} onContinue={vi.fn()} />
          </div>
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(scroller).not.toBeNull();
    await vi.waitFor(() => expect(scroller!.scrollTop).toBe(0));
    expect(screen.getByLabelText('مفتاح استرداد المالك (يُعرض مرة واحدة)')).toHaveTextContent(COMPLETE.recoveryKey!);
  });
});
