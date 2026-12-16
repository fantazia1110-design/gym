import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GymBridge, LicenseStatusDto } from '@shared/ipc/contracts';
import { LicenseActivation } from '@renderer/features/licensing/LicenseActivation';
import { I18nProvider } from '@renderer/i18n/I18nProvider';

const BLOCKED: LicenseStatusDto = {
  enforced: true,
  canUse: false,
  status: 'blocked',
  licenseId: '4c40f7d5-ffb1-4a29-9b24-2781d9034004',
  licenseType: 'lifetime',
  validUntil: '2027-01-01T00:00:00.000Z',
  message: 'تم إيقاف اشتراك هذا الجيم. تم قفل البرنامج؛ تواصل مع المطور.',
};
const ACTIVE: LicenseStatusDto = {
  ...BLOCKED,
  canUse: true,
  status: 'active',
  licenseId: '58f67f5e-9390-4cf4-bc38-7410e70662c3',
  message: null,
};

function Harness() {
  const [status, setStatus] = useState(BLOCKED);
  return <LicenseActivation status={status} onStatus={setStatus} />;
}

function installLicenseBridge(activate: (code: string) => Promise<LicenseStatusDto>) {
  window.gym = {
    platform: 'win32',
    license: {
      getState: vi.fn(async () => BLOCKED),
      activate: vi.fn(activate),
      onState: vi.fn(() => () => undefined),
    },
    updates: {} as GymBridge['updates'],
    invoke: vi.fn(),
    onEvent: vi.fn(() => () => undefined),
  } as unknown as GymBridge;
}

describe('License activation screen', () => {
  it('lets a blocked customer enter a fresh code and replaces the blocked local license state', async () => {
    const user = userEvent.setup();
    const activate = vi.fn(async (_code: string) => ACTIVE);
    installLicenseBridge(activate);

    render(
      <I18nProvider initialLocale="ar">
        <Harness activate={activate} />
      </I18nProvider>,
    );

    expect(screen.getByText(/تم إيقاف الترخيص/)).toBeInTheDocument();
    expect(screen.getByLabelText('رمز التفعيل')).toBeInTheDocument();
    const code = 'ABCD1234EFGH5678IJKL9012';
    await user.type(screen.getByLabelText('رمز التفعيل'), code);
    await user.click(screen.getByRole('button', { name: 'تفعيل ومتابعة' }));

    await waitFor(() => expect(activate).toHaveBeenCalledWith(code));
    expect(screen.queryByLabelText('رمز التفعيل')).not.toBeInTheDocument();
  });
});
