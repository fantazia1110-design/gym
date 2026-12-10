import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_THEMES } from '@shared/design-tokens';
import { ok } from '@shared/errors';
import type { AuthResultDto, BackupRecordDto, BootstrapInfoDto, GymBridge } from '@shared/ipc/contracts';
import {
  BrandLockup,
  BrandMark,
  Button,
  Checkbox,
  Field,
  LanguageToggle,
  PasswordChecklist,
  PasswordStrengthBar,
  SelectInput,
  TextInput,
} from '@renderer/components/ui';
import { FirstRunWizard } from '@renderer/features/setup/FirstRunWizard';
import { WorkspaceHome } from '@renderer/features/home/WorkspaceHome';
import { I18nProvider } from '@renderer/i18n/I18nProvider';
import { ThemeProvider } from '@renderer/theme/ThemeProvider';

function makeInfo(completed: boolean): BootstrapInfoDto {
  return {
    appVersion: '1.0.0-test',
    platform: 'browser-preview',
    gymName: 'نادي القوة',
    gymNameEn: 'Strength Club',
    setup: {
      setupCompleted: completed,
      setupCompletedAt: completed ? '2026-12-09T20:00:00.000Z' : null,
      hasOwner: completed,
      pendingFirstBackup: false,
      nextStep: completed ? 5 : 1,
      database: { currentVersion: 3, latestVersion: 3, upToDate: true, integrityOk: true, foreignKeysOk: true },
      firstVerifiedBackupId: completed ? 'b-1' : null,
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
}

const BACKUPS: BackupRecordDto[] = [
  {
    id: 'b-2', fileName: 'gym-backup-manual.sqlite', filePath: '/backups/gym-backup-manual.sqlite', directory: '/backups',
    triggerType: 'manual', status: 'verified', sizeBytes: 2_048_000, sha256: 'b'.repeat(64), dbSchemaVersion: 3,
    integrityOk: true, foreignKeysOk: true, isPinned: true, verifiedAt: '2026-12-09T21:00:00.000Z',
    completedAt: '2026-12-09T21:00:00.000Z', errorSafe: null, existsOnDisk: true,
  },
  {
    id: 'b-1', fileName: 'gym-backup-first.sqlite', filePath: '/backups/gym-backup-first.sqlite', directory: '/backups',
    triggerType: 'first_run', status: 'verified', sizeBytes: 1_800_000, sha256: 'a'.repeat(64), dbSchemaVersion: 3,
    integrityOk: true, foreignKeysOk: true, isPinned: false, verifiedAt: '2026-12-09T20:00:00.000Z',
    completedAt: '2026-12-09T20:00:00.000Z', errorSafe: null, existsOnDisk: true,
  },
];

function makeAuth(): AuthResultDto {
  return {
    token: 'tok-design-system',
    session: {
      id: 'sess-design-1', createdAt: '2026-12-09T20:30:00.000Z', lastActivityAt: '2026-12-09T20:30:00.000Z',
      idleExpiresAt: '2026-12-09T20:50:00.000Z', expiresAt: '2026-12-10T08:30:00.000Z', locked: false,
    },
    user: { id: 'u-1', username: 'gym.owner', displayName: 'مالك النادي', roleKey: 'owner', roleNameAr: 'المالك', roleNameEn: 'Owner', permissions: [], mustChangePassword: false },
  };
}

describe('Modern design system primitives & shell integrity', () => {
  it('keeps accessible names exact with aside badges, hides decorative icons, and toggles real controls', async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <div>
            <BrandLockup title="نظام إدارة الجيم" subtitle="محلي" />
            <BrandMark />
            <LanguageToggle />
            <Field label="الاسم بالإنجليزية" htmlFor="ds-name" optionalBadge="اختياري">
              <TextInput id="ds-name" />
            </Field>
            <Field label="هاتف النادي" htmlFor="ds-phone" required labelAside={<span>hint-icon</span>} error="رقم غير صالح">
              <TextInput id="ds-phone" aria-invalid="true" />
            </Field>
            <Checkbox framed label="تثبيت النسخة ضد التهذيب" defaultChecked={false} />
            <SelectInput aria-label="كثافة العرض" defaultValue="comfortable">
              <option value="compact">مدمجة</option>
              <option value="comfortable">مريحة</option>
            </SelectInput>
          </div>
        </ThemeProvider>
      </I18nProvider>,
    );

    // Optional/aside affordances live outside <label>: accessible name stays exact.
    expect(screen.getByLabelText('الاسم بالإنجليزية')).toBeInTheDocument();
    expect(screen.getByText('اختياري')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('رقم غير صالح');

    const pin = screen.getByRole('checkbox', { name: 'تثبيت النسخة ضد التهذيب' });
    expect(pin).toHaveClass('gym-checkbox');
    await user.click(pin);
    expect(pin).toBeChecked();

    await user.selectOptions(screen.getByRole('combobox', { name: 'كثافة العرض' }), 'compact');
    expect(screen.getByRole('combobox', { name: 'كثافة العرض' })).toHaveValue('compact');

    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.dir).toBe('ltr');
    expect(screen.getByRole('button', { name: 'العربية' })).toBeInTheDocument();
  });

  it('updates password strength segments and checklist live without replacing Main validation', () => {
    function Probe() {
      return (
        <I18nProvider initialLocale="ar">
          <PasswordStrengthBar password="N7!kQ9-vR2-mX4" confirm="N7!kQ9-vR2-mX4" />
          <PasswordChecklist password="N7!kQ9-vR2-mX4" confirm="N7!kQ9-vR2-mX4" />
          <Button loading>حفظ</Button>
        </I18nProvider>
      );
    }
    render(<Probe />);
    const list = screen.getByRole('list', { name: 'Password checklist' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    for (const item of items) expect(item.className).toContain('success-soft');
    const busyBtn = screen.getByRole('button', { name: /حفظ/ });
    expect(busyBtn).toBeDisabled();
    expect(busyBtn).toHaveAttribute('aria-busy', 'true');
  });

  it('renders a single wizard stepper & single step h2 (no duplicate hidden mobile/desktop controls)', () => {
    window.gym = { platform: 'browser-preview', invoke: vi.fn(), onEvent: () => () => undefined } as unknown as GymBridge;
    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <FirstRunWizard info={makeInfo(false)} onCompleted={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    const lists = screen.getAllByRole('list', { name: 'الإعداد الأول للنظام' });
    expect(lists).toHaveLength(1);
    const stepButtons = within(lists[0]!).getAllByRole('button');
    expect(stepButtons).toHaveLength(5);
    expect(stepButtons.filter((b) => b.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'التالي' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'English' })).toHaveLength(1);
    expect(container.querySelectorAll('h2')).toHaveLength(1);
  });

  it('renders real KPI stats & valid section anchors in WorkspaceHome with zero dead planned-module buttons', async () => {
    window.gym = {
      platform: 'browser-preview',
      invoke: vi.fn(async (cmd: string) => (cmd === 'backups.list' ? ok(BACKUPS) : ok({}))),
      onEvent: () => () => undefined,
    } as unknown as GymBridge;
    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <WorkspaceHome info={makeInfo(true)} auth={makeAuth()} onLocked={vi.fn()} onLoggedOut={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(await screen.findByText('gym-backup-manual.sqlite')).toBeInTheDocument();
    // Backup rows use localized labels rather than raw enum tokens.
    expect(screen.getAllByText('موثّقة').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('يدوية')).toBeInTheDocument();
    expect(screen.getByText('الإعداد الأول')).toBeInTheDocument();
    expect(screen.getByText('مثبّتة')).toBeInTheDocument();
    expect(screen.queryByText('not on disk')).not.toBeInTheDocument();
    expect(screen.queryByText('pinned')).not.toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'انتقال مباشر إلى الأقسام الفعّالة' });
    for (const link of within(nav).getAllByRole('link')) {
      const href = link.getAttribute('href')!;
      expect(href.startsWith('#')).toBe(true);
      expect(container.querySelector(href), `target for ${href}`).not.toBeNull();
    }

    // Planned roadmap items are informative rows, never clickable dead buttons.
    for (const label of ['المستخدمون والأدوار', 'الأعضاء والاشتراكات', 'الحضور والدخول', 'المالية والخزينة', 'الاستعادة الكاملة وGFS']) {
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: new RegExp(label) })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: new RegExp(label) })).not.toBeInTheDocument();
    }

    const overview = container.querySelector('#home-overview')!;
    expect(within(overview as HTMLElement).getByText('v3')).toBeInTheDocument();
    expect(within(overview as HTMLElement).getByText('2')).toBeInTheDocument();
    expect(within(overview as HTMLElement).getByText('1')).toBeInTheDocument();
    expect(within(overview as HTMLElement).getByText('2000.0')).toBeInTheDocument();
  });
});
