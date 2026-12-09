import { useCallback, useEffect, useRef, useState } from 'react';
import type { ErrorPayload } from '@shared/errors';
import type { AuthResultDto, BootstrapInfoDto, FirstRunResultDto } from '@shared/ipc/contracts';
import { Alert, Button, Spinner } from '@renderer/components/ui';
import { SignInScreen } from '@renderer/features/auth/SignInScreen';
import { WorkspaceHome } from '@renderer/features/home/WorkspaceHome';
import { FirstRunWizard } from '@renderer/features/setup/FirstRunWizard';
import { I18nProvider, useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc, errorPayloadOf, hasBridge } from '@renderer/lib/bridge';
import { ThemeProvider, useTheme } from '@renderer/theme/ThemeProvider';

type LoadState =
  | { phase: 'loading' }
  | { phase: 'error'; error: ErrorPayload }
  | { phase: 'ready'; info: BootstrapInfoDto };

function AppInner() {
  const { t, setLocale } = useI18n();
  const { setThemeKey, setDensity } = useTheme();
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  const [completed, setCompleted] = useState<FirstRunResultDto | null>(null);
  // Bearer token lives only in renderer memory (never localStorage/URL/logs); reload requires sign-in.
  const [auth, setAuth] = useState<AuthResultDto | null>(null);
  const appliedPersistedDefaults = useRef(false);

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

  if (state.phase === 'loading') {
    return (
      <div className="flex h-full items-center justify-center gap-3 text-sm text-[var(--gym-text-muted)]">
        <Spinner />
        <span>{t('common.loading')}</span>
      </div>
    );
  }

  if (state.phase === 'error') {
    const noBridge = state.error.message === 'DESKTOP_BRIDGE_UNAVAILABLE';
    return (
      <div className="mx-auto flex h-full max-w-xl flex-col justify-center gap-4 p-6">
        <Alert tone="danger" title={noBridge ? 'Electron Bridge' : state.error.code}>
          {noBridge ? (
            <div className="space-y-2">
              <p>{t('setup.noBridge')}</p>
              <code dir="ltr" className="inline-block rounded-[var(--gym-radius-input)] bg-[var(--gym-surface-alt)] px-2 py-0.5 font-mono text-xs">
                DESKTOP_BRIDGE_UNAVAILABLE
              </code>
            </div>
          ) : (
            state.error.message
          )}
        </Alert>
        {!noBridge ? (
          <Button type="button" variant="secondary" onClick={() => void load(true)}>
            {t('common.retry')}
          </Button>
        ) : null}
      </div>
    );
  }

  const info = state.info;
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
        initialUsername={completed?.ownerUsername ?? ''}
        onAuthenticated={(res) => setAuth(res)}
      />
    );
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
    <WorkspaceHome
      info={info}
      auth={auth}
      onLocked={() => setAuth({ ...auth, session: { ...auth.session, locked: true } })}
      onLoggedOut={() => {
        setAuth(null);
        setCompleted(null);
        void load();
      }}
    />
  );
}

export default function App() {
  return (
    <I18nProvider initialLocale="ar">
      <ThemeProvider>
        <div className="h-full overflow-y-auto bg-[var(--gym-bg)] text-[var(--gym-text)]">
          <AppInner />
        </div>
      </ThemeProvider>
    </I18nProvider>
  );
}
