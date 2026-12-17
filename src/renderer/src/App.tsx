import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { MonitorX, RefreshCw } from 'lucide-react';
import type { ErrorPayload } from '@shared/errors';
import type { AuthResultDto, BootstrapInfoDto, FirstRunResultDto, LicenseStatusDto } from '@shared/ipc/contracts';
import { Alert, BrandLockup, BrandMark, Button, Card, Spinner } from '@renderer/components/ui';
import { WindowHeader } from '@renderer/components/ui/WindowHeader';
import { SignInScreen } from '@renderer/features/auth/SignInScreen';
import { PasswordChangeScreen } from '@renderer/features/auth/PasswordChangeScreen';
const WorkspaceHome = lazy(() => import('@renderer/features/home/WorkspaceHome').then((module) => ({ default: module.WorkspaceHome })));
import { FirstRunWizard } from '@renderer/features/setup/FirstRunWizard';
import { LocalAccountWelcome } from '@renderer/features/setup/LocalAccountWelcome';
import { LicenseActivation } from '@renderer/features/licensing/LicenseActivation';
import { I18nProvider, useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc, errorPayloadOf, hasBridge } from '@renderer/lib/bridge';
import { resetAppScroll } from '@renderer/lib/scroll-reset';
import { ThemeProvider, useTheme } from '@renderer/theme/ThemeProvider';

type LoadState =
  | { phase: 'loading' }
  | { phase: 'error'; error: ErrorPayload }
  | { phase: 'ready'; info: BootstrapInfoDto };

const PREVIEW_AUTO_LOGIN = import.meta.env.DEV && import.meta.env.VITE_BROWSER_PREVIEW === 'true' && new URLSearchParams(window.location.search).get('showAuth') !== '1';
const POINTER_FOLLOW_SELECTOR = [
  '.gym-button:not(:disabled)', '.gym-nav-item:not([aria-disabled="true"])', '.gym-hero', '.surface-card', '.card-interactive',
  '.dashboard-stat', '.icon-tile', '.control-base:not(:disabled)', 'a[href]',
  '[role="button"]:not([aria-disabled="true"])', '[role="tab"]', '[role="option"]', '[role="menuitem"]', 'summary',
].join(',');

