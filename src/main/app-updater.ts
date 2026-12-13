import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { AppUpdateAction, AppUpdateState } from '../shared/ipc/contracts';

const initialState = (): AppUpdateState => ({
  status: app.isPackaged ? 'idle' : 'unsupported',
  currentVersion: app.getVersion(),
  availableVersion: null,
  percent: null,
  message: null,
});

export class AppUpdateController {
  private state = initialState();
  private readonly listeners = new Set<(state: AppUpdateState) => void>();

  constructor() {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;

    autoUpdater.on('checking-for-update', () => this.setState({ status: 'checking', message: null, percent: null }));
    autoUpdater.on('update-available', (info) => this.setState({ status: 'available', availableVersion: info.version, percent: null, message: null }));
    autoUpdater.on('update-not-available', (info) => this.setState({ status: 'not-available', availableVersion: info.version, percent: null, message: null }));
    autoUpdater.on('download-progress', (progress) => this.setState({ status: 'downloading', percent: Math.max(0, Math.min(100, progress.percent)), message: null }));
    autoUpdater.on('update-downloaded', (info) => this.setState({ status: 'downloaded', availableVersion: info.version, percent: 100, message: null }));
    autoUpdater.on('error', (error) => this.setState({ status: 'error', percent: null, message: error.message.slice(0, 240) || 'Update check failed.' }));

    if (app.isPackaged) {
      const startupCheck = setTimeout(() => { void this.run('check'); }, 12_000);
      startupCheck.unref?.();
      const periodicCheck = setInterval(() => {
        if (!['checking', 'downloading', 'downloaded', 'installing'].includes(this.state.status)) void this.run('check');
      }, 6 * 60 * 60 * 1_000);
      periodicCheck.unref?.();
    }
  }

  getState(): AppUpdateState {
    return { ...this.state };
  }

  subscribe(listener: (state: AppUpdateState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async run(action: AppUpdateAction): Promise<AppUpdateState> {
    if (!app.isPackaged) {
      this.setState({ status: 'unsupported', message: 'Updates are available in the installed desktop app.' });
      return this.getState();
    }

    try {
      if (action === 'check') {
        this.setState({ status: 'checking', availableVersion: null, percent: null, message: null });
        await autoUpdater.checkForUpdates();
      } else if (action === 'download') {
        if (this.state.status !== 'available') return this.getState();
        this.setState({ status: 'downloading', percent: 0, message: null });
        await autoUpdater.downloadUpdate();
      } else if (action === 'install') {
        if (this.state.status !== 'downloaded') return this.getState();
        this.setState({ status: 'installing', message: null });
        setTimeout(() => autoUpdater.quitAndInstall(), 0);
      }
    } catch (error) {
      this.setState({
        status: 'error',
        percent: null,
        message: error instanceof Error ? error.message.slice(0, 240) : 'Update check failed.',
      });
    }
    return this.getState();
  }

  private setState(patch: Partial<AppUpdateState>): void {
    this.state = { ...this.state, ...patch, currentVersion: app.getVersion() };
    const snapshot = this.getState();
    for (const listener of this.listeners) listener(snapshot);
  }
}
