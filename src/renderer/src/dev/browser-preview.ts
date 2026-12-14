/**
 * DEV-ONLY browser trial transport. Imported dynamically from main.tsx behind
 * `import.meta.env.DEV && import.meta.env.VITE_BROWSER_PREVIEW === 'true' && !window.gym`,
 * so production builds tree-shake this entire module out and still fail closed without Electron preload.
 */
import { fail, type Result } from '@shared/errors';
import type {
  GymBridge,
  IpcCommandInput,
  IpcCommandKey,
  IpcCommandOutputs,
} from '@shared/ipc/contracts';

const BASE = '/__preview';

async function postJson<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gym-preview': '1',
    },
    cache: 'no-store',
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`Preview request failed (${res.status})`);
  return (await res.json()) as T;
}

export function installBrowserPreviewBridge(): GymBridge {
  const bridge: GymBridge = Object.freeze({
    platform: 'browser-preview',
    async invoke<K extends IpcCommandKey>(
      command: K,
      payload: IpcCommandInput<K>,
    ): Promise<Result<IpcCommandOutputs[K]>> {
      try {
        const result = await postJson<Result<IpcCommandOutputs[K]>>('/ipc', { command, payload });
        if (!result || typeof result.ok !== 'boolean') {
          return fail({ code: 'INTERNAL_ERROR', message: 'Malformed response from local preview services.' });
        }
        return result;
      } catch {
        return fail({ code: 'INTERNAL_ERROR', message: 'Local preview services are unreachable or restarting.' });
      }
    },
    onEvent: () => () => undefined,
  });
  window.gym = bridge;
  return bridge;
}
