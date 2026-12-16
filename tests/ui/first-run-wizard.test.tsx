import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  wizardStep1Schema,
  wizardStep2Schema,
  wizardStep3Schema,
  wizardStep4Schema,
  wizardStep5Schema,
} from '@shared/setup/wizard';
import type { BootstrapInfoDto, FirstRunResultDto, GymBridge, SetupPreflightDto } from '@shared/ipc/contracts';
import { BUILT_IN_THEMES } from '@shared/design-tokens';
import { fail, ok } from '@shared/errors';
import { FirstRunWizard } from '@renderer/features/setup/FirstRunWizard';
import { LocalAccountWelcome } from '@renderer/features/setup/LocalAccountWelcome';
import { I18nProvider } from '@renderer/i18n/I18nProvider';
import { ThemeProvider } from '@renderer/theme/ThemeProvider';

const PREFLIGHT: SetupPreflightDto = {
  currentVersion: 9, latestVersion: 9, appliedCount: 9, upToDate: true,
  seed: { roles: 8, permissions: 140, businessRules: 12, themes: 9, modules: 22 },
  integrity: { integrityOk: true, foreignKeysOk: true, quickCheckMs: 1.2, fullCheckMs: 1.9 },
};

const COMPLETE_RESULT: FirstRunResultDto = {
  ownerUserId: 'u-owner-1',
  ownerUsername: 'gym.owner',
  recoveryKey: '01234-56789-ABCDE-FGHJK-MNPQRS',
  recoveryKeyAlreadyIssued: false,
  setupCompletedAt: '2026-12-09T20:00:00.000Z',
  preflight: PREFLIGHT,
  backup: {
    recordId: 'b-first-1',
    fileName: 'gym-backup-20261209-200000Z-b-first-.sqlite',
    filePath: '/backups/gym-backup-20261209-200000Z-b-first-.sqlite',
    manifestPath: '/backups/gym-backup-20261209-200000Z-b-first-.sqlite.manifest.json',
    sizeBytes: 1_240_064,
    sha256: 'a'.repeat(64),
    dbSchemaVersion: 3,
    integrityOk: true,
    foreignKeysOk: true,
    durationMs: 42.5,
  },
};

