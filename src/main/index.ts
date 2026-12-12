import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrowserWindow, Menu, app, dialog, ipcMain, session, type OpenDialogOptions } from 'electron';
import { defaultMigrationsDir } from '../db/client';
import { getDefaultTheme } from '../shared/design-tokens/presets';
import { toErrorPayload } from '../shared/errors';
import { registerIpcMain } from './ipc/router';
import { resolveRuntimePaths } from './runtime-paths';
import { createMainServices, createResilientCommandHandlers, type MainServices } from './service-container';
import { AppUpdateController } from './app-updater';
import { GYM_UPDATE_CHANNEL, GYM_UPDATE_EVENT_CHANNEL, type AppUpdateAction, type AppUpdateState } from '../shared/ipc/contracts';
import { applyContentSecurityPolicy, hardenWebContents, isTrustedRendererUrl } from './window-security';

const devServerUrl = process.env['GYM_DEV_SERVER_URL'] || undefined;
const rendererFilePath = path.resolve(app.getAppPath(), 'dist/renderer/index.html');
// Sandboxed preload is bundled into a single CJS file with only `electron` external (scripts/build-preload.mts).
const preloadPath = path.resolve(__dirname, '../../preload.cjs');

let mainWindow: BrowserWindow | null = null;
let services: MainServices | null = null;
let startupError: ReturnType<typeof toErrorPayload> | null = null;

function logSafe(line: string, detail?: unknown): void {
  try {
    const logsDir = services?.paths.logsDir ?? path.join(os.tmpdir(), 'GymManagementSystem-logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const entry = JSON.stringify({ at: new Date().toISOString(), line, detail: detail ?? null });
    fs.appendFileSync(path.join(logsDir, 'main.log'), `${entry}\n`, 'utf8');
  } catch {
    // Logging failure must never crash the process.
  }
}

function createWindow(): BrowserWindow {
  const iconPath = path.resolve(app.getAppPath(), 'build/icons/icon.png');
  const win = new BrowserWindow({
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: getDefaultTheme('dark').colors.bg,
    title: 'HERO GYM',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });
  hardenWebContents(win.webContents, rendererFilePath, devServerUrl);
  win.webContents.on('context-menu', (_event, params) => {
    const flags = params.editFlags;
    const items = [
      ...(flags.canUndo ? [{ label: 'تراجع', role: 'undo' as const }] : []),
      ...(flags.canRedo ? [{ label: 'إعادة', role: 'redo' as const }] : []),
      ...(flags.canUndo || flags.canRedo ? [{ type: 'separator' as const }] : []),
      ...(flags.canCut ? [{ label: 'قص', role: 'cut' as const }] : []),
      ...(flags.canCopy ? [{ label: 'نسخ', role: 'copy' as const }] : []),
      ...(flags.canPaste ? [{ label: 'لصق', role: 'paste' as const }] : []),
      ...(flags.canSelectAll ? [{ type: 'separator' as const }, { label: 'تحديد الكل', role: 'selectAll' as const }] : []),
    ];
    if (items.some((item) => 'role' in item)) {
      Menu.buildFromTemplate(items).popup({ window: win });
    }
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(rendererFilePath);
  }
  return win;
}

async function initServices(): Promise<MainServices> {
  try {
    const paths = resolveRuntimePaths({
      platform: process.platform,
      appDataDir: app.getPath('appData'),
      userHomeDir: app.getPath('home'),
      installDir: app.getAppPath(),
      programDataDir: process.env['PROGRAMDATA'],
      env: process.env,
    });
    const svc = await createMainServices(paths, {
      appVersion: app.getVersion(),
      migrationsDir: defaultMigrationsDir(),
      selectBackupDirectory: async (defaultPath) => {
        const options: OpenDialogOptions = {
          title: 'اختيار مجلد النسخ الاحتياطية',
          defaultPath,
          properties: ['openDirectory', 'createDirectory'],
        };
        const result = mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options);
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
    });
    services = svc;
    startupError = null;
    return svc;
  } catch (error) {
    const safe = toErrorPayload(error);
    startupError = safe;
    logSafe('startup.failed', safe);
    throw error;
  }
}

function bootstrapMain(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'تحرير',
      submenu: [
        { label: 'تراجع', role: 'undo' },
        { label: 'إعادة', role: 'redo' },
        { type: 'separator' },
        { label: 'قص', role: 'cut' },
        { label: 'نسخ', role: 'copy' },
        { label: 'لصق', role: 'paste' },
        { type: 'separator' },
        { label: 'تحديد الكل', role: 'selectAll' },
      ],
    },
  ]));
  applyContentSecurityPolicy(session.defaultSession, devServerUrl);
  // Register the gym:cmd handler exactly once; it delegates to live services or surfaces startupError.
  registerIpcMain(
    ipcMain,
    createResilientCommandHandlers({
      getServices: () => services,
      getStartupError: () => startupError,
      retryStartup: initServices,
      onRecovered: (svc) => {
        services = svc;
        startupError = null;
      },
    }),
    (url) => isTrustedRendererUrl(url, rendererFilePath, devServerUrl),
    (url) => logSafe('ipc.rejected_untrusted_sender', { origin: url.slice(0, 80) }),
  );
  const updates = new AppUpdateController();
  updates.subscribe((state) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(GYM_UPDATE_EVENT_CHANNEL, state);
    }
  });
  ipcMain.handle(GYM_UPDATE_CHANNEL, async (event, action: unknown): Promise<AppUpdateState> => {
    const senderUrl = event.senderFrame?.url ?? '';
    if (!isTrustedRendererUrl(senderUrl, rendererFilePath, devServerUrl)) {
      logSafe('update.ipc.rejected_untrusted_sender', { origin: senderUrl.slice(0, 80) });
      return { status: 'error', currentVersion: app.getVersion(), availableVersion: null, percent: null, message: 'Update request rejected.' };
    }
    if (action !== 'state' && action !== 'check' && action !== 'download' && action !== 'install') {
      return { status: 'error', currentVersion: app.getVersion(), availableVersion: null, percent: null, message: 'Unknown update action.' };
    }
    return action === 'state' ? updates.getState() : updates.run(action as AppUpdateAction);
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    bootstrapMain();
    // Never exit silently on DB/backup gate failure: open the window so the renderer shows the safe
    // error code/message and offers Retry once the user resolves disk/path/integrity issues.
    try {
      await initServices();
    } catch {
      // startupError already recorded and logged safely; renderer receives it via app.getBootstrap.
    }
    mainWindow = createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
    });
  }).catch((error: unknown) => {
    logSafe('startup.fatal', error instanceof Error ? error.message : 'unknown');
    app.exit(1);
  });

  app.on('window-all-closed', () => {
    services?.close();
    services = null;
    app.quit();
  });
}
