import { useState, type FormEvent } from 'react';
import type { ErrorPayload } from '@shared/errors';
import type { AuthResultDto, BootstrapInfoDto, OwnerRecoveryResultDto } from '@shared/ipc/contracts';
import { Alert, Badge, Button, Card, Field, TextInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc, errorPayloadOf } from '@renderer/lib/bridge';
import { describeError } from '@renderer/lib/error-text';

export interface LockedSessionView {
  token: string;
  username: string;
  displayName: string;
}

export function SignInScreen({
  info,
  initialUsername = '',
  locked = null,
  onAuthenticated,
  onSwitchUser,
}: {
  info: BootstrapInfoDto;
  initialUsername?: string;
  locked?: LockedSessionView | null;
  onAuthenticated: (result: AuthResultDto) => void;
  onSwitchUser?: () => Promise<void> | void;
}) {
  const { t, locale, setLocale } = useI18n();
  const [mode, setMode] = useState<'login' | 'recover'>('login');
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ErrorPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovered, setRecovered] = useState<OwnerRecoveryResultDto | null>(null);
  const [copied, setCopied] = useState(false);

  const gymTitle = locale === 'ar'
    ? (info.gymName || info.gymNameEn || t('app.name'))
    : (info.gymNameEn || info.gymName || t('app.name'));

  const clearFeedback = () => {
    setError(null);
    setFieldErrors({});
  };

  const applyFieldErrors = (payload: ErrorPayload) => {
    const next: Record<string, string> = {};
    for (const f of payload.fields ?? []) next[f.path] = f.message;
    setFieldErrors(next);
  };

  const submitLogin = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const result = locked
        ? await callIpc('auth.unlock', { sessionToken: locked.token, password })
        : await callIpc('auth.login', { username, password });
      setPassword('');
      onAuthenticated(result);
    } catch (err) {
      setError(errorPayloadOf(err));
    } finally {
      setBusy(false);
    }
  };

  const submitRecovery = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (newPassword !== confirmPassword) {
      setFieldErrors({ confirmPassword: 'PASSWORD_MISMATCH' });
      return;
    }
    setBusy(true);
    try {
      const result = await callIpc('auth.recoverOwner', {
        username,
        recoveryKey,
        newPassword,
        confirmPassword,
      });
      setRecoveryKey('');
      setNewPassword('');
      setConfirmPassword('');
      setRecovered(result);
    } catch (err) {
      const payload = errorPayloadOf(err);
      applyFieldErrors(payload);
      setError(payload);
    } finally {
      setBusy(false);
    }
  };

  const copyNewKey = async () => {
    if (!recovered?.recoveryKey || !navigator.clipboard) return;
    await navigator.clipboard.writeText(recovered.recoveryKey);
    setCopied(true);
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img src="./app-icon.png" alt="" width={40} height={40} className="size-10 rounded-[var(--gym-radius-input)]" />
          <div>
            <div className="text-xs font-semibold text-[var(--gym-primary)]">{t('app.name')}</div>
            <div className="text-lg font-bold">{gymTitle}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="success">{t('app.offlineReady')}</Badge>
          <Button type="button" variant="outline" size="sm" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}>
            {t('common.language')}
          </Button>
        </div>
      </header>

      <div className="grid flex-1 items-center gap-6 lg:grid-cols-[1fr_minmax(0,460px)]">
        <section className="hidden space-y-4 lg:block">
          <Badge tone="info">Schema v{info.setup.database.currentVersion}</Badge>
          <h1 className="text-3xl font-bold leading-snug">{gymTitle}</h1>
          <p className="max-w-lg text-sm leading-relaxed text-[var(--gym-text-muted)]">{t('auth.subtitle')}</p>
          <div className="flex flex-wrap gap-2">
            <Badge tone={info.setup.database.integrityOk ? 'success' : 'danger'}>
              integrity_check: {info.setup.database.integrityOk ? 'OK' : 'FAILED'}
            </Badge>
            <Badge tone={info.setup.database.foreignKeysOk ? 'success' : 'danger'}>
              foreign_key_check: {info.setup.database.foreignKeysOk ? 'OK' : 'FAILED'}
            </Badge>
            {info.setup.firstVerifiedBackupId ? <Badge tone="success">{t('setup.completeTitle')}</Badge> : null}
          </div>
        </section>

        <Card className="w-full space-y-5">
          {recovered ? (
            <div className="space-y-4">
              <Alert tone="success" title={t('auth.recoveredTitle')}>
                {t('auth.recoveredBody', { count: recovered.revokedSessions })}
              </Alert>
              <output
                aria-label={t('setup.recoveryTitle')}
                dir="ltr"
                className="block select-all rounded-[var(--gym-radius-input)] border border-[var(--gym-warning-solid)] bg-[var(--gym-surface-alt)] px-4 py-3 text-center font-mono text-base font-bold tracking-wider break-all"
              >
                {recovered.recoveryKey}
              </output>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => void copyNewKey()}>
                  {copied ? t('setup.copied') : t('common.copy')}
                </Button>
                <Button type="button" variant="outline" onClick={() => window.print()}>
                  {t('common.print')}
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setUsername(recovered.ownerUsername);
                    setRecovered(null);
                    setMode('login');
                    clearFeedback();
                  }}
                >
                  {t('auth.backToLogin')}
                </Button>
              </div>
            </div>
          ) : mode === 'login' ? (
            <form className="space-y-4" onSubmit={(e) => void submitLogin(e)} noValidate>
              <div className="space-y-1">
                <h2 className="text-xl font-bold">{locked ? t('auth.lockedTitle') : t('auth.title')}</h2>
                <p className="text-sm text-[var(--gym-text-muted)]">
                  {locked ? t('auth.lockedBody') : t('auth.subtitle')}
                </p>
              </div>

              {locked ? (
                <div className="rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-3 py-2 text-sm">
                  <div className="font-bold">{locked.displayName}</div>
                  <div dir="ltr" className="font-mono text-xs text-[var(--gym-text-muted)]">{locked.username}</div>
                </div>
              ) : (
                <Field label={t('auth.username')} htmlFor="login-username" required>
                  <TextInput
                    id="login-username"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    dir="ltr"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </Field>
              )}

              <Field label={t('auth.password')} htmlFor="login-password" required>
                <div className="flex gap-2">
                  <TextInput
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={locked ? 'current-password' : 'current-password'}
                    dir="ltr"
                    required
                    autoFocus={Boolean(locked)}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-stretch"
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? t('common.hide') : t('common.show')}
                  </Button>
                </div>
              </Field>

              {error ? (
                <Alert tone="danger" title={error.code}>
                  {describeError(error, t)}
                </Alert>
              ) : null}

              <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!password || (!locked && !username.trim())}>
                {locked ? t('auth.unlock') : t('auth.submit')}
              </Button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                {locked ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onSwitchUser?.()}
                  >
                    {t('auth.switchUser')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      clearFeedback();
                      setPassword('');
                      setMode('recover');
                    }}
                  >
                    {t('auth.recoverLink')}
                  </Button>
                )}
              </div>
            </form>
          ) : (
            <form className="space-y-4" onSubmit={(e) => void submitRecovery(e)} noValidate>
              <div className="space-y-1">
                <h2 className="text-xl font-bold">{t('auth.recoverTitle')}</h2>
                <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('auth.recoverSubtitle')}</p>
              </div>

              <Field label={t('auth.username')} htmlFor="rec-username" required>
                <TextInput
                  id="rec-username"
                  dir="ltr"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </Field>
              <Field label={t('auth.recoveryKey')} htmlFor="rec-key" required>
                <TextInput
                  id="rec-key"
                  dir="ltr"
                  className="font-mono"
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  value={recoveryKey}
                  onChange={(e) => setRecoveryKey(e.target.value)}
                />
              </Field>
              <Field
                label={t('auth.newPassword')}
                htmlFor="rec-new-password"
                required
                error={fieldErrors['newPassword']}
              >
                <TextInput
                  id="rec-new-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  aria-invalid={Boolean(fieldErrors['newPassword']) || undefined}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </Field>
              <Field
                label={t('auth.confirmPassword')}
                htmlFor="rec-confirm-password"
                required
                error={fieldErrors['confirmPassword'] === 'PASSWORD_MISMATCH' ? t('setup.passwordMismatch') : fieldErrors['confirmPassword']}
              >
                <TextInput
                  id="rec-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  aria-invalid={Boolean(fieldErrors['confirmPassword']) || undefined}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </Field>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--gym-text-muted)]">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--gym-primary)]"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                />
                <span>{t('common.show')}</span>
              </label>

              {error ? (
                <Alert tone="danger" title={error.code}>
                  {describeError(error, t)}
                </Alert>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={busy} disabled={!username.trim() || !recoveryKey.trim() || !newPassword || !confirmPassword}>
                  {t('auth.recoverSubmit')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    clearFeedback();
                    setMode('login');
                  }}
                >
                  {t('auth.backToLogin')}
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
