import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GymBridge } from '@shared/ipc/contracts';
import { EditMenu } from '@renderer/components/ui/EditMenu';

describe('EditMenu', () => {
  it('opens the native edit popup from the workspace top bar button', async () => {
    const user = userEvent.setup();
    const open = vi.fn(async () => true);
    window.gym = { edit: { open } } as unknown as GymBridge;

    render(<EditMenu locale="ar" />);
    await user.click(screen.getByRole('button', { name: 'قائمة التحرير' }));

    expect(open).toHaveBeenCalledOnce();
  });
});
