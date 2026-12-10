import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  Check,
  Copy,
  FileCheck2,
  FolderArchive,
  LockKeyhole,
  LogOut,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { ErrorPayload } from '@shared/errors';
import type { DensityKey } from '@shared/design-tokens';
import type { MessageKey } from '@shared/i18n/messages';
import type { BackupTrigger } from '@shared/ipc/types';
import type { AuthResultDto, BackupRecordDto, BootstrapInfoDto, VerifiedBackupDto } from '@shared/ipc/contracts';
import {
  Alert,
  Badge,
  BrandLockup,
  Button,
  Card,
  Checkbox,
  LanguageToggle,
  SelectInput,
  StatusDot,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc, errorPayloadOf } from '@renderer/lib/bridge';
import { cn } from '@renderer/lib/cn';
import { describeError, formatLocalDateTime } from '@renderer/lib/error-text';
import { useTheme } from '@renderer/theme/ThemeProvider';

type Notice = { tone: 'success' | 'warning' | 'danger'; title: string; body: string } | null;

const STATUS_META: Record<BackupRecordDto['status'], { tone: 'success' | 'danger' | 'warning'; labelKey: MessageKey }> = {
  verified: { tone: 'success', labelKey: 'home.badgeVerified' },
  failed: { tone: 'danger', labelKey: 'home.badgeFailed' },
  corrupted: { tone: 'danger', labelKey: 'home.badgeCorrupted' },
  missing: { tone: 'warning', labelKey: 'home.badgeMissing' },
};

const TRIGGER_LABEL_KEYS: Record<BackupTrigger, MessageKey> = {
  first_run: 'home.triggerFirstRun',
  manual: 'home.triggerManual',
  scheduled_daily: 'home.triggerScheduledDaily',
  app_close: 'home.triggerAppClose',
  pre_migration: 'home.triggerPreMigration',
  pre_update: 'home.triggerPreUpdate',
  pre_restore: 'home.triggerPreRestore',
  pre_destructive: 'home.triggerPreDestructive',
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0] ?? '').join('').toUpperCase() || 'G';
}

const PLANNED_MODULES: ReadonlyArray<{ key: MessageKey; phase: string; icon: LucideIcon }> = [
  { key: 'home.moduleUsers', phase: 'P05', icon: UsersRound },
  { key: 'home.moduleMembers', phase: 'P06', icon: Users },
  { key: 'home.moduleAttendance', phase: 'P07', icon: CalendarCheck2 },
  { key: 'home.moduleFinance', phase: 'P09', icon: Wallet },
  { key: 'home.moduleRestore', phase: 'P15', icon: RotateCcw },
];

