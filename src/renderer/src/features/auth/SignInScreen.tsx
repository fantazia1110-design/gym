import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  LogIn,
  Printer,
  RotateCcw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { ErrorPayload } from '@shared/errors';
import type { AuthResultDto, BootstrapInfoDto, OwnerRecoveryResultDto } from '@shared/ipc/contracts';
import {
  Alert,
  BackArrow,
  Badge,
  BrandLockup,
  Button,
  Card,
  Field,
  LanguageToggle,
  PasswordStrengthBar,
  StatusDot,
  TextInput,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc, errorPayloadOf } from '@renderer/lib/bridge';
import { describeError } from '@renderer/lib/error-text';

export interface LockedSessionView {
  token: string;
  username: string;
  displayName: string;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0] ?? '').join('').toUpperCase() || 'G';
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
  const { t, locale } = useI18n();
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
    <div className="app-canvas min-h-full">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-5 px-4 py-4 sm:px-6 lg:py-6">
        <header className="no-print flex flex-wrap items-center justify-between gap-3">
          <BrandLockup title={gymTitle} subtitle={t('app.name')} size={42} />
          <div className="flex items-center gap-2">
            <Badge tone="success" dot className="hidden sm:inline-flex">{t('app.offlineReady')}</Badge>
            <LanguageToggle />
          </div>
        </header>

        <div className="grid flex-1 items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(21rem,24.5rem)] lg:gap-8 xl:gap-12">
          <section className="no-print hidden space-y-5 lg:block animate-rise">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info">Schema v{info.setup.database.currentVersion}</Badge>
              {info.setup.firstVerifiedBackupId ? <Badge tone="success" dot>{t('setup.completeTitle')}</Badge> : null}
            </div>

            <div className="space-y-3">
              <div className="kicker">
                <ShieldCheck aria-hidden="true" className="size-4" />
                <span>{t('auth.secureAccess')}</span>
              </div>
              <h1 className="max-w-xl text-2xl leading-[1.35] font-extrabold xl:text-[2rem]">{t('auth.trustTitle')}</h1>
              <p className="max-w-lg text-sm leading-relaxed text-[var(--gym-text-muted)]">{t('auth.trustBody')}</p>
            </div>

            <ul className="grid max-w-xl gap-2.5 sm:grid-cols-3">
              {[
                { icon: KeyRound, label: t('auth.trustKdf') },
                { icon: ShieldCheck, label: t('auth.trustBackup') },
                { icon: Fingerprint, label: t('auth.trustAudit') },
              ].map(({ icon: Icon, label }) => (
                <li key={label} className="soft-panel flex min-w-0 items-start gap-2 p-2.5 text-xs font-semibold leading-relaxed">
                  <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--gym-primary-text)]" />
                  <span>{label}</span>
                </li>
              ))}
            </ul>

            <div className="flex max-w-xl flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--gym-border)] pt-4 text-xs">
              <span className="inline-flex items-center gap-2">
                <StatusDot tone={info.setup.database.integrityOk ? 'success' : 'danger'} />
                <span dir="ltr" className="font-mono">integrity_check: {info.setup.database.integrityOk ? 'OK' : 'FAILED'}</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <StatusDot tone={info.setup.database.foreignKeysOk ? 'success' : 'danger'} />
                <span dir="ltr" className="font-mono">foreign_key_check: {info.setup.database.foreignKeysOk ? 'OK' : 'FAILED'}</span>
              </span>
              <span dir="ltr" className="font-mono text-[var(--gym-text-muted)]">{info.defaults.timezone}</span>
            </div>
          </section>

          <Card glass className="w-full p-5 sm:p-6 animate-pop-in">
            {recovered ? (
              <div className="space-y-4">
                <div className="flex size-11 items-center justify-center rounded-[var(--gym-radius-input)] border border-[rgb(var(--gym-success-rgb)/0.4)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]">
                  <ShieldCheck aria-hidden="true" className="size-5" />
                </div>
                <Alert tone="success" title={t('auth.recoveredTitle')}>
                  {t('auth.recoveredBody', { count: recovered.revokedSessions })}
                </Alert>
                <output
                  aria-label={t('setup.recoveryTitle')}
                  dir="ltr"
                  className="key-vault block px-3.5 py-3.5 text-center font-mono text-sm font-bold tracking-[0.1em] break-all select-all sm:text-base"
                >
                  {recovered.recoveryKey}
                </output>
                <div className="no-print flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => void copyNewKey()}>
                    {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                    <span>{copied ? t('setup.copied') : t('common.copy')}</span>
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
                    <Printer aria-hidden="true" className="size-3.5" />
                    <span>{t('common.print')}</span>
                  </Button>
                </div>
                <Button
                  type="button"
                  className="no-print w-full"
                  size="lg"
                  onClick={() => {
                    setUsername(recovered.ownerUsername);
                    setRecovered(null);
                    setCopied(false);
                    setMode('login');
                    clearFeedback();
                  }}
                >
                  <BackArrow className="size-4" />
                  <span>{t('auth.backToLogin')}</span>
                </Button>
              </div>
            ) : mode === 'login' ? (
              <form className="space-y-5" onSubmit={(e) => void submitLogin(e)} noValidate>
                <div className="flex items-start gap-3.5">
                  <span className="icon-tile size-11 shrink-0">
                    {locked ? <LockKeyhole aria-hidden="true" className="size-5" /> : <LogIn aria-hidden="true" className="size-5 rtl-flip" />}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="text-[11px] font-bold text-[var(--gym-text-muted)]">{t('auth.secureAccess')}</div>
                    <h2 className="text-xl font-bold sm:text-2xl">{locked ? t('auth.lockedTitle') : t('auth.title')}</h2>
                    <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">
                      {locked ? t('auth.lockedBody') : t('auth.subtitle')}
                    </p>
                  </div>
                </div>

                {locked ? (
                  <div className="soft-panel flex items-center gap-3 px-3.5 py-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--gym-primary)] text-sm font-bold text-[var(--gym-primary-foreground)]">
                      {initialsOf(locked.displayName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold">{locked.displayName}</div>
                      <div dir="ltr" className="truncate text-start font-mono text-xs text-[var(--gym-text-muted)]">{locked.username}</div>
                    </div>
                    <LockKeyhole aria-hidden="true" className="size-4 shrink-0 text-[var(--gym-warning)]" />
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
                      autoComplete="current-password"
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
                      className="self-stretch px-3"
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
                      <span>{showPassword ? t('common.hide') : t('common.show')}</span>
                    </Button>
                  </div>
                </Field>

                {error ? (
                  <Alert tone="danger" title={error.code}>
                    {describeError(error, t)}
                  </Alert>
                ) : null}

                <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!password || (!locked && !username.trim())}>
                  {locked ? <LockKeyhole aria-hidden="true" className="size-4" /> : <LogIn aria-hidden="true" className="size-4 rtl-flip" />}
                  <span>{locked ? t('auth.unlock') : t('auth.submit')}</span>
                </Button>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gym-border)] pt-3.5">
                  {locked ? (
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void onSwitchUser?.()}>
                      <UserRound aria-hidden="true" className="size-3.5" />
                      <span>{t('auth.switchUser')}</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="px-1.5 text-[var(--gym-text-muted)]"
                      onClick={() => {
                        clearFeedback();
                        setPassword('');
                        setMode('recover');
                      }}
                    >
                      <KeyRound aria-hidden="true" className="size-3.5" />
                      <span>{t('auth.recoverLink')}</span>
                    </Button>
                  )}
                </div>
              </form>
            ) : (
              <form className="space-y-4" onSubmit={(e) => void submitRecovery(e)} noValidate>
                <div className="flex items-start gap-3.5">
                  <span className="icon-tile size-11 shrink-0">
                    <RotateCcw aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-xl font-bold">{t('auth.recoverTitle')}</h2>
                    <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('auth.recoverSubtitle')}</p>
                  </div>
                </div>

                <Field label={t('auth.username')} htmlFor="rec-username" required>
                  <TextInput id="rec-username" dir="ltr" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} />
                </Field>
                <Field label={t('auth.recoveryKey')} htmlFor="rec-key" required>
                  <TextInput
                    id="rec-key"
                    dir="ltr"
                    className="font-mono tracking-wider"
                    placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
                    autoComplete="off"
                    spellCheck={false}
                    required
                    value={recoveryKey}
                    onChange={(e) => setRecoveryKey(e.target.value)}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  <Field label={t('auth.newPassword')} htmlFor="rec-new-password" required error={fieldErrors['newPassword']}>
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
                </div>

                <PasswordStrengthBar password={newPassword} confirm={confirmPassword} />

                <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[var(--gym-text-muted)]">
                  <input type="checkbox" className="gym-checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
                  <span>{t('common.show')}</span>
                </label>

                {error ? (
                  <Alert tone="danger" title={error.code}>
                    {describeError(error, t)}
                  </Alert>
                ) : null}

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      clearFeedback();
                      setMode('login');
                    }}
                  >
                    <BackArrow className="size-4" />
                    <span>{t('auth.backToLogin')}</span>
                  </Button>
                  <Button
                    type="submit"
                    className="flex-1"
                    loading={busy}
                    disabled={!username.trim() || !recoveryKey.trim() || !newPassword || !confirmPassword}
                  >
                    <KeyRound aria-hidden="true" className="size-4" />
                    <span>{t('auth.recoverSubmit')}</span>
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