function makeInfo(overrides: Partial<BootstrapInfoDto['setup']> = {}): BootstrapInfoDto {
  return {
    appVersion: '1.0.0-test',
    platform: 'win32',
    gymName: 'نادي القوة',
    gymNameEn: 'Strength Club',
    setup: {
      setupCompleted: false, setupCompletedAt: null, hasOwner: false, pendingFirstBackup: false, nextStep: 1,
      database: { currentVersion: 9, latestVersion: 9, upToDate: true, integrityOk: true, foreignKeysOk: true },
      firstVerifiedBackupId: null,
      ...overrides,
    },
    defaultBackupDir: 'C:\\Users\\Owner\\GymManagementBackups',
    defaults: { currencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', locale: 'ar', themeKey: 'dark-professional', density: 'comfortable' },
    catalogs: {
      currencies: [{ code: 'EGP', nameAr: 'جنيه مصري', nameEn: 'Egyptian Pound', symbol: 'EGP', symbolAr: 'ج.م', fractionDigits: 2, isBase: true, isActive: true }],
      paymentMethods: [
        { code: 'cash', name: 'نقدي', nameEn: 'Cash', kind: 'cash', requiresReference: false, isActive: true },
        { code: 'card', name: 'بطاقة بنكية', nameEn: 'Bank card', kind: 'card', requiresReference: false, isActive: true },
        { code: 'instapay', name: 'إنستاباي', nameEn: 'InstaPay', kind: 'instapay', requiresReference: true, isActive: false },
        { code: 'wallet', name: 'محفظة إلكترونية', nameEn: 'Mobile wallet', kind: 'wallet', requiresReference: true, isActive: false },
        { code: 'bank_transfer', name: 'تحويل بنكي', nameEn: 'Bank transfer', kind: 'bank_transfer', requiresReference: true, isActive: false },
      ],
      incomeCategories: [],
      expenseCategories: [],
      themes: BUILT_IN_THEMES.map((t) => ({ key: t.key, name: t.name, nameAr: t.nameAr, mode: t.mode, isDefault: t.key === 'dark-professional' })),
    },
  };
}

function installBridge(options: { failBackup?: boolean; invalidResumePassword?: string; onComplete?: (payload: unknown) => void; backupDirectory?: string | null } = {}) {
  const invoke = vi.fn(async (command: string, payload: unknown) => {
    if (command === 'setup.validateStep') {
      const { step, data } = payload as { step: 1 | 2 | 3 | 4 | 5; data: unknown };
      const schema = { 1: wizardStep1Schema, 2: wizardStep2Schema, 3: wizardStep3Schema, 4: wizardStep4Schema, 5: wizardStep5Schema }[step];
      const parsed = schema.safeParse(data);
      if (!parsed.success) {
        return ok({ valid: false, fields: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      }
      return ok({ valid: true, fields: [], normalized: parsed.data });
    }
    if (command === 'setup.chooseBackupDirectory') return ok(options.backupDirectory ?? 'D:\\GymBackups');
    if (command === 'setup.preflight') return ok(PREFLIGHT);
    if (command === 'setup.resumeFirstBackup') {
      const resumePayload = payload as { password: string };
      if (resumePayload.password === options.invalidResumePassword) {
        return fail({ code: 'INVALID_CREDENTIALS', message: 'Owner password does not match the pending setup account.' });
      }
      options.onComplete?.(payload);
      return ok({ ...COMPLETE_RESULT, recoveryKey: null, recoveryKeyAlreadyIssued: true });
    }
    if (command === 'setup.complete') {
      options.onComplete?.(payload);
      if (options.failBackup) {
        return fail({ code: 'BACKUP_FAILED', message: 'Insufficient free disk space in backup destination.' });
      }
      return ok(COMPLETE_RESULT);
    }
    return fail({ code: 'UNKNOWN_COMMAND', message: `Unexpected ${command}` });
  });
  window.gym = { platform: 'win32', invoke, onEvent: () => () => undefined } as unknown as GymBridge;
  return { invoke };
}

function renderWizard(info = makeInfo(), onCompleted = vi.fn()) {
  render(
    <I18nProvider initialLocale="ar">
      <ThemeProvider initialThemeKey="dark-professional">
        <FirstRunWizard info={info} onCompleted={onCompleted} />
      </ThemeProvider>
    </I18nProvider>,
  );
  return { onCompleted };
}

async function advanceThroughSteps(user: ReturnType<typeof userEvent.setup>) {
  // Step 1: blocked while required name/phone empty.
  await user.click(screen.getByRole('button', { name: 'التالي' }));
  expect(await screen.findByLabelText(/اسم النادي/)).toHaveAttribute('aria-invalid', 'true');
  await user.type(screen.getByLabelText(/اسم النادي/), 'نادي القوة');
  await user.type(screen.getByLabelText('هاتف النادي'), '01001234567');
  await user.click(screen.getByRole('button', { name: 'التالي' }));
  expect(await screen.findByRole('heading', { name: 'حساب المالك والاسترداد', level: 2 })).toBeInTheDocument();

  // Step 2: show friendly Arabic guidance instead of raw Zod/English validation text.
  await user.type(screen.getByLabelText('اسم المستخدم'), '1a');
  await user.type(screen.getByLabelText('الاسم المعروض'), 'مالك النادي');
  await user.type(screen.getByLabelText('كلمة مرور المالك'), 'short');
  await user.type(screen.getByLabelText('تأكيد كلمة المرور'), 'short');
  await user.click(screen.getByRole('button', { name: 'التالي' }));
  expect(await screen.findByText(/استخدم 3 إلى 32 خانة/)).toBeInTheDocument();
  expect(screen.getByText('كلمة المرور تحتاج إلى 8 أحرف على الأقل.')).toBeInTheDocument();
  expect(screen.getByText('راجع البيانات')).toBeInTheDocument();
  expect(screen.queryByText('VALIDATION_ERROR')).not.toBeInTheDocument();
  expect(screen.queryByText(/Username must start|Too small:/)).not.toBeInTheDocument();
  await user.clear(screen.getByLabelText('اسم المستخدم'));
  await user.type(screen.getByLabelText('اسم المستخدم'), 'gym.owner');
  await user.clear(screen.getByLabelText('كلمة مرور المالك'));
  await user.clear(screen.getByLabelText('تأكيد كلمة المرور'));
  await user.type(screen.getByLabelText('كلمة مرور المالك'), 'simple123');
  await user.type(screen.getByLabelText('تأكيد كلمة المرور'), 'simple124');
  await user.click(screen.getByRole('button', { name: 'التالي' }));
  expect(await screen.findByText('تأكيد كلمة المرور غير متطابق.')).toBeInTheDocument();
  await user.clear(screen.getByLabelText('تأكيد كلمة المرور'));
  await user.type(screen.getByLabelText('تأكيد كلمة المرور'), 'simple123');
  await user.click(screen.getByRole('checkbox', { name: /أفهم أن مفتاح الاسترداد/ }));
  await user.click(screen.getByRole('button', { name: 'التالي' }));
  expect(await screen.findByRole('heading', { name: 'الخزينة وأساسيات المالية', level: 2 })).toBeInTheDocument();

  // Step 3: exact minor-unit conversions + starter plan.
  await user.clear(screen.getByLabelText(/الرصيد الافتتاحي/));
  await user.type(screen.getByLabelText(/الرصيد الافتتاحي/), '2,500.75');
  await user.clear(screen.getByLabelText(/نسبة الضريبة/));
  await user.type(screen.getByLabelText(/نسبة الضريبة/), '14');
  for (const methodName of ['نقدي', 'بطاقة بنكية', 'إنستاباي', 'محفظة إلكترونية', 'تحويل بنكي']) {
    const method = screen.getByRole('checkbox', { name: new RegExp(methodName) });
    expect(method).toBeChecked();
    expect(method).toBeDisabled();
  }
  await user.click(screen.getByRole('button', { name: '+ إضافة خطة اشتراك أولية' }));
  await user.type(screen.getByLabelText('كود الخطة'), 'monthly');
  await user.type(screen.getByLabelText('اسم الخطة'), 'اشتراك شهري');
  await user.type(screen.getByLabelText(/السعر/), '800');
  await user.click(screen.getByRole('button', { name: 'التالي' }));

  // Step 4: preflight shown; local-only confirmation required.
  expect(await screen.findByRole('heading', { name: 'حماية البيانات والنسخة الأولى', level: 2 })).toBeInTheDocument();
  expect(await screen.findByText('قاعدة البيانات سليمة وجاهزة.')).toBeInTheDocument();
  await user.click(screen.getByText('عرض التفاصيل الفنية'));
  expect(await screen.findByText('Schema v9 / v9')).toBeInTheDocument();
  await user.click(screen.getByText('تغيير مجلد النسخ الاحتياطية'));
  await user.click(screen.getByRole('button', { name: 'استعراض المجلدات' }));
  expect(screen.getByLabelText('مجلد النسخ الاحتياطية')).toHaveValue('D:\\GymBackups');
  await user.click(screen.getByRole('button', { name: 'التالي' }));
  expect(screen.getByRole('heading', { name: 'حماية البيانات والنسخة الأولى', level: 2 })).toBeInTheDocument();
  await user.click(screen.getByRole('checkbox', { name: /أؤكد أن قاعدة البيانات تعمل/ }));
  await user.click(screen.getByRole('button', { name: 'التالي' }));
  expect(await screen.findByRole('heading', { name: 'المظهر واللغة الافتراضية', level: 2 })).toBeInTheDocument();
}

describe('FirstRunWizard UI', () => {
  it('walks all 5 steps with real Zod validation, exact minor conversion, live theme preview, and one-time recovery display', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    let submitted: unknown;
    const { invoke } = installBridge({ onComplete: (p) => { submitted = p; } });
    const { onCompleted } = renderWizard();
    expect(screen.queryByText('لم نعثر على حساب محفوظ على هذا الجهاز')).not.toBeInTheDocument();
    const logo = new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'club-logo.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('شعار النادي'), logo);
    expect(await screen.findByAltText('معاينة شعار النادي')).toBeInTheDocument();

    await advanceThroughSteps(user);

    const group = screen.getByRole('radiogroup', { name: 'المظهر الأولي' });
    await user.click(within(group).getByRole('radio', { name: /Light Professional/ }));
    expect(document.documentElement.dataset['theme']).toBe('light-professional');
    expect(document.documentElement.dataset['mode']).toBe('light');

    await user.click(screen.getByLabelText('لغة الواجهة'));
    await user.click(screen.getByRole('option', { name: 'English (LTR)' }));
    expect(document.documentElement.dir).toBe('ltr');
    await user.click(screen.getByRole('button', { name: 'Complete setup' }));

    const keyOutput = await screen.findByLabelText('Owner recovery key');
    expect(keyOutput).toHaveTextContent('01234-56789-ABCDE-FGHJK-MNPQRS');
    expect(screen.getByTestId('backup-sha256')).toHaveTextContent('a'.repeat(64));
    expect(invoke.mock.calls.filter(([c]) => c === 'setup.complete')).toHaveLength(1);
    expect(submitted).toMatchObject({
      profile: { name: 'نادي القوة', country: 'EG', defaultCurrencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'dd/MM/yyyy', logoImageDataUrl: expect.stringMatching(/^data:image\/png;base64,/) },
      owner: { username: 'gym.owner', password: 'simple123', recoveryKeySaved: true },
      finance: {
        openingBalanceMinor: 250075,
        defaultTaxBps: 1400,
        paymentMethodCodes: ['cash', 'card', 'instapay', 'wallet', 'bank_transfer'],
        initialPlans: [{ code: 'MONTHLY', name: 'اشتراك شهري', kind: 'monthly', priceMinor: 80000 }],
      },
      database: { backupDirectory: 'D:\\GymBackups', confirmedLocalOnlyDatabase: true },
      appearance: { themeKey: 'light-professional', locale: 'en', density: 'comfortable' },
    });

    await user.click(screen.getByRole('button', { name: 'Copy recovery key' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('01234-56789-ABCDE-FGHJK-MNPQRS'));
    await user.click(screen.getByRole('button', { name: 'Continue to sign in' }));
    expect(onCompleted).toHaveBeenCalledWith(COMPLETE_RESULT);
  });

  it('surfaces backup failure visibly on step 4 instead of claiming completion', async () => {
    const user = userEvent.setup();
    installBridge({ failBackup: true });
    renderWizard();
    await advanceThroughSteps(user);
    await user.click(screen.getByRole('button', { name: 'إتمام الإعداد' }));
    expect(await screen.findByRole('heading', { name: 'حماية البيانات والنسخة الأولى', level: 2 })).toBeInTheDocument();
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => a.textContent?.includes('Insufficient free disk space'))).toBe(true);
    expect(screen.queryByTestId('backup-sha256')).not.toBeInTheDocument();
  });

  it('resumes pending first-backup setup directly on step 4 without validating empty owner identity fields', () => {
    installBridge();
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <FirstRunWizard
            info={makeInfo({ hasOwner: true, pendingFirstBackup: true, nextStep: 4 })}
            onCompleted={vi.fn()}
          />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(screen.getByRole('heading', { name: 'حماية البيانات والنسخة الأولى', level: 2 })).toBeInTheDocument();
    expect(screen.getAllByText('يوجد إعداد محفوظ بانتظار إتمام النسخة الاحتياطية الأولى. أدخل كلمة مرور المالك نفسها وأكمل الخطوة الرابعة.').length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('اسم المستخدم')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('الاسم المعروض')).not.toBeInTheDocument();
    expect(screen.getByLabelText('كلمة مرور المالك')).toHaveAttribute('id', 'resume-owner-password');
  });

  it('switches an already-mounted wizard to step 4 as soon as bootstrap reports a pending first backup', () => {
    installBridge();
    const onCompleted = vi.fn();
    const { rerender } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <FirstRunWizard info={makeInfo()} onCompleted={onCompleted} />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(screen.getByRole('heading', { name: 'بيانات الجيم والمواعيد', level: 2 })).toBeInTheDocument();

    rerender(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <FirstRunWizard info={makeInfo({ hasOwner: true, pendingFirstBackup: true, nextStep: 4 })} onCompleted={onCompleted} />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(screen.getByRole('heading', { name: 'حماية البيانات والنسخة الأولى', level: 2 })).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '80');
    expect(screen.getByLabelText('كلمة مرور المالك')).toHaveAttribute('id', 'resume-owner-password');
  });

  it('offers existing-local-account and new-account choices and explains missing prior data', async () => {
    const user = userEvent.setup();
    const onCreateAccount = vi.fn();
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <LocalAccountWelcome onCreateAccount={onCreateAccount} />
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole('button', { name: /لدي حساب سابق على هذا الجهاز/ }));
    expect(await screen.findByText(/لم نعثر على بيانات الحساب السابق/)).toBeInTheDocument();
    expect(screen.getByText(/لا تتم مزامنتها عبر السحابة/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /إنشاء حساب جديد على هذا الجهاز/ }));
    expect(onCreateAccount).toHaveBeenCalledOnce();
  });

  it('validates the saved Owner password and resumes only the pending backup', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    const { invoke } = installBridge({ invalidResumePassword: 'wrong-password', onComplete });
    renderWizard(makeInfo({ hasOwner: true, pendingFirstBackup: true, nextStep: 4 }));

    await user.type(screen.getByLabelText('كلمة مرور المالك'), 'wrong-password');
    await user.click(screen.getByRole('checkbox', { name: /أؤكد أن قاعدة البيانات تعمل/ }));
    await user.click(screen.getByRole('button', { name: 'إتمام الإعداد' }));
    expect(await screen.findByText('كلمة المرور لا تطابق حساب المالك المحفوظ.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('كلمة مرور المالك'));
    await user.type(screen.getByLabelText('كلمة مرور المالك'), 'the-saved-owner-password');
    await user.click(screen.getByRole('button', { name: 'إتمام الإعداد' }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
      password: 'the-saved-owner-password',
      confirmedLocalOnlyDatabase: true,
    })));
    expect(invoke).toHaveBeenCalledWith('setup.resumeFirstBackup', expect.anything());
    expect(await screen.findByRole('heading', { name: 'اكتمل الإعداد بنجاح' })).toBeInTheDocument();
  });
});
