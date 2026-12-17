import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GymBridge, IpcCommandOutputs } from '@shared/ipc/contracts';
import { ok } from '@shared/errors';
import { UserManagementPanel } from '@renderer/features/home/UserManagementPanel';

const role = { id: 'role-receptionist', key: 'receptionist', nameAr: 'موظف الاستقبال', nameEn: 'Receptionist' };
const listedUsers: IpcCommandOutputs['users.list'] = { users: [], roles: [role] };

describe('UserManagementPanel', () => {
  it('loads accounts, creates a user through the typed bridge, and never receives or displays password hashes', async () => {
    const user = userEvent.setup();
    const invoke = vi.fn(async (command: string) => {
      if (command === 'users.list') return ok(listedUsers);
      if (command === 'users.create') return ok({ userId: 'user-new', username: 'reception.2' });
      return ok({});
    });
    Object.defineProperty(window, 'gym', {
      configurable: true,
      value: { invoke, platform: 'win32', onEvent: () => () => undefined } as unknown as GymBridge,
    });

    render(<UserManagementPanel sessionToken="test-session-token-that-is-long-enough" currentUserId="user-owner" locale="ar" />);
    await screen.findByText('لا توجد حسابات.');
    await user.click(screen.getByRole('button', { name: /إضافة مستخدم/ }));
    await user.type(screen.getByLabelText('اسم المستخدم'), 'reception.2');
    await user.type(screen.getByLabelText('الاسم الظاهر'), 'موظف جديد');
    await user.type(screen.getByLabelText('كلمة مرور مؤقتة'), 'Temp#Reception987');
    await user.click(screen.getByRole('button', { name: 'إنشاء الحساب' }));

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('users.create', expect.objectContaining({
      sessionToken: 'test-session-token-that-is-long-enough', username: 'reception.2', displayName: 'موظف جديد',
      password: 'Temp#Reception987', roleId: 'role-receptionist',
    })));
    expect(await screen.findByRole('status')).toHaveTextContent(/تم إنشاء الحساب/);
    expect(document.body.textContent).not.toContain('$argon2id$');
  });
});
