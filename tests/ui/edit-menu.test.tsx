import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GymBridge } from '@shared/ipc/contracts';
import { EditMenu } from '@renderer/components/ui/EditMenu';
import { WindowHeader } from '@renderer/components/ui/WindowHeader';
import { I18nProvider } from '@renderer/i18n/I18nProvider';

describe('EditMenu', () => {
  it('opens the native edit popup from the application title header button', async () => {
    const user = userEvent.setup();
    const open = vi.fn(async () => true);
    window.gym = { edit: { open } } as unknown as GymBridge;

    render(<EditMenu locale="ar" />);
    await user.click(screen.getByRole('button', { name: 'قائمة التحرير' }));

    expect(open).toHaveBeenCalledOnce();
  });

  it('places the edit button inside the application title header', () => {
    render(
      <I18nProvider initialLocale="ar">
        <WindowHeader />
      </I18nProvider>,
    );

    const header = screen.getByRole('banner', { name: 'شريط نافذة التطبيق' });
    expect(within(header).getByRole('button', { name: 'قائمة التحرير' })).toBeInTheDocument();
    expect(within(header).getByText('GYMORA | جيمورا')).toBeInTheDocument();
  });
});
