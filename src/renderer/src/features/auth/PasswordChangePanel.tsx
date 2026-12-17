import { useState, type FormEvent } from 'react';
import { Button, Card, Field, TextInput } from '@renderer/components/ui';
import { callIpc } from '@renderer/lib/bridge';

export function PasswordChangePanel({ sessionToken, username, locale, onChanged }: {
  sessionToken: string; username: string; locale: 'ar' | 'en'; onChanged: (username: string) => void;
}) {
  const ar = locale === 'ar';
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    if (newPassword !== confirmPassword) { setError(ar ? 'كلمتا المرور غير متطابقتين.' : 'The new passwords do not match.'); return; }
    setSaving(true);
    try {
      await callIpc('auth.changePassword', { sessionToken, currentPassword, newPassword });
      onChanged(username);
    } catch (caught) { setError(caught instanceof Error ? caught.message : (ar ? 'تعذر تغيير كلمة المرور.' : 'Could not change password.')); }
    finally { setSaving(false); }
  };
  return <Card className="max-w-2xl space-y-4 p-4 sm:p-5">
    <div><h3 className="font-bold">{ar ? 'تغيير كلمة المرور' : 'Change password'}</h3><p className="mt-1 text-xs leading-5 text-[var(--gym-text-muted)]">{ar ? 'بعد التغيير ستُنهى الجلسات الأخرى، وستحتاج إلى تسجيل الدخول مجددًا.' : 'Other sessions will be revoked and you will need to sign in again after the change.'}</p></div>
    <form onSubmit={(event) => void submit(event)} className="space-y-3">
      <Field label={ar ? 'كلمة المرور الحالية' : 'Current password'} htmlFor="self-current-password" required><TextInput id="self-current-password" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.currentTarget.value)} /></Field>
      <Field label={ar ? 'كلمة المرور الجديدة' : 'New password'} htmlFor="self-new-password" required><TextInput id="self-new-password" type="password" autoComplete="new-password" required maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.currentTarget.value)} /></Field>
      <Field label={ar ? 'تأكيد كلمة المرور الجديدة' : 'Confirm new password'} htmlFor="self-confirm-password" required><TextInput id="self-confirm-password" type="password" autoComplete="new-password" required maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.currentTarget.value)} /></Field>
      {error ? <p role="alert" className="rounded-lg border border-[var(--gym-danger)] p-3 text-sm text-[var(--gym-danger)]">{error}</p> : null}
      <Button type="submit" loading={saving}>{ar ? 'حفظ وتسجيل الخروج' : 'Save and sign out'}</Button>
    </form>
  </Card>;
}