const SECTION_LINKS: ReadonlyArray<{ href: string; labelKey: MessageKey }> = [
  { href: '#home-overview', labelKey: 'home.overview' },
  { href: '#home-backups', labelKey: 'home.backupCard' },
  { href: '#home-session', labelKey: 'home.sessionCard' },
];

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
  const { t, locale } = useI18n();
  const { themeKey, density, setThemeKey, setDensity } = useTheme();
  const [records, setRecords] = useState<BackupRecordDto[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [creating, setCreating] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [pin, setPin] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [created, setCreated] = useState<VerifiedBackupDto | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const tz = info.defaults.timezone;
  const gymTitle = locale === 'ar'
    ? (info.gymName || info.gymNameEn || t('app.name'))
    : (info.gymNameEn || info.gymName || t('app.name'));
  const roleLabel = locale === 'ar' ? auth.user.roleNameAr : auth.user.roleNameEn;
  const fmt = (iso: string | null | undefined) => formatLocalDateTime(iso, locale, tz);

  const stats = useMemo(() => {
    const verified = records.filter((r) => r.status === 'verified');
    const pinned = records.filter((r) => r.isPinned);
    const latest = [...verified].sort((a, b) =>
      String(b.completedAt ?? b.verifiedAt ?? '').localeCompare(String(a.completedAt ?? a.verifiedAt ?? '')),
    )[0] ?? null;
    return { verifiedCount: verified.length, pinnedCount: pinned.length, latest };
  }, [records]);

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

  const copyDigest = async (digest: string) => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(digest);
      setCopiedHash(digest);
    } catch {
      setCopiedHash(null);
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
    <div className="app-canvas min-h-full">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
        <header className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <BrandLockup title={gymTitle} subtitle={t('app.name')} size={36} />
              <span className="hidden items-center gap-1.5 border-s border-[var(--gym-border)] ps-3 text-[11px] text-[var(--gym-text-muted)] lg:inline-flex">
                <StatusDot tone="success" />
                <span>{t('app.offlineReady')}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SelectInput
                aria-label={t('setup.theme')}
                className="w-40 [&>select]:min-h-8 [&>select]:text-xs"
                value={themeKey}
                onChange={(e) => setThemeKey(e.target.value)}
              >
                {info.catalogs.themes.map((th) => (
                  <option key={th.key} value={th.key}>{locale === 'ar' ? th.nameAr : th.name}</option>
                ))}
              </SelectInput>
              <SelectInput
                aria-label={t('setup.density')}
                className="w-28 [&>select]:min-h-8 [&>select]:text-xs"
                value={density}
                onChange={(e) => setDensity(e.target.value as DensityKey)}
              >
                <option value="compact">{t('setup.density.compact')}</option>
                <option value="comfortable">{t('setup.density.comfortable')}</option>
                <option value="spacious">{t('setup.density.spacious')}</option>
              </SelectInput>
              <LanguageToggle />
              <span className="mx-0.5 hidden h-5 w-px bg-[var(--gym-border)] sm:block" aria-hidden="true" />
              <Button type="button" variant="secondary" size="sm" onClick={() => void lockNow()}>
                <LockKeyhole aria-hidden="true" className="size-3.5" />
                <span>{t('home.lock')}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-[var(--gym-danger)] hover:bg-[var(--gym-danger-soft)] hover:text-[var(--gym-danger)]"
                onClick={() => void logoutNow()}
              >
                <LogOut aria-hidden="true" className="size-3.5 rtl-flip" />
                <span>{t('home.logout')}</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gym-border)] px-3 py-2 sm:px-4">
            <nav aria-label={t('home.jumpTo')} className="flex flex-wrap items-center gap-1">
              {SECTION_LINKS.map(({ href, labelKey }) => (
                <a
                  key={href}
                  href={href}
                  className="rounded-md px-2.5 py-1.5 text-xs font-semibold text-[var(--gym-text-muted)] transition-colors hover:bg-[var(--gym-surface-alt)] hover:text-[var(--gym-text)]"
                >
                  {t(labelKey)}
                </a>
              ))}
            </nav>

            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--gym-primary-soft)] text-[10px] font-bold text-[var(--gym-primary-text)]">
                {initialsOf(auth.user.displayName)}
              </span>
              <span className="font-semibold">{auth.user.displayName}</span>
              <bdi dir="ltr" className="font-mono text-[11px] text-[var(--gym-text-muted)]">{auth.user.username}</bdi>
              <Badge tone="neutral">{roleLabel}</Badge>
              <span className="text-[11px] text-[var(--gym-text-muted)]">
                {auth.user.roleKey === 'owner' ? t('home.ownerAllPermissions') : t('home.permissionCount', { count: auth.user.permissions.length })}
              </span>
            </div>
          </div>
        </header>

        <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('home.subtitle')}</p>

        {notice ? (
          <Alert tone={notice.tone} title={<span dir="auto">{notice.title}</span>}>
            <div dir="auto" className="break-words">{notice.body}</div>
          </Alert>
        ) : null}

        <section id="home-overview" aria-label={t('home.overview')} className="grid scroll-mt-4 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="surface-card space-y-2 p-4">
            <div className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statSchema')}</div>
            <div dir="ltr" className="flex items-baseline gap-1.5 text-start">
              <span className="font-mono text-2xl font-bold leading-none">v{info.setup.database.currentVersion}</span>
              <span className="font-mono text-xs text-[var(--gym-text-muted)]">/ v{info.setup.database.latestVersion}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--gym-text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <StatusDot tone={info.setup.database.integrityOk ? 'success' : 'danger'} />
                <bdi dir="ltr" className="font-mono">integrity: {info.setup.database.integrityOk ? 'OK' : 'FAILED'}</bdi>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <StatusDot tone={info.setup.database.foreignKeysOk ? 'success' : 'danger'} />
                <bdi dir="ltr" className="font-mono">FK: {info.setup.database.foreignKeysOk ? 'OK' : 'FAILED'}</bdi>
              </span>
            </div>
          </div>

          <div className="surface-card space-y-2 p-4">
            <div className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statVerified')}</div>
            <div dir="ltr" className="flex items-baseline gap-1.5 text-start">
              <span className="text-2xl font-bold leading-none tabular-nums">{loadingList && records.length === 0 ? '…' : stats.verifiedCount}</span>
              <span className="text-xs text-[var(--gym-text-muted)] tabular-nums">/ {records.length}</span>
            </div>
            <bdi dir="ltr" className="block text-start font-mono text-[11px] text-[var(--gym-text-muted)]">SHA-256 · manifest</bdi>
          </div>

          <div className="surface-card space-y-2 p-4">
            <div className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statPinned')}</div>
            <div dir="ltr" className="text-start text-2xl font-bold leading-none tabular-nums">
              {loadingList && records.length === 0 ? '…' : stats.pinnedCount}
            </div>
            <div className="text-[11px] text-[var(--gym-text-muted)]">{t('home.pinBackup')}</div>
          </div>

          <div className="surface-card space-y-2 p-4">
            <div className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statLatest')}</div>
            {stats.latest ? (
              <>
                <div dir="ltr" className="text-start font-mono text-2xl font-bold leading-none tabular-nums">
                  {(stats.latest.sizeBytes / 1024).toFixed(1)} <span className="text-xs font-semibold text-[var(--gym-text-muted)]">KiB</span>
                </div>
                <bdi dir="auto" className="block truncate font-mono text-[11px] text-[var(--gym-text-muted)]">
                  {fmt(stats.latest.completedAt ?? stats.latest.verifiedAt)}
                </bdi>
              </>
            ) : (
              <div className="py-1 text-xs font-medium text-[var(--gym-text-muted)]">{t('home.noVerifiedYet')}</div>
            )}
          </div>
        </section>

        <Card id="home-backups" className="scroll-mt-4 space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2 className="text-base font-bold">{t('home.backupCard')}</h2>
              <bdi dir="ltr" className="block max-w-full font-mono text-[11px] break-all text-[var(--gym-text-muted)] [overflow-wrap:anywhere]">
                {info.defaultBackupDir}
              </bdi>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Checkbox
                label={<span className="text-xs font-medium">{t('home.pinBackup')}</span>}
                className="me-1.5 gap-2"
                checked={pin}
                onChange={(e) => setPin(e.target.checked)}
              />
              <Button type="button" variant="ghost" size="sm" loading={loadingList} onClick={() => void refresh()}>
                {!loadingList ? <RefreshCw aria-hidden="true" className="size-3.5" /> : null}
                <span>{t('common.refresh')}</span>
              </Button>
              <Button type="button" size="sm" loading={creating} onClick={() => void createBackup()}>
                {!creating ? <Plus aria-hidden="true" className="size-3.5" /> : null}
                <span>{t('home.createBackup')}</span>
              </Button>
            </div>
          </div>

          {created ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[calc(var(--gym-radius-input)-2px)] border border-[rgb(var(--gym-success-rgb)/0.35)] bg-[var(--gym-success-soft)] px-3.5 py-3 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-[var(--gym-success)]">
                  <FileCheck2 aria-hidden="true" className="size-3.5" />
                  <span>{t('setup.backupHash')}</span>
                </div>
                <div dir="ltr" data-testid="manual-backup-sha256" className="break-all text-start font-mono text-[11px] text-[var(--gym-text)] [overflow-wrap:anywhere]">
                  {created.sha256}
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => void copyDigest(created.sha256)}>
                {copiedHash === created.sha256 ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                <span>{copiedHash === created.sha256 ? t('home.hashCopied') : t('home.copyHash')}</span>
              </Button>
            </div>
          ) : null}

          {records.length === 0 && !loadingList ? (
            <div className="border-t border-[var(--gym-border)] py-6 text-center text-sm text-[var(--gym-text-muted)]">
              {t('home.noBackups')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--gym-border)] border-t border-[var(--gym-border)]">
              {records.map((row) => {
                const meta = STATUS_META[row.status];
                return (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-3.5 last:pb-0.5">
                    <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        {row.isPinned ? <Pin aria-hidden="true" className="size-3.5 shrink-0 text-[var(--gym-primary-text)]" /> : null}
                        <span dir="ltr" className="font-mono font-semibold break-all text-[var(--gym-text)]">{row.fileName}</span>
                        <Badge tone={meta.tone} dot>{t(meta.labelKey)}</Badge>
                        <span className="text-[11px] text-[var(--gym-text-muted)]">{t(TRIGGER_LABEL_KEYS[row.triggerType])}</span>
                        {row.isPinned ? <Badge tone="info">{t('home.badgePinned')}</Badge> : null}
                        {!row.existsOnDisk ? <Badge tone="warning">{t('home.badgeMissingDisk')}</Badge> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-[var(--gym-text-muted)]">
                        <bdi dir="ltr" className="font-mono tabular-nums">{(row.sizeBytes / 1024).toFixed(1)} KiB · v{row.dbSchemaVersion}</bdi>
                        <bdi dir="auto" className="font-mono">{fmt(row.completedAt ?? row.verifiedAt)}</bdi>
                        {row.sha256 ? <bdi dir="ltr" className="font-mono">SHA-256 {row.sha256.slice(0, 12)}…</bdi> : null}
                      </div>
                      {row.errorSafe ? <div className="font-medium text-[var(--gym-danger)]">{row.errorSafe}</div> : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {row.sha256 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="px-2"
                          aria-label={`${t('home.copyHash')} ${row.fileName}`}
                          title={copiedHash === row.sha256 ? t('home.hashCopied') : t('home.copyHash')}
                          onClick={() => void copyDigest(row.sha256!)}
                        >
                          {copiedHash === row.sha256 ? <Check aria-hidden="true" className="size-3.5 text-[var(--gym-success)]" /> : <Copy aria-hidden="true" className="size-3.5" />}
                        </Button>
                      ) : null}
                      <Button type="button" variant="outline" size="sm" loading={verifyingId === row.id} onClick={() => void verifyBackup(row.id)}>
                        {verifyingId !== row.id ? <ShieldCheck aria-hidden="true" className="size-3.5" /> : null}
                        <span>{t('home.verifyRow')}</span>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card id="home-session" className="scroll-mt-4 p-4 sm:p-5">
          <div className="grid gap-5 lg:grid-cols-2 lg:gap-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold">{t('home.sessionCard')}</h2>
                <bdi dir="ltr" className="font-mono text-[11px] text-[var(--gym-text-muted)]">#{auth.session.id.slice(0, 8)}</bdi>
              </div>
              <dl className="divide-y divide-[var(--gym-border)] text-xs">
                {[
                  { label: t('home.lastActivity'), value: fmt(auth.session.lastActivityAt), warn: false },
                  { label: t('home.idleExpiresAt'), value: fmt(auth.session.idleExpiresAt), warn: true },
                  { label: t('home.expiresAt'), value: fmt(auth.session.expiresAt), warn: false },
                ].map(({ label, value, warn }) => (
                  <div key={label} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <dt className={cn(warn ? 'font-medium text-[var(--gym-warning)]' : 'text-[var(--gym-text-muted)]')}>{label}</dt>
                    <dd><bdi dir="auto" className="font-mono text-[11px] font-semibold">{value}</bdi></dd>
                  </div>
                ))}
              </dl>
              <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[var(--gym-text-muted)]">
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[var(--gym-success)]" />
                <span>{t('home.auditNote')}</span>
              </p>
            </div>

            <div className="space-y-3 border-t border-[var(--gym-border)] pt-4 lg:border-s lg:border-t-0 lg:ps-6 lg:pt-0">
              <h2 className="text-sm font-bold">{t('home.dbCard')}</h2>
              <dl className="divide-y divide-[var(--gym-border)] text-xs">
                <div className="flex items-center justify-between gap-3 py-2">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.currency')}</dt>
                  <dd dir="ltr" className="font-mono font-semibold">{info.defaults.currencyCode}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.timezone')}</dt>
                  <dd dir="ltr" className="font-mono font-semibold">{info.defaults.timezone}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.dateFormat')}</dt>
                  <dd dir="ltr" className="font-mono font-semibold">{info.defaults.dateFormat}</dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.completeTitle')}</dt>
                  <dd><bdi dir="auto" className="font-mono text-[11px] font-semibold">{fmt(info.setup.setupCompletedAt)}</bdi></dd>
                </div>
              </dl>
            </div>
          </div>
        </Card>

        <section aria-label={t('home.nextPhases')} className="border-t border-[var(--gym-border)] pt-4 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <FolderArchive aria-hidden="true" className="size-3.5 text-[var(--gym-text-muted)]" />
            <h2 className="text-xs font-bold">{t('home.nextPhases')}</h2>
            <Badge tone="neutral" className="text-[10px]">{t('home.planned')}</Badge>
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
            {PLANNED_MODULES.map(({ key, phase, icon: Icon }) => (
              <li key={key} className="inline-flex items-center gap-1.5 text-[11px] text-[var(--gym-text-muted)]">
                <Icon aria-hidden="true" className="size-3.5 shrink-0 opacity-80" />
                <span>{t(key)}</span>
                <bdi dir="ltr" className="font-mono text-[10px] font-semibold">({phase})</bdi>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--gym-text-muted)]">{t('home.nextPhasesBody')}</p>
        </section>
      </div>
    </div>
  );
}
