import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarCheck2,
  Check,
  Copy,
  Database,
  FileCheck2,
  FolderArchive,
  Fingerprint,
  HardDrive,
  History,
  Landmark,
  LockKeyhole,
  LogOut,
  Pin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Timer,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { ErrorPayload } from '@shared/errors';
import type { DensityKey } from '@shared/design-tokens';
import type { MessageKey } from '@shared/i18n/messages';
import type { AuthResultDto, BackupRecordDto, BootstrapInfoDto, VerifiedBackupDto } from '@shared/ipc/contracts';
import {
  Alert,
  Badge,
  BrandLockup,
  Button,
  Card,
  Checkbox,
  IconTile,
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

function statusTone(status: BackupRecordDto['status']): 'success' | 'danger' | 'warning' | 'neutral' {
  if (status === 'verified') return 'success';
  if (status === 'corrupted' || status === 'failed') return 'danger';
  if (status === 'missing') return 'warning';
  return 'neutral';
}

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
      <div className="mx-auto grid w-full max-w-[1500px] gap-5 px-4 py-5 sm:px-6 xl:grid-cols-[16.5rem_minmax(0,1fr)] xl:gap-7">
        <aside className="hidden flex-col gap-4 xl:sticky xl:top-5 xl:flex xl:self-start">
          <BrandLockup title={t('app.name')} subtitle={t('app.offlineReady')} size={42} />

          <div className="surface-card space-y-3 p-4">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--gym-radius-input)] bg-[var(--gym-primary-soft)] text-[var(--gym-primary-text)]">
                <Landmark aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold">{gymTitle}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--gym-text-muted)]">
                  <StatusDot tone="success" pulse />
                  <span dir="ltr" className="font-mono">{info.defaults.currencyCode} · v{info.setup.database.currentVersion}</span>
                </div>
              </div>
            </div>
          </div>

          <nav aria-label={t('home.jumpTo')} className="surface-card space-y-1 p-2">
            <div className="px-2.5 pt-1.5 pb-2 text-[10px] font-bold uppercase tracking-wide text-[var(--gym-text-muted)]">
              {t('home.activeNow')}
            </div>
            {[
              { href: '#home-overview', icon: Activity, label: t('home.overview') },
              { href: '#home-backups', icon: FolderArchive, label: t('home.backupCard') },
              { href: '#home-session', icon: Fingerprint, label: t('home.sessionCard') },
            ].map(({ href, icon: Icon, label }) => (
              <a
                key={href}
                href={href}
                className="flex items-center gap-2.5 rounded-[var(--gym-radius-input)] px-2.5 py-2 text-xs font-semibold text-[var(--gym-text)] transition-colors hover:bg-[var(--gym-primary-soft)]"
              >
                <Icon aria-hidden="true" className="size-4 text-[var(--gym-primary-text)]" />
                <span>{label}</span>
              </a>
            ))}
          </nav>

          <div className="surface-card space-y-1.5 p-3">
            <div className="flex items-center justify-between px-1.5 pb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--gym-text-muted)]">
              <span>{t('home.nextPhases')}</span>
              <Badge tone="neutral" className="px-1.5 text-[9px]">{t('home.planned')}</Badge>
            </div>
            {PLANNED_MODULES.map(({ key, phase, icon: Icon }) => (
              <div key={key} className="flex items-center gap-2.5 rounded-[var(--gym-radius-input)] px-1.5 py-1.5 text-xs text-[var(--gym-text-muted)]">
                <Icon aria-hidden="true" className="size-3.5 shrink-0 opacity-75" />
                <span className="min-w-0 flex-1 truncate">{t(key)}</span>
                <span dir="ltr" className="font-mono text-[10px] font-bold">{phase}</span>
              </div>
            ))}
          </div>
        </aside>

        <div className="flex min-w-0 flex-col gap-5">
          <header className="glass-panel flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="xl:hidden">
                <BrandLockup title={gymTitle} size={40} />
              </span>
              <div className="hidden min-w-0 xl:block">
                <div className="text-[11px] font-bold text-[var(--gym-text-muted)]">{gymTitle}</div>
                <h1 className="text-xl font-bold">{t('home.overview')}</h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex items-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute start-2.5 z-10 size-3 rounded-full bg-[var(--gym-primary)] ring-2 ring-[var(--gym-input-bg)]"
                />
                <SelectInput
                  aria-label={t('setup.theme')}
                  className="w-44 [&>select]:ps-7"
                  value={themeKey}
                  onChange={(e) => setThemeKey(e.target.value)}
                >
                  {info.catalogs.themes.map((th) => (
                    <option key={th.key} value={th.key}>{locale === 'ar' ? th.nameAr : th.name}</option>
                  ))}
                </SelectInput>
              </div>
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
              <LanguageToggle />
              <div className="mx-0.5 hidden h-6 w-px bg-[var(--gym-border)] sm:block" aria-hidden="true" />
              <Button type="button" variant="secondary" size="sm" onClick={() => void lockNow()}>
                <LockKeyhole aria-hidden="true" className="size-3.5" />
                <span>{t('home.lock')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-[rgb(var(--gym-danger-rgb)/0.4)] text-[var(--gym-danger)] hover:border-[var(--gym-danger-solid)] hover:bg-[var(--gym-danger-soft)]"
                onClick={() => void logoutNow()}
              >
                <LogOut aria-hidden="true" className="size-3.5 rtl-flip" />
                <span>{t('home.logout')}</span>
              </Button>
            </div>
          </header>

          <section className="flex flex-wrap items-center gap-3 rounded-[var(--gym-radius-card)] border border-[var(--gym-border)] bg-[rgb(var(--gym-surface-rgb)/0.7)] px-4 py-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--gym-primary),var(--gym-primary-active))] text-sm font-bold text-[var(--gym-primary-foreground)] shadow-[0_6px_16px_-8px_rgb(var(--gym-primary-rgb)/0.7)]">
              {initialsOf(auth.user.displayName)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--gym-text-muted)]">{t('home.signedInAs')}</span>
                <span className="text-sm font-bold">{auth.user.displayName}</span>
                <span dir="ltr" className="font-mono text-xs text-[var(--gym-text-muted)]">{auth.user.username}</span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--gym-text-muted)]">{t('home.subtitle')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
              <Badge tone="info">{roleLabel}</Badge>
              <Badge tone="neutral">
                {auth.user.roleKey === 'owner' ? t('home.ownerAllPermissions') : t('home.permissionCount', { count: auth.user.permissions.length })}
              </Badge>
            </div>
          </section>

          {notice ? (
            <Alert tone={notice.tone} title={notice.title}>
              {notice.body}
            </Alert>
          ) : null}

          <section id="home-overview" aria-label={t('home.overview')} className="grid scroll-mt-4 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="space-y-3 animate-rise">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statSchema')}</span>
                <IconTile icon={Database} size="sm" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span dir="ltr" className="font-mono text-2xl font-bold leading-none">v{info.setup.database.currentVersion}</span>
                <span dir="ltr" className="font-mono text-[11px] text-[var(--gym-text-muted)]">/ v{info.setup.database.latestVersion}</span>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5">
                  <StatusDot tone={info.setup.database.integrityOk ? 'success' : 'danger'} />
                  <span>integrity: {info.setup.database.integrityOk ? 'OK' : 'FAILED'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <StatusDot tone={info.setup.database.foreignKeysOk ? 'success' : 'danger'} />
                  <span>FK: {info.setup.database.foreignKeysOk ? 'OK' : 'FAILED'}</span>
                </span>
              </div>
            </Card>

            <Card className="space-y-3 animate-rise stagger-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statVerified')}</span>
                <IconTile icon={ShieldCheck} size="sm" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold leading-none tabular-nums">{loadingList && records.length === 0 ? '…' : stats.verifiedCount}</span>
                <span className="text-[11px] text-[var(--gym-text-muted)] tabular-nums">/ {records.length}</span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--gym-text-muted)]">
                <HardDrive aria-hidden="true" className="size-3.5" />
                <span dir="ltr" className="font-mono">SHA-256 · manifest</span>
              </div>
            </Card>

            <Card className="space-y-3 animate-rise stagger-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statPinned')}</span>
                <IconTile icon={Pin} size="sm" />
              </div>
              <div className="text-2xl font-bold leading-none tabular-nums">{loadingList && records.length === 0 ? '…' : stats.pinnedCount}</div>
              <div className="text-[11px] text-[var(--gym-text-muted)]">{t('home.pinBackup')}</div>
            </Card>

            <Card className="space-y-3 animate-rise stagger-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.statLatest')}</span>
                <IconTile icon={History} size="sm" />
              </div>
              {stats.latest ? (
                <>
                  <div className="font-mono text-xl font-bold leading-none tabular-nums">
                    {(stats.latest.sizeBytes / 1024).toFixed(1)} <span className="text-xs font-semibold text-[var(--gym-text-muted)]">KiB</span>
                  </div>
                  <div dir="ltr" className="truncate text-start font-mono text-[11px] text-[var(--gym-text-muted)]">
                    {fmt(stats.latest.completedAt ?? stats.latest.verifiedAt)}
                  </div>
                </>
              ) : (
                <div className="py-1 text-xs font-medium text-[var(--gym-text-muted)]">{t('home.noVerifiedYet')}</div>
              )}
            </Card>
          </section>

          <div className="grid items-start gap-5 lg:grid-cols-3">
            <Card id="home-session" className="scroll-mt-4 space-y-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <IconTile icon={Fingerprint} size="sm" />
                  <h2 className="text-base font-bold">{t('home.sessionCard')}</h2>
                </div>
                <Badge tone="neutral" className="font-mono">#{auth.session.id.slice(0, 8)}</Badge>
              </div>
              <div className="grid gap-2.5 text-xs sm:grid-cols-3">
                <div className="soft-panel space-y-1.5 p-3.5">
                  <div className="flex items-center gap-1.5 text-[var(--gym-text-muted)]">
                    <Activity aria-hidden="true" className="size-3.5" />
                    <span>{t('home.lastActivity')}</span>
                  </div>
                  <div dir="ltr" className="text-start font-mono text-[11px] font-semibold leading-relaxed text-[var(--gym-text)]">{fmt(auth.session.lastActivityAt)}</div>
                </div>
                <div className="soft-panel space-y-1.5 border-[rgb(var(--gym-warning-rgb)/0.4)] p-3.5">
                  <div className="flex items-center gap-1.5 text-[var(--gym-warning)]">
                    <Timer aria-hidden="true" className="size-3.5" />
                    <span>{t('home.idleExpiresAt')}</span>
                  </div>
                  <div dir="ltr" className="text-start font-mono text-[11px] font-semibold leading-relaxed text-[var(--gym-text)]">{fmt(auth.session.idleExpiresAt)}</div>
                </div>
                <div className="soft-panel space-y-1.5 p-3.5">
                  <div className="flex items-center gap-1.5 text-[var(--gym-text-muted)]">
                    <LockKeyhole aria-hidden="true" className="size-3.5" />
                    <span>{t('home.expiresAt')}</span>
                  </div>
                  <div dir="ltr" className="text-start font-mono text-[11px] font-semibold leading-relaxed text-[var(--gym-text)]">{fmt(auth.session.expiresAt)}</div>
                </div>
              </div>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-[var(--gym-text-muted)]">
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[var(--gym-success)]" />
                <span>{t('home.auditNote')}</span>
              </p>
            </Card>

            <Card className="space-y-3.5">
              <div className="flex items-center gap-2.5">
                <IconTile icon={Database} size="sm" />
                <h2 className="text-base font-bold">{t('home.dbCard')}</h2>
              </div>
              <dl className="divide-y divide-[var(--gym-border)] text-xs">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.currency')}</dt>
                  <dd dir="ltr" className="font-mono font-bold">{info.defaults.currencyCode}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.timezone')}</dt>
                  <dd dir="ltr" className="font-mono font-semibold">{info.defaults.timezone}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.dateFormat')}</dt>
                  <dd dir="ltr" className="font-mono font-semibold">{info.defaults.dateFormat}</dd>
                </div>
                <div className="space-y-1 pt-2.5">
                  <dt className="text-[var(--gym-text-muted)]">{t('setup.completeTitle')}</dt>
                  <dd dir="ltr" className="text-start font-mono text-[11px] font-semibold">{fmt(info.setup.setupCompletedAt)}</dd>
                </div>
              </dl>
            </Card>
          </div>

          <Card id="home-backups" className="scroll-mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <IconTile icon={FolderArchive} />
                <div className="min-w-0">
                  <h2 className="text-base font-bold">{t('home.backupCard')}</h2>
                  <div dir="ltr" className="mt-1 truncate text-start font-mono text-[11px] text-[var(--gym-text-muted)]">{info.defaultBackupDir}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <Checkbox label={t('home.pinBackup')} className="me-1 text-xs" checked={pin} onChange={(e) => setPin(e.target.checked)} />
                <Button type="button" variant="outline" size="sm" loading={loadingList} onClick={() => void refresh()}>
                  {!loadingList ? <RefreshCw aria-hidden="true" className="size-3.5" /> : null}
                  <span>{t('common.refresh')}</span>
                </Button>
                <Button type="button" size="sm" loading={creating} onClick={() => void createBackup()}>
                  <ShieldCheck aria-hidden="true" className="size-3.5" />
                  <span>{t('home.createBackup')}</span>
                </Button>
              </div>
            </div>

            {created ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gym-radius-input)] border border-[rgb(var(--gym-success-rgb)/0.4)] bg-[var(--gym-success-soft)] px-3.5 py-3 text-xs animate-pop-in">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-[var(--gym-success)]">
                    <FileCheck2 aria-hidden="true" className="size-3.5" />
                    <span>{t('setup.backupHash')}</span>
                  </div>
                  <div dir="ltr" data-testid="manual-backup-sha256" className="break-all text-start font-mono text-[var(--gym-text)]">{created.sha256}</div>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => void copyDigest(created.sha256)}>
                  {copiedHash === created.sha256 ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                  <span>{copiedHash === created.sha256 ? t('home.hashCopied') : t('home.copyHash')}</span>
                </Button>
              </div>
            ) : null}

            {records.length === 0 && !loadingList ? (
              <div className="rounded-[var(--gym-radius-input)] border border-dashed border-[var(--gym-border-strong)] p-6 text-center text-sm text-[var(--gym-text-muted)]">
                {t('home.noBackups')}
              </div>
            ) : (
              <ul className="space-y-2.5">
                {records.map((row) => {
                  const tone = statusTone(row.status);
                  return (
                    <li
                      key={row.id}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-3 rounded-[var(--gym-radius-input)] border bg-[var(--gym-surface-alt)] px-3.5 py-3 transition-colors hover:border-[var(--gym-border-strong)]',
                        row.status === 'verified' ? 'border-[var(--gym-border)]' : 'border-[rgb(var(--gym-warning-rgb)/0.45)]',
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span
                          className={cn(
                            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[10px] border',
                            tone === 'success'
                              ? 'border-[rgb(var(--gym-success-rgb)/0.35)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]'
                              : tone === 'danger'
                                ? 'border-[rgb(var(--gym-danger-rgb)/0.35)] bg-[var(--gym-danger-soft)] text-[var(--gym-danger)]'
                                : 'border-[var(--gym-border)] bg-[var(--gym-surface)] text-[var(--gym-warning)]',
                          )}
                        >
                          {row.isPinned ? <Pin aria-hidden="true" className="size-3.5" /> : <FileCheck2 aria-hidden="true" className="size-3.5" />}
                        </span>
                        <div className="min-w-0 space-y-1.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span dir="ltr" className="font-mono font-bold text-[var(--gym-text)]">{row.fileName}</span>
                            <Badge tone={tone} dot>{row.status}</Badge>
                            <Badge tone="neutral">{row.triggerType}</Badge>
                            {row.isPinned ? <Badge tone="info">pinned</Badge> : null}
                            {!row.existsOnDisk ? <Badge tone="warning">not on disk</Badge> : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-[var(--gym-text-muted)]">
                            <span className="tabular-nums">{(row.sizeBytes / 1024).toFixed(1)} KiB</span>
                            <span dir="ltr" className="font-mono">v{row.dbSchemaVersion}</span>
                            <span dir="ltr" className="font-mono">{fmt(row.completedAt ?? row.verifiedAt)}</span>
                            {row.sha256 ? <span dir="ltr" className="font-mono">SHA-256 {row.sha256.slice(0, 14)}…</span> : null}
                          </div>
                          {row.errorSafe ? <div className="font-medium text-[var(--gym-danger)]">{row.errorSafe}</div> : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {row.sha256 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="px-2.5"
                            aria-label={`${t('home.copyHash')} ${row.fileName}`}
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

          <div className="flex items-start gap-3 rounded-[var(--gym-radius-card)] border border-dashed border-[var(--gym-border-strong)] bg-[rgb(var(--gym-surface-rgb)/0.55)] px-4 py-3.5">
            <UserRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--gym-text-muted)]" />
            <div className="space-y-1">
              <h2 className="text-xs font-bold">{t('home.nextPhases')}</h2>
              <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('home.nextPhasesBody')}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
