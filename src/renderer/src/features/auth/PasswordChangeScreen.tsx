import { useState, type FormEvent } from 'react';
import type { AuthResultDto } from '@shared/ipc/contracts';
import { Button, Card, Field, TextInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc } from '@renderer/lib/bridge';

export function PasswordChangeScreen({ auth, onChanged }: { auth: AuthResultDto; onChanged: (username: string) => void }) {
  const { locale } = useI18n();
  const ar = locale === 'ar';
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError(ar ? 'كلمتا المرور غير متطابقتين.' : 'The new passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await callIpc('auth.changePassword', { sessionToken: auth.token, currentPassword, newPassword });
      onChanged(auth.user.username);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : (ar ? 'تعذر تغيير كلمة المرور.' : 'Could not change password.'));
    } finally { setBusy(false); }
  };

  return <main className="flex min-h-screen items-center justify-center bg-[var(--gym-surface)] p-4" dir={ar ? 'rtl' : 'ltr'}>
    <Card className="w-full max-w-lg space-y-5 p-5 sm:p-7">
      <div><h1 className="text-xl font-extrabold">{ar ? 'يجب تغيير كلمة المرور' : 'Change your password'}</h1><p className="mt-2 text-sm leading-6 text-[var(--gym-text-muted)]">{ar ? `مرحبًا ${auth.user.displayName}، غيّر كلمة المرور المؤقتة للمتابعة. بعد الحفظ ستحتاج إلى تسجيل الدخول بكلمة المرور الجديدة.` : `Hello ${auth.user.displayName}. Change your temporary password to continue. You will sign in again with the new password after saving.`}</p></div>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <Field label={ar ? 'كلمة المرور الحالية / المؤقتة' : 'Current / temporary password'} htmlFor="password-current" required><TextInput id="password-current" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.currentTarget.value)} /></Field>
        <Field label={ar ? 'كلمة المرور الجديدة' : 'New password'} htmlFor="password-new" required><TextInput id="password-new" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.currentTarget.value)} /></Field>
        <Field label={ar ? 'تأكيد كلمة المرور الجديدة' : 'Confirm new password'} htmlFor="password-confirm" required><TextInput id="password-confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.currentTarget.value)} /></Field>
        {error ? <p role="alert" className="rounded-lg border border-[var(--gym-danger)] p-3 text-sm text-[var(--gym-danger)]">{error}</p> : null}
        <Button type="submit" className="w-full" loading={busy}>{ar ? 'حفظ كلمة المرور' : 'Save password'}</Button>
      </form>
      <p className="text-xs leading-5 text-[var(--gym-text-muted)]">{ar ? 'لا يمكن لأي شخص عرض كلمة المرور بعد حفظها؛ تُخزّن كتجزئة آمنة.' : 'No one can view your password after saving; it is stored as a secure hash.'}</p>
    </Card>
  </main>;
}
