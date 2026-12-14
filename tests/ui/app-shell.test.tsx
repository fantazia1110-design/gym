import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { BootstrapInfoDto, GymBridge } from '@shared/ipc/contracts';
import { fail, ok } from '@shared/errors';
import App from '@renderer/App';
import { I18nProvider } from '@renderer/i18n/I18nProvider';
import { ThemeProvider } from '@renderer/theme/ThemeProvider';
import { SetupComplete } from '@renderer/features/setup/SetupComplete';

describe('App shell & setup completion edge states', () => {
  it('fails closed with a clear message when the sandboxed Electron bridge is absent (standalone browser)', () => {
    delete window.gym;
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <App />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(screen.getByRole('alert').textContent).toContain('DESKTOP_BRIDGE_UNAVAILABLE');
    expect(screen.getByText(/جسر سطح المكتب غير متاح/)).toBeInTheDocument();
  });

  it('shows a safe Main startup error and recovers through Retry (app.retryStartup)', async () => {
    const user = userEvent.setup();
    const info: BootstrapInfoDto = {
      appVersion: '1.0.0-test', platform: 'win32', gymName: 'نادي القوة', gymNameEn: 'Strength Club',
      setup: {
        setupCompleted: false, setupCompletedAt: null, hasOwner: false, pendingFirstBackup: false, nextStep: 1,
        database: { currentVersion: 7, latestVersion: 7, upToDate: true, integrityOk: true, foreignKeysOk: true },
        firstVerifiedBackupId: null,
      },
      defaultBackupDir: 'D:\\Backups',
      defaults: { currencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', locale: 'en', themeKey: 'light-professional', density: 'compact' },
      catalogs: { currencies: [], paymentMethods: [], incomeCategories: [], expenseCategories: [], themes: [] },
    };
    const invoke = vi.fn(async (command: string) => {
      if (command === 'app.getBootstrap') {
        return fail({ code: 'INTEGRITY_ERROR', message: 'Existing database failed quick_check/foreign_key_check before startup.' });
      }
      if (command === 'app.retryStartup') return ok(info);
      return fail({ code: 'UNKNOWN_COMMAND', message: command });
    });
    window.gym = { platform: 'win32', invoke, onEvent: () => () => undefined } as unknown as GymBridge;

    render(<App />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('INTEGRITY_ERROR');
    expect(alert.textContent).toContain('Existing database failed quick_check');
    expect(invoke).toHaveBeenCalledWith('app.getBootstrap', {});

    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(invoke).toHaveBeenCalledWith('app.retryStartup', {});
    await user.click(await screen.findByRole('button', { name: /Create a new account/ }));
    expect(await screen.findByRole('heading', { name: 'Gym profile & schedule', level: 2 })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dataset['theme']).toBe('light-professional');
    expect(document.documentElement.dataset['density']).toBe('compact');
  });

  it('never reprints a recovery key on resume completion (recoveryKeyAlreadyIssued)', () => {
    render(
      <I18nProvider initialLocale="en">
        <ThemeProvider initialThemeKey="dark-professional">
          <SetupComplete
            result={{
              ownerUserId: 'u-1',
              ownerUsername: 'gym.owner',
              recoveryKey: null,
              recoveryKeyAlreadyIssued: true,
              setupCompletedAt: '2026-12-09T20:00:00.000Z',
              preflight: {
                currentVersion: 7, latestVersion: 7, appliedCount: 7, upToDate: true,
                seed: { roles: 8, permissions: 140, businessRules: 12, themes: 9, modules: 22 },
                integrity: { integrityOk: true, foreignKeysOk: true, quickCheckMs: 1, fullCheckMs: 2 },
              },
              backup: {
                recordId: 'b-1', fileName: 'b.sqlite', filePath: '/backups/b.sqlite',
                manifestPath: '/backups/b.sqlite.manifest.json', sizeBytes: 4096, sha256: 'f'.repeat(64),
                dbSchemaVersion: 3, integrityOk: true, foreignKeysOk: true, durationMs: 5,
              },
            }}
            onContinue={() => undefined}
          />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(screen.getByText(/recovery key was already issued on the first attempt and was not reissued/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy recovery key' })).not.toBeInTheDocument();
    expect(screen.getByText('integrity_check: OK')).toBeInTheDocument();
    expect(screen.getByText('foreign_key_check: OK')).toBeInTheDocument();
  });
});
