import type { ErrorPayload } from '@shared/errors';
import type {
  GymBridge,
  IpcCommandInput,
  IpcCommandKey,
  IpcCommandOutputs,
} from '@shared/ipc/contracts';

export class BridgeCallError extends Error {
  constructor(readonly payload: ErrorPayload) {
    super(payload.message);
    this.name = 'BridgeCallError';
  }
}

export function getBridge(): GymBridge {
  if (typeof window === 'undefined' || !window.gym) {
    throw new Error('DESKTOP_BRIDGE_UNAVAILABLE');
  }
  return window.gym;
}

export function hasBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.gym);
}

export async function callIpc<K extends IpcCommandKey>(
  command: K,
  payload: IpcCommandInput<K>,
): Promise<IpcCommandOutputs[K]> {
  const result = await getBridge().invoke(command, payload);
  if (!result.ok) throw new BridgeCallError(result.error);
  return result.data;
}

export function errorPayloadOf(error: unknown): ErrorPayload {
  if (error instanceof BridgeCallError) return error.payload;
  return {
    code: 'INTERNAL_ERROR',
    message: error instanceof Error ? error.message : 'Unexpected renderer error',
  };
}
