import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_THEMES } from '@shared/design-tokens';
import { wizardStep1Schema, wizardStep2Schema, wizardStep3Schema, wizardStep4Schema } from '@shared/setup/wizard';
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
    database: { currentVersion: 9, latestVersion: 9, upToDate: true, integrityOk: true, foreignKeysOk: true },
    firstVerifiedBackupId: null,
  },
  defaultBackupDir: '/backups',
  defaults: { currencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', locale: 'ar', themeKey: 'dark-professional', density: 'comfortable' },
  catalogs: {
    currencies: [{ code: 'EGP', nameAr: 'جنيه مصري', nameEn: 'Egyptian Pound', symbol: 'EGP', symbolAr: 'ج.م', fractionDigits: 2, isBase: true, isActive: true }],
    paymentMethods: [
      { code: 'cash', name: 'نقدي', nameEn: 'Cash', kind: 'cash', requiresReference: false, isActive: true },
    ],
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
    currentVersion: 9, latestVersion: 9, appliedCount: 9, upToDate: true,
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
    expect(screen.getByLabelText('مفتاح استرداد المالك')).toHaveTextContent(COMPLETE.recoveryKey!);
  });
});

function installZodBridge() {
  window.gym = {
    platform: 'browser-preview',
    invoke: vi.fn(async (command: string, payload: unknown) => {
      if (command === 'setup.validateStep') {
        const { step, data } = payload as { step: 1 | 2 | 3 | 4; data: unknown };
        const schema = { 1: wizardStep1Schema, 2: wizardStep2Schema, 3: wizardStep3Schema, 4: wizardStep4Schema }[step];
        const parsed = schema.safeParse(data);
        if (!parsed.success) {
          return ok({ valid: false, fields: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
        }
        return ok({ valid: true, fields: [], normalized: parsed.data });
      }
      if (command === 'setup.preflight') return ok(COMPLETE.preflight);
      return ok({});
    }),
    onEvent: () => () => undefined,
  } as unknown as GymBridge;
}

describe('Wizard progressive disclosure', () => {
  it('hides the unwanted first-run notice and extra club fields, and submits the selected country with its internal local-time default', async () => {
    const user = userEvent.setup();
    const invoke = vi.fn(async (command: string, payload: unknown) => {
      if (command === 'setup.validateStep') {
        const { step, data } = payload as { step: 1 | 2 | 3 | 4; data: unknown };
        const schema = { 1: wizardStep1Schema, 2: wizardStep2Schema, 3: wizardStep3Schema, 4: wizardStep4Schema }[step];
        const parsed = schema.safeParse(data);
        if (!parsed.success) return ok({ valid: false, fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
        return ok({ valid: true, fields: [], normalized: parsed.data });
      }
      return ok({});
    });
    window.gym = { platform: 'browser-preview', invoke, onEvent: () => () => undefined } as unknown as GymBridge;
    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <FirstRunWizard info={INFO} onCompleted={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(screen.queryByText('لم نعثر على حساب محفوظ على هذا الجهاز')).not.toBeInTheDocument();
    const countrySelector = screen.getByRole('combobox', { name: 'البلد' });
    expect(countrySelector).toHaveTextContent('مصر');
    for (const label of ['الاسم بالإنجليزية', 'البريد الإلكتروني', 'العنوان', 'الرقم الضريبي', 'المنطقة الزمنية']) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByText('بيانات إضافية للنادي')).not.toBeInTheDocument();
    expect(container.querySelectorAll('details.disclosure')).toHaveLength(1);
    expect(screen.getByLabelText('البلد').closest('section')).toBe(screen.getByLabelText('العملة الافتراضية').closest('section'));
    expect(screen.getByLabelText('تنسيق التاريخ').closest('section')).toBe(screen.getByLabelText('البلد').closest('section'));

    await user.type(screen.getByLabelText(/اسم النادي/), 'نادي القوة');
    await user.type(screen.getByLabelText('هاتف النادي'), '01001234567');
    await user.click(countrySelector);
    await user.click(screen.getByRole('option', { name: 'السعودية' }));
    await user.click(screen.getByRole('button', { name: 'التالي' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'حساب المالك والاسترداد' })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('setup.validateStep', expect.objectContaining({
      step: 1,
      data: expect.objectContaining({ country: 'SA', timezone: 'Asia/Riyadh' }),
    }));
  });

  it('advances from step 3 using untouched defaults (no tax or starter plan clicks needed)', async () => {
    const user = userEvent.setup();
    installZodBridge();
    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <FirstRunWizard info={INFO} onCompleted={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.type(screen.getByLabelText(/اسم النادي/), 'نادي القوة');
    await user.type(screen.getByLabelText('هاتف النادي'), '01001234567');
    await user.click(screen.getByRole('button', { name: 'التالي' }));
    await screen.findByRole('heading', { level: 2, name: 'حساب المالك والاسترداد' });

    await user.type(screen.getByLabelText('اسم المستخدم'), 'gym.owner');
    await user.type(screen.getByLabelText('الاسم المعروض'), 'مالك النادي');
    await user.type(screen.getByLabelText('كلمة مرور المالك'), 'N7!kQ9-vR2-mX4');
    await user.type(screen.getByLabelText('تأكيد كلمة المرور'), 'N7!kQ9-vR2-mX4');
    await user.click(screen.getByRole('checkbox', { name: /أفهم أن مفتاح الاسترداد/ }));
    await user.click(screen.getByRole('button', { name: 'التالي' }));
    await screen.findByRole('heading', { level: 2, name: 'الخزينة وأساسيات المالية' });

    const taxGroup = screen.getByText('الضريبة الافتراضية').closest('details')!;
    expect(taxGroup.open).toBe(false);
    expect(container.querySelectorAll('input[id$="-code"]')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'التالي' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'حماية البيانات والنسخة الأولى' })).toBeInTheDocument();
    expect(screen.getByText('تغيير مجلد النسخ الاحتياطية').closest('details')!.open).toBe(false);
  });
});