function AppInner() {
  const { t, setLocale } = useI18n();
  const { setThemeKey, setDensity, mouseEffectsEnabled } = useTheme();
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  const [completed, setCompleted] = useState<FirstRunResultDto | null>(null);
  const [accountChoiceResolved, setAccountChoiceResolved] = useState(false);
  // Bearer token stays in memory only; remembered-session restore is performed through the secure Main-side vault.
  const [auth, setAuth] = useState<AuthResultDto | null>(null);
  const [nextLoginUsername, setNextLoginUsername] = useState('');
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatusDto | null>(null);
  const [previewLoginFailed, setPreviewLoginFailed] = useState(false);
  const [rememberedRestoreStatus, setRememberedRestoreStatus] = useState<'pending' | 'done'>('pending');
  const previewLoginRequested = useRef(false);
  const rememberedRestoreRequested = useRef(false);
  const appliedPersistedDefaults = useRef(false);

  useEffect(() => {
    const license = window.gym?.license;
    if (!license) {
      setLicenseStatus({ enforced: false, canUse: true, status: 'unmanaged', licenseId: null, licenseType: null, validUntil: null, message: null });
      return;
    }
    let mounted = true;
    const unsubscribe = license.onState((status) => { if (mounted) setLicenseStatus(status); });
    void license.getState().then((status) => { if (mounted) setLicenseStatus(status); }).catch(() => undefined);
    return () => { mounted = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!mouseEffectsEnabled) return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    if (!finePointer.matches) return;

    let activeTarget: HTMLElement | null = null;
    let pendingEvent: PointerEvent | null = null;
    let frame = 0;
    const root = document.documentElement;
    const clearActiveTarget = () => {
      activeTarget?.removeAttribute('data-pointer-active');
      activeTarget?.style.removeProperty('--pointer-x');
      activeTarget?.style.removeProperty('--pointer-y');
      activeTarget = null;
    };
    const clearPointer = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      pendingEvent = null;
      clearActiveTarget();
      root.removeAttribute('data-pointer-follow-active');
      root.style.removeProperty('--app-pointer-x');
      root.style.removeProperty('--app-pointer-y');
    };
    const updatePointerTarget = () => {
      frame = 0;
      const event = pendingEvent;
      pendingEvent = null;
      if (!event || event.pointerType !== 'mouse') return;
      root.setAttribute('data-pointer-follow-active', 'true');
      root.style.setProperty('--app-pointer-x', `${event.clientX}px`);
      root.style.setProperty('--app-pointer-y', `${event.clientY}px`);
      const element = event.target instanceof Element ? event.target : null;
      const target = element?.closest<HTMLElement>(POINTER_FOLLOW_SELECTOR) ?? null;
      if (target !== activeTarget) {
        clearActiveTarget();
        activeTarget = target;
        activeTarget?.setAttribute('data-pointer-active', 'true');
      }
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100));
      const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / Math.max(rect.height, 1)) * 100));
      target.style.setProperty('--pointer-x', `${x}%`);
      target.style.setProperty('--pointer-y', `${y}%`);
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      pendingEvent = event;
      if (!frame) frame = window.requestAnimationFrame(updatePointerTarget);
    };
    const handlePointerOut = (event: PointerEvent) => {
      if (!event.relatedTarget) clearPointer();
    };
    const handleBlur = () => clearPointer();

    document.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerout', handlePointerOut);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerout', handlePointerOut);
      window.removeEventListener('blur', handleBlur);
      clearPointer();
    };
  }, [mouseEffectsEnabled]);

  // Apply persisted locale/theme/density once on initial bootstrap (including resume); never clobber
  // live Step 5 preview choices when bootstrap refreshes after setup completes.
  useEffect(() => {
    if (state.phase !== 'ready' || appliedPersistedDefaults.current) return;
    appliedPersistedDefaults.current = true;
    setLocale(state.info.defaults.locale);
    setThemeKey(state.info.defaults.themeKey);
    setDensity(state.info.defaults.density);
  }, [state, setLocale, setThemeKey, setDensity]);

  const load = useCallback(async (retryStartup = false) => {
    setState({ phase: 'loading' });
    if (!hasBridge()) {
      setState({ phase: 'error', error: { code: 'FORBIDDEN', message: 'DESKTOP_BRIDGE_UNAVAILABLE' } });
      return;
    }
    try {
      const info = retryStartup
        ? await callIpc('app.retryStartup', {})
        : await callIpc('app.getBootstrap', {});
      setState({ phase: 'ready', info });
    } catch (error) {
      setState({ phase: 'error', error: errorPayloadOf(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (
      state.phase !== 'ready' || !state.info.setup.setupCompleted ||
      PREVIEW_AUTO_LOGIN || rememberedRestoreRequested.current
    ) return;
    rememberedRestoreRequested.current = true;
    setRememberedRestoreStatus('pending');
    let mounted = true;
    void callIpc('auth.restoreRemembered', {})
      .then((result) => { if (mounted && result) setAuth(result); })
      .catch(() => undefined)
      .finally(() => { if (mounted) setRememberedRestoreStatus('done'); });
    return () => { mounted = false; };
  }, [state]);

  useEffect(() => {
    if (
      !PREVIEW_AUTO_LOGIN || state.phase !== 'ready' || !state.info.setup.setupCompleted || auth ||
      previewLoginFailed || previewLoginRequested.current
    ) return;
    previewLoginRequested.current = true;
    void fetch('/__preview/session', {
      method: 'POST',
      headers: { 'x-gym-preview': '1' },
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Preview session unavailable.');
        const result = await response.json() as AuthResultDto;
        if (!result || typeof result.token !== 'string' || !result.user) throw new Error('Invalid preview session.');
        setAuth(result);
      })
      .catch(() => {
        previewLoginRequested.current = false;
        setPreviewLoginFailed(true);
      });
  }, [auth, previewLoginFailed, state]);

  const viewKey =
    state.phase !== 'ready'
      ? state.phase
      : !state.info.setup.setupCompleted
        ? 'setup'
        : !auth && !PREVIEW_AUTO_LOGIN && rememberedRestoreStatus !== 'done'
          ? 'loading'
          : PREVIEW_AUTO_LOGIN && !auth && !previewLoginFailed
            ? 'loading'
            : !auth
              ? 'sign-in'
            : auth.session.locked
              ? 'locked'
              : 'workspace';

  // Top-level screen switches (sign-in <-> workspace <-> locked) also start from the top of [data-app-scroll].
  useEffect(() => {
    resetAppScroll();
  }, [viewKey]);

  if (state.phase === 'loading' || viewKey === 'loading') {
    return (
      <div className="app-canvas flex min-h-full items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4 text-center animate-fade-in">
          <BrandMark size={52} />
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--gym-text-muted)]">
            <Spinner />
            <span>{t('common.loading')}</span>
          </div>
        </div>
      </div>
    );
  }

  if (state.phase === 'error') {
    const noBridge = state.error.message === 'DESKTOP_BRIDGE_UNAVAILABLE';
    return (
      <div className="app-canvas flex min-h-full items-center justify-center p-5">
        <Card className="w-full max-w-lg space-y-5 p-6">
          <div className="flex items-center justify-between gap-3">
            <BrandLockup title={t('app.name')} size={40} />
            <span className="icon-tile size-10 border-[rgb(var(--gym-danger-rgb)/0.35)] text-[var(--gym-danger)]">
              <MonitorX aria-hidden="true" className="size-5" />
            </span>
          </div>
          <Alert tone="danger" title={noBridge ? 'Electron Bridge' : state.error.code}>
            {noBridge ? (
              <div className="space-y-2.5">
                <p>{t('setup.noBridge')}</p>
                <code dir="ltr" className="inline-block rounded-md border border-[var(--gym-border)] bg-[var(--gym-surface)] px-2.5 py-1 font-mono text-[0.8125rem] font-bold">
                  DESKTOP_BRIDGE_UNAVAILABLE
                </code>
              </div>
            ) : (
              state.error.message
            )}
          </Alert>
          {!noBridge ? (
            <Button type="button" size="lg" className="w-full" onClick={() => void load(true)}>
              <RefreshCw aria-hidden="true" className="size-4" />
              <span>{t('common.retry')}</span>
            </Button>
          ) : null}
        </Card>
      </div>
    );
  }

  const info = state.info;
  if (
    !info.setup.setupCompleted && !info.setup.hasOwner && !info.setup.pendingFirstBackup &&
    !accountChoiceResolved && !PREVIEW_AUTO_LOGIN
  ) {
    return <LocalAccountWelcome onCreateAccount={() => setAccountChoiceResolved(true)} />;
  }
  if (!info.setup.setupCompleted) {
    return (
      <FirstRunWizard
        info={info}
        onCompleted={(res) => {
          setCompleted(res);
          setAuth(null);
          void load();
        }}
      />
    );
  }

  if (licenseStatus?.enforced && !licenseStatus.canUse) {
    return <LicenseActivation status={licenseStatus} onStatus={setLicenseStatus} />;
  }

  const switchUser = async () => {
    if (auth) {
      try {
        await callIpc('auth.logout', { sessionToken: auth.token });
      } catch {
        // Token may already be expired; clear locally regardless.
      }
    }
    setAuth(null);
  };

  if (!auth) {
    return (
      <SignInScreen
        info={info}
        initialUsername={nextLoginUsername || completed?.ownerUsername || ''}
        onAuthenticated={(res) => { setNextLoginUsername(''); setAuth(res); }}
      />
    );
  }

  if (auth.user.mustChangePassword) {
    return <PasswordChangeScreen auth={auth} onChanged={(username) => { setNextLoginUsername(username); setAuth(null); }} />;
  }

  if (auth.session.locked) {
    return (
      <SignInScreen
        info={info}
        locked={{ token: auth.token, username: auth.user.username, displayName: auth.user.displayName }}
        onAuthenticated={(res) => setAuth(res)}
        onSwitchUser={() => void switchUser()}
      />
    );
  }

  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center" role="status"><Spinner /></div>}>
      <WorkspaceHome
      info={info}
      auth={auth}
      showSessionControls={!PREVIEW_AUTO_LOGIN}
      onProfileUpdated={async () => {
        const refreshedInfo = await callIpc('app.getBootstrap', {});
        setState((current) => current.phase === 'ready' ? { ...current, info: refreshedInfo } : current);
      }}
      onCredentialsChanged={(username) => { setNextLoginUsername(username); setAuth(null); }}
      onLocked={() => {
        if (PREVIEW_AUTO_LOGIN) {
          previewLoginRequested.current = false;
          setPreviewLoginFailed(false);
          setAuth(null);
        } else {
          setAuth({ ...auth, session: { ...auth.session, locked: true } });
        }
      }}
      onLoggedOut={() => {
        if (PREVIEW_AUTO_LOGIN) {
          previewLoginRequested.current = false;
          setPreviewLoginFailed(false);
        }
        setAuth(null);
        setCompleted(null);
        void load();
      }}
      />
    </Suspense>
  );
}

export default function App() {
  return (
    <I18nProvider initialLocale="ar">
      <ThemeProvider>
        <div data-app-scroll className="h-full overflow-y-auto bg-[var(--gym-bg)] text-[var(--gym-text)]">
          <WindowHeader />
          <AppInner />
        </div>
      </ThemeProvider>
    </I18nProvider>
  );
}
