import { useCallback, useEffect, useState } from 'react';
import type { ErrorPayload } from '@shared/errors';
import type { DensityKey } from '@shared/design-tokens';
import type { AuthResultDto, BackupRecordDto, BootstrapInfoDto, VerifiedBackupDto } from '@shared/ipc/contracts';
import { Alert, Badge, Button, Card, Checkbox, SelectInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc, errorPayloadOf } from '@renderer/lib/bridge';
import { describeError, formatLocalDateTime } from '@renderer/lib/error-text';
import { useTheme } from '@renderer/theme/ThemeProvider';

type Notice =
  | { tone: 'success' | 'warning' | 'danger'; title: string; body: string }
  | null;

function statusTone(status: BackupRecordDto['status']): 'success' | 'danger' | 'warning' | 'neutral' {
  if (status === 'verified') return 'success';
  if (status === 'corrupted' || status === 'failed') return 'danger';
  if (status === 'missing') return 'warning';
  return 'neutral';
}

export function WorkspaceHome({
  info,
  auth,
  onLocked,
  onLoggedOut,
}: {
  info: BootstrapInfoDto;
  auth: AuthResultDto;
  onLocked: () => void;
  onLoggedOut: () => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const { themeKey, density, setThemeKey, setDensity } = useTheme();
  const [records, setRecords] = useState<BackupRecordDto[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [creating, setCreating] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [pin, setPin] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [created, setCreated] = useState<VerifiedBackupDto | null>(null);

  const tz = info.defaults.timezone;
  const gymTitle = locale === 'ar'
    ? (info.gymName || info.gymNameEn || t('app.name'))
    : (info.gymNameEn || info.gymName || t('app.name'));
  const roleLabel = locale === 'ar' ? auth.user.roleNameAr : auth.user.roleNameEn;
  const fmt = (iso: string | null | undefined) => formatLocalDateTime(iso, locale, tz);

  const handleAuthFailure = useCallback(
    (payload: ErrorPayload): boolean => {
      if (payload.code === 'SESSION_LOCKED') {
        onLocked();
        return true;
      }
      if (payload.code === 'SESSION_EXPIRED' || payload.code === 'UNAUTHENTICATED') {
        onLoggedOut();
        return true;
      }
      return false;
    },
    [onLocked, onLoggedOut],
  );

  const refresh = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await callIpc('backups.list', { sessionToken: auth.token, limit: 50 });
      setRecords(list);
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    } finally {
      setLoadingList(false);
    }
  }, [auth.token, handleAuthFailure, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createBackup = async () => {
    setCreating(true);
    setNotice(null);
    setCreated(null);
    try {
      const r = await callIpc('backups.create', {
        sessionToken: auth.token,
        pin,
        ...(locale === 'ar' ? { note: 'نسخة يدوية من الشاشة الرئيسية' } : { note: 'Manual backup from workspace home' }),
      });
      setCreated(r);
      setNotice({
        tone: 'success',
        title: t('setup.completeTitle'),
        body: `${r.fileName} · ${(r.sizeBytes / 1024).toFixed(1)} KiB · ${r.durationMs.toFixed(1)} ms`,
      });
      await refresh();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    } finally {
      setCreating(false);
    }
  };

  const verifyBackup = async (id: string) => {
    setVerifyingId(id);
    setNotice(null);
    try {
      const r = await callIpc('backups.verify', { sessionToken: auth.token, id });
      setNotice({
        tone: r.verified ? 'success' : 'warning',
        title: r.record.fileName,
        body: r.verified ? t('home.verifyOk') : `${t('home.verifyBad')} ${r.errors.join(' | ')}`,
      });
      setRecords((prev) => prev.map((row) => (row.id === r.record.id ? r.record : row)));
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    } finally {
      setVerifyingId(null);
    }
  };

  const lockNow = async () => {
    try {
      await callIpc('auth.lock', { sessionToken: auth.token });
    } catch {
      // Even if the session already expired/idle-locked, transition to the lock/sign-in view.
    }
    onLocked();
  };

  const logoutNow = async () => {
    try {
      await callIpc('auth.logout', { sessionToken: auth.token });
    } catch {
      // Local sign-out always clears in-memory bearer token.
    }
    onLoggedOut();
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6">
      <header className="surface-card density-pad flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <img src="./app-icon.png" alt="" width={42} height={42} className="size-10 shrink-0 rounded-[var(--gym-radius-input)]" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--gym-primary)]">{t('app.name')}</div>
            <h1 className="truncate text-xl font-bold">{gymTitle}</h1>
            <p className="text-xs text-[var(--gym-text-muted)]">{t('home.subtitle')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectInput
            aria-label={t('setup.theme')}
            className="w-44"
            value={themeKey}
            onChange={(e) => setThemeKey(e.target.value)}
          >
            {info.catalogs.themes.map((th) => (
              <option key={th.key} value={th.key}>{locale === 'ar' ? th.nameAr : th.name}</option>
            ))}
          </SelectInput>
          <SelectInput
            aria-label={t('setup.density')}
            className="w-32"
            value={density}
            onChange={(e) => setDensity(e.target.value as DensityKey)}
          >
            <option value="compact">{t('setup.density.compact')}</option>
            <option value="comfortable">{t('setup.density.comfortable')}</option>
            <option value="spacious">{t('setup.density.spacious')}</option>
          </SelectInput>
          <Button type="button" variant="outline" size="sm" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}>
            {t('common.language')}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => void lockNow()}>
            {t('home.lock')}
          </Button>
          <Button type="button" variant="danger" size="sm" onClick={() => void logoutNow()}>
            {t('home.logout')}
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-[var(--gym-text-muted)]">{t('home.signedInAs')}:</span>
        <span className="font-bold">{auth.user.displayName}</span>
        <span dir="ltr" className="font-mono text-xs text-[var(--gym-text-muted)]">{auth.user.username}</span>
        <Badge tone="info">{roleLabel}</Badge>
        <Badge tone="neutral">
          {auth.user.roleKey === 'owner' ? t('home.ownerAllPermissions') : t('home.permissionCount', { count: auth.user.permissions.length })}
        </Badge>
      </div>

      {notice ? (
        <Alert tone={notice.tone} title={notice.title}>
          {notice.body}
        </Alert>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="space-y-3">
          <h2 className="text-base font-bold">{t('home.dbCard')}</h2>
          <div className="flex flex-wrap gap-2">
            <Badge tone="info">Schema v{info.setup.database.currentVersion} / v{info.setup.database.latestVersion}</Badge>
            <Badge tone={info.setup.database.integrityOk ? 'success' : 'danger'}>
              integrity: {info.setup.database.integrityOk ? 'OK' : 'FAILED'}
            </Badge>
            <Badge tone={info.setup.database.foreignKeysOk ? 'success' : 'danger'}>
              FK: {info.setup.database.foreignKeysOk ? 'OK' : 'FAILED'}
            </Badge>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--gym-text-muted)]">{t('setup.currency')}</dt>
              <dd dir="ltr" className="font-mono font-semibold">{info.defaults.currencyCode}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--gym-text-muted)]">{t('setup.timezone')}</dt>
              <dd dir="ltr" className="font-mono font-semibold">{info.defaults.timezone}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--gym-text-muted)]">{t('setup.completeTitle')}</dt>
              <dd dir="ltr" className="text-end font-mono text-[11px]">{fmt(info.setup.setupCompletedAt)}</dd>
            </div>
          </dl>
        </Card>

        <Card className="space-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold">{t('home.sessionCard')}</h2>
            <Badge tone="neutral">Session #{auth.session.id.slice(0, 8)}</Badge>
          </div>
          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3">
              <div className="text-[var(--gym-text-muted)]">{t('home.lastActivity')}</div>
              <div className="mt-1 font-semibold">{fmt(auth.session.lastActivityAt)}</div>
            </div>
            <div className="rounded-[var(--gym-radius-input)] border border-[var(--gym-warning-solid)] bg-[var(--gym-surface-alt)] p-3">
              <div className="text-[var(--gym-text-muted)]">{t('home.idleExpiresAt')}</div>
              <div className="mt-1 font-semibold">{fmt(auth.session.idleExpiresAt)}</div>
            </div>
            <div className="rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3">
              <div className="text-[var(--gym-text-muted)]">{t('home.expiresAt')}</div>
              <div className="mt-1 font-semibold">{fmt(auth.session.expiresAt)}</div>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('home.auditNote')}</p>
        </Card>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">{t('home.backupCard')}</h2>
            <div dir="ltr" className="mt-0.5 break-all font-mono text-xs text-[var(--gym-text-muted)]">{info.defaultBackupDir}</div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox label={t('home.pinBackup')} checked={pin} onChange={(e) => setPin(e.target.checked)} />
            <Button type="button" variant="outline" size="sm" loading={loadingList} onClick={() => void refresh()}>
              {t('common.refresh')}
            </Button>
            <Button type="button" size="sm" loading={creating} onClick={() => void createBackup()}>
              {t('home.createBackup')}
            </Button>
          </div>
        </div>

        {created ? (
          <div className="rounded-[var(--gym-radius-input)] border border-[var(--gym-success-solid)] bg-[var(--gym-surface-alt)] p-3 text-xs">
            <div className="font-semibold">{t('setup.backupHash')}</div>
            <div dir="ltr" data-testid="manual-backup-sha256" className="mt-1 break-all font-mono">{created.sha256}</div>
          </div>
        ) : null}

        {records.length === 0 && !loadingList ? (
          <p className="text-sm text-[var(--gym-text-muted)]">{t('home.noBackups')}</p>
        ) : (
          <ul className="space-y-2">
            {records.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span dir="ltr" className="font-mono font-semibold">{row.fileName}</span>
                    <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                    <Badge tone="neutral">{row.triggerType}</Badge>
                    {row.isPinned ? <Badge tone="info">pinned</Badge> : null}
                    {!row.existsOnDisk ? <Badge tone="warning">not on disk</Badge> : null}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--gym-text-muted)]">
                    <span>{(row.sizeBytes / 1024).toFixed(1)} KiB</span>
                    <span>v{row.dbSchemaVersion}</span>
                    <span>{fmt(row.completedAt ?? row.verifiedAt)}</span>
                    {row.sha256 ? <span dir="ltr" className="font-mono">SHA-256: {row.sha256.slice(0, 16)}…</span> : null}
                  </div>
                  {row.errorSafe ? <div className="text-[var(--gym-danger)]">{row.errorSafe}</div> : null}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={verifyingId === row.id}
                  onClick={() => void verifyBackup(row.id)}
                >
                  {t('home.verifyRow')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="space-y-1.5">
        <h2 className="text-sm font-bold">{t('home.nextPhases')}</h2>
        <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('home.nextPhasesBody')}</p>
      </Card>
    </div>
  );
}
