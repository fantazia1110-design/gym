import { contextBridge, ipcRenderer } from 'electron';
import {
  GYM_CMD_CHANNEL,
  GYM_EVENT_CHANNEL,
  GYM_UPDATE_CHANNEL,
  GYM_UPDATE_EVENT_CHANNEL,
  GYM_LICENSE_CHANNEL,
  GYM_LICENSE_EVENT_CHANNEL,
  GYM_EDIT_MENU_CHANNEL,
  type LicenseStatusDto,
  type AppUpdateAction,
  type AppUpdateState,
  type GymBridge,
  type GymEventName,
  type IpcCommandInput,
  type IpcCommandKey,
  type IpcCommandOutputs,
  isAllowedCommand,
  isAllowedEvent,
} from '../shared/ipc/contracts';
import { fail, type Result } from '../shared/errors';

function isAppUpdateState(value: unknown): value is AppUpdateState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<AppUpdateState>;
  return typeof state.status === 'string'
    && typeof state.currentVersion === 'string'
    && (state.availableVersion === null || typeof state.availableVersion === 'string')
    && (state.percent === null || typeof state.percent === 'number')
    && (state.message === null || typeof state.message === 'string');
}

function invokeUpdate(action: AppUpdateAction): Promise<AppUpdateState> {
  return ipcRenderer.invoke(GYM_UPDATE_CHANNEL, action) as Promise<AppUpdateState>;
}

function isLicenseStatus(value: unknown): value is LicenseStatusDto {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<LicenseStatusDto>;
  return typeof state.enforced === 'boolean' && typeof state.canUse === 'boolean' && typeof state.status === 'string';
}

const bridge: GymBridge = {
  platform: process.platform,
  edit: Object.freeze({
    open: () => ipcRenderer.invoke(GYM_EDIT_MENU_CHANNEL) as Promise<boolean>,
  }),
  license: Object.freeze({
    getState: () => ipcRenderer.invoke(GYM_LICENSE_CHANNEL, { action: 'state' }) as Promise<LicenseStatusDto>,
    activate: (activationCode: string) => ipcRenderer.invoke(GYM_LICENSE_CHANNEL, { action: 'activate', activationCode }) as Promise<LicenseStatusDto>,
    onState(listener: (state: LicenseStatusDto) => void) {
      const wrapped = (_event: unknown, payload: unknown) => { if (isLicenseStatus(payload)) listener(payload); };
      ipcRenderer.on(GYM_LICENSE_EVENT_CHANNEL, wrapped);
      return () => ipcRenderer.removeListener(GYM_LICENSE_EVENT_CHANNEL, wrapped);
    },
  }),
  updates: Object.freeze({
    getState: () => invokeUpdate('state'),
    check: () => invokeUpdate('check'),
    download: () => invokeUpdate('download'),
    install: () => invokeUpdate('install'),
    onState(listener: (state: AppUpdateState) => void) {
      const wrapped = (_event: unknown, payload: unknown) => { if (isAppUpdateState(payload)) listener(payload); };
      ipcRenderer.on(GYM_UPDATE_EVENT_CHANNEL, wrapped);
      return () => ipcRenderer.removeListener(GYM_UPDATE_EVENT_CHANNEL, wrapped);
    },
  }),
  async invoke<K extends IpcCommandKey>(
    command: K,
    payload: IpcCommandInput<K>,
  ): Promise<Result<IpcCommandOutputs[K]>> {
    if (!isAllowedCommand(command)) {
      return fail({ code: 'UNKNOWN_COMMAND', message: 'Command is not allowlisted in preload.' });
    }
    try {
      const response = (await ipcRenderer.invoke(GYM_CMD_CHANNEL, { command, payload })) as Result<IpcCommandOutputs[K]>;
      if (!response || typeof response.ok !== 'boolean') {
        return fail({ code: 'INTERNAL_ERROR', message: 'Malformed response from main process.' });
      }
      return response;
    } catch {
      return fail({ code: 'INTERNAL_ERROR', message: 'IPC transport failed. The main process may be restarting.' });
    }
  },
  onEvent(event: GymEventName, listener: (data: unknown) => void): () => void {
    if (!isAllowedEvent(event)) return () => undefined;
    const wrapped = (_ipcEvent: unknown, payload: { event?: unknown; data?: unknown }) => {
      if (payload && payload.event === event) listener(payload.data);
    };
    ipcRenderer.on(GYM_EVENT_CHANNEL, wrapped);
    return () => {
      ipcRenderer.removeListener(GYM_EVENT_CHANNEL, wrapped);
    };
  },
};

contextBridge.exposeInMainWorld('gym', Object.freeze(bridge));
