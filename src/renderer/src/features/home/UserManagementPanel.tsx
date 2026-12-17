import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, RefreshCw, UserPlus, Users } from 'lucide-react';
import type { IpcCommandOutputs } from '@shared/ipc/contracts';
import { Badge, Button, Card, Field, SelectInput, TextInput } from '@renderer/components/ui';
import { callIpc } from '@renderer/lib/bridge';

type Locale = 'ar' | 'en';
type UserRow = IpcCommandOutputs['users.list']['users'][number];
type RoleRow = IpcCommandOutputs['users.list']['roles'][number];
type Props = { sessionToken: string; currentUserId: string; locale: Locale };
type Draft = Pick<UserRow, 'displayName' | 'roleId' | 'status' | 'phone' | 'email'>;

export function UserManagementPanel({ sessionToken, currentUserId, locale }: Props) {
  const ar = locale === 'ar';
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [resetFor, setResetFor] = useState<UserRow | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await callIpc('users.list', { sessionToken });
      setUsers(result.users);
      setRoles(result.roles);
      setDrafts(Object.fromEntries(result.users.map((user) => [user.id, {
        displayName: user.displayName, roleId: user.roleId, status: user.status === 'active' ? 'active' : 'disabled',
        phone: user.phone, email: user.email,
      }])));
      setRoleId((previous) => previous || result.roles.find((role) => role.key === 'receptionist')?.id || result.roles[0]?.id || '');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : (ar ? 'تعذر تحميل الحسابات.' : 'Could not load accounts.'));
    } finally {
      setLoading(false);
    }
  }, [sessionToken, ar]);

  useEffect(() => { void load(); }, [load]);

  const saveUser = async (event: FormEvent, user: UserRow) => {
    event.preventDefault();
    const draft = drafts[user.id];
    if (!draft) return;
    setSaving(true); setError(''); setNotice('');
    try {
      await callIpc('users.update', {
        sessionToken, userId: user.id, displayName: draft.displayName, roleId: draft.roleId,
        status: draft.status === 'disabled' ? 'disabled' : 'active',
        ...(draft.phone ? { phone: draft.phone } : {}), ...(draft.email ? { email: draft.email } : {}),
      });
      setNotice(ar ? 'تم حفظ بيانات الحساب. قد يُطلب من المستخدم تسجيل الدخول مجددًا بعد تغيير الدور أو الحالة.' : 'Account saved. The user may need to sign in again after a role or status change.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : (ar ? 'تعذر حفظ الحساب.' : 'Could not save account.'));
    } finally { setSaving(false); }
  };

  const createUser = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    try {
      await callIpc('users.create', {
        sessionToken, username, displayName, password, roleId,
        ...(phone ? { phone } : {}), ...(email ? { email } : {}),
      });
      setUsername(''); setDisplayName(''); setPassword(''); setPhone(''); setEmail(''); setCreateOpen(false);
      setNotice(ar ? 'تم إنشاء الحساب. كلمة المرور تُخزّن كتجزئة آمنة، ولا يمكن عرضها لاحقًا.' : 'Account created. The password is stored as a secure hash and cannot be viewed later.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : (ar ? 'تعذر إنشاء الحساب.' : 'Could not create account.'));
    } finally { setSaving(false); }
  };

  const resetUserPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!resetFor) return;
    setSaving(true); setError(''); setNotice('');
    try {
      await callIpc('users.resetPassword', { sessionToken, userId: resetFor.id, newPassword: resetPassword });
      setNotice(ar ? `تم تغيير كلمة مرور ${resetFor.username} وسيُطلب منه تغييرها عند الدخول.` : `${resetFor.username}'s password was reset; they must change it at sign-in.`);
      setResetFor(null); setResetPassword(''); await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : (ar ? 'تعذر تغيير كلمة المرور.' : 'Could not reset password.'));
    } finally { setSaving(false); }
  };

  const updateDraft = (id: string, patch: Partial<Draft>) => setDrafts((current) => ({ ...current, [id]: { ...current[id]!, ...patch } }));

  return <Card className="space-y-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3"><span className="icon-tile size-9"><Users aria-hidden="true" className="size-4" /></span><div>
        <h3 className="font-bold">{ar ? 'المستخدمون والصلاحيات' : 'Users & permissions'}</h3>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-[var(--gym-text-muted)]">{ar ? 'أضف الحسابات، حدّث بياناتها وأدوارها، عطّل الحسابات، أو أعد تعيين كلمة المرور. لا تُعرض كلمات المرور الحالية.' : 'Create accounts, update profiles and roles, disable access, or reset passwords. Existing passwords are never displayed.'}</p>
      </div></div>
      <div className="flex gap-2"><Button type="button" variant="outline" size="sm" loading={loading} onClick={() => void load()}><RefreshCw aria-hidden="true" className="size-4" />{ar ? 'تحديث' : 'Refresh'}</Button><Button type="button" size="sm" onClick={() => setCreateOpen((open) => !open)}><UserPlus aria-hidden="true" className="size-4" />{ar ? 'إضافة مستخدم' : 'Add user'}</Button></div>
    </div>
    {error ? <p role="alert" className="rounded-lg border border-[var(--gym-danger)] p-3 text-sm text-[var(--gym-danger)]">{error}</p> : null}
    {notice ? <p role="status" className="rounded-lg border border-[var(--gym-success)] p-3 text-sm">{notice}</p> : null}

    {createOpen ? <form onSubmit={(event) => void createUser(event)} className="grid gap-3 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/50 p-4 md:grid-cols-2">
      <Field label={ar ? 'اسم المستخدم' : 'Username'} htmlFor="managed-username" required><TextInput id="managed-username" required minLength={3} maxLength={80} autoComplete="off" value={username} onChange={(event) => setUsername(event.currentTarget.value)} /></Field>
      <Field label={ar ? 'الاسم الظاهر' : 'Display name'} htmlFor="managed-display-name" required><TextInput id="managed-display-name" required maxLength={120} value={displayName} onChange={(event) => setDisplayName(event.currentTarget.value)} /></Field>
      <Field label={ar ? 'كلمة مرور مؤقتة' : 'Temporary password'} htmlFor="managed-password" required><TextInput id="managed-password" type="password" required autoComplete="new-password" value={password} onChange={(event) => setPassword(event.currentTarget.value)} /></Field>
      <Field label={ar ? 'الدور' : 'Role'} htmlFor="managed-role"><SelectInput id="managed-role" required value={roleId} onChange={(event) => setRoleId(event.currentTarget.value)}>{roles.map((role) => <option key={role.id} value={role.id}>{ar ? role.nameAr : role.nameEn}</option>)}</SelectInput></Field>
      <Field label={ar ? 'الهاتف (اختياري)' : 'Phone (optional)'} htmlFor="managed-phone"><TextInput id="managed-phone" type="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.currentTarget.value)} /></Field>
      <Field label={ar ? 'البريد الإلكتروني (اختياري)' : 'Email (optional)'} htmlFor="managed-email"><TextInput id="managed-email" type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.currentTarget.value)} /></Field>
      <p className="text-xs leading-5 text-[var(--gym-text-muted)] md:col-span-2">{ar ? 'سيُطلب من المستخدم تغيير كلمة المرور المؤقتة فور تسجيل الدخول الأول.' : 'The user will be required to change the temporary password on first sign-in.'}</p>
      <div className="flex justify-end gap-2 md:col-span-2"><Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>{ar ? 'إلغاء' : 'Cancel'}</Button><Button type="submit" loading={saving}>{ar ? 'إنشاء الحساب' : 'Create account'}</Button></div>
    </form> : null}

    {resetFor ? <form onSubmit={(event) => void resetUserPassword(event)} className="grid gap-3 rounded-xl border border-[var(--gym-warning)] p-4 sm:grid-cols-[1fr_auto]">
      <Field label={ar ? `كلمة مرور مؤقتة جديدة لـ ${resetFor.username}` : `New temporary password for ${resetFor.username}`} htmlFor="reset-managed-password" required><TextInput id="reset-managed-password" type="password" autoComplete="new-password" required value={resetPassword} onChange={(event) => setResetPassword(event.currentTarget.value)} /></Field>
      <div className="flex items-end gap-2"><Button type="button" variant="outline" onClick={() => setResetFor(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button><Button type="submit" loading={saving}><KeyRound aria-hidden="true" className="size-4" />{ar ? 'تعيين' : 'Reset'}</Button></div>
    </form> : null}

    {loading && users.length === 0 ? <p role="status" className="py-8 text-center text-sm text-[var(--gym-text-muted)]">{ar ? 'جارٍ تحميل الحسابات…' : 'Loading accounts…'}</p> : users.length === 0 ? <p className="py-8 text-center text-sm text-[var(--gym-text-muted)]">{ar ? 'لا توجد حسابات.' : 'No accounts found.'}</p> : <div className="space-y-3">
      {users.map((user) => {
        const draft = drafts[user.id];
        if (!draft) return null;
        const isSelf = user.id === currentUserId;
        return <form key={user.id} onSubmit={(event) => void saveUser(event, user)} className="grid gap-3 rounded-xl border border-[var(--gym-border)] p-3 sm:p-4 xl:grid-cols-[minmax(9rem,1fr)_minmax(10rem,1fr)_minmax(9rem,.8fr)_minmax(8rem,.7fr)_auto] xl:items-end">
          <div className="min-w-0"><div className="truncate font-semibold">{user.displayName}</div><bdi dir="ltr" className="block truncate text-xs text-[var(--gym-text-muted)]">{user.username}</bdi><div className="mt-1 flex gap-2"><Badge tone={user.status === 'active' ? 'success' : user.status === 'disabled' ? 'danger' : 'warning'}>{user.status === 'active' ? (ar ? 'نشط' : 'Active') : user.status === 'disabled' ? (ar ? 'معطّل' : 'Disabled') : (ar ? 'مقيّد' : 'Locked')}</Badge>{isSelf ? <Badge tone="neutral">{ar ? 'حسابك' : 'You'}</Badge> : null}</div></div>
          <Field label={ar ? 'الاسم الظاهر' : 'Display name'} htmlFor={`user-name-${user.id}`}><TextInput id={`user-name-${user.id}`} required maxLength={120} value={draft.displayName} onChange={(event) => updateDraft(user.id, { displayName: event.currentTarget.value })} /></Field>
          <Field label={ar ? 'الدور' : 'Role'} htmlFor={`user-role-${user.id}`}><SelectInput id={`user-role-${user.id}`} value={draft.roleId} disabled={isSelf} onChange={(event) => updateDraft(user.id, { roleId: event.currentTarget.value })}>{roles.map((role) => <option key={role.id} value={role.id}>{ar ? role.nameAr : role.nameEn}</option>)}</SelectInput></Field>
          <Field label={ar ? 'الحالة' : 'Status'} htmlFor={`user-status-${user.id}`}><SelectInput id={`user-status-${user.id}`} value={draft.status} disabled={isSelf} onChange={(event) => updateDraft(user.id, { status: event.currentTarget.value as Draft['status'] })}><option value="active">{ar ? 'نشط' : 'Active'}</option><option value="disabled">{ar ? 'معطّل' : 'Disabled'}</option></SelectInput></Field>
          <Field label={ar ? 'الهاتف' : 'Phone'} htmlFor={`user-phone-${user.id}`}><TextInput id={`user-phone-${user.id}`} type="tel" maxLength={40} value={draft.phone ?? ''} onChange={(event) => updateDraft(user.id, { phone: event.currentTarget.value })} /></Field>
          <Field label={ar ? 'البريد' : 'Email'} htmlFor={`user-email-${user.id}`}><TextInput id={`user-email-${user.id}`} type="email" maxLength={254} value={draft.email ?? ''} onChange={(event) => updateDraft(user.id, { email: event.currentTarget.value })} /></Field>
          <div className="flex flex-wrap gap-2"><Button type="submit" size="sm" variant="outline" loading={saving}>{ar ? 'حفظ' : 'Save'}</Button>{!isSelf ? <Button type="button" size="sm" variant="ghost" onClick={() => { setResetFor(user); setResetPassword(''); }}><KeyRound aria-hidden="true" className="size-4" />{ar ? 'كلمة المرور' : 'Password'}</Button> : null}</div>
        </form>;
      })}
    </div>}
  </Card>;
}
