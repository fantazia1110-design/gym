import { contextBridge, ipcRenderer } from 'electron';
import {
  GYM_CMD_CHANNEL,
  GYM_EVENT_CHANNEL,
  type GymBridge,
  type GymEventName,
  type IpcCommandInput,
  type IpcCommandKey,
  type IpcCommandOutputs,
  isAllowedCommand,
  isAllowedEvent,
} from '../shared/ipc/contracts';
import { fail, type Result } from '../shared/errors';

const bridge: GymBridge = {
  platform: process.platform,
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
