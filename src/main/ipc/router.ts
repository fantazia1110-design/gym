import { ZodError } from 'zod';
import {
  AppError,
  type ErrorPayload,
  type Result,
  fail,
  ok,
  toErrorPayload,
} from '../../shared/errors';
import {
  GYM_CMD_CHANNEL,
  IPC_COMMANDS,
  IPC_PAYLOAD_MAX_CHARS,
  type IpcCommandKey,
  type IpcCommandOutputs,
  isAllowedCommand,
} from '../../shared/ipc/contracts';

export type CommandHandler<K extends IpcCommandKey> = (
  payload: import('zod').output<(typeof IPC_COMMANDS)[K]>,
) => Promise<IpcCommandOutputs[K]> | IpcCommandOutputs[K];

export type CommandHandlers = {
  [K in IpcCommandKey]: CommandHandler<K>;
};

export interface IpcMainLike {
  handle(channel: string, listener: (event: { senderFrame?: { url?: string } | null }, envelope: unknown) => Promise<Result<unknown>>): void;
}

export function payloadSizeError(envelope: unknown): ErrorPayload | null {
  let serialized: string;
  try {
    serialized = JSON.stringify(envelope) ?? '';
  } catch {
    return { code: 'VALIDATION_ERROR', message: 'IPC payload is not JSON-serializable.', messageKey: 'errors.validation' };
  }
  if (serialized.length > IPC_PAYLOAD_MAX_CHARS) {
    return {
      code: 'RATE_LIMITED',
      message: `IPC payload exceeds the ${IPC_PAYLOAD_MAX_CHARS}-character limit for this channel.`,
      messageKey: 'errors.payloadTooLarge',
    };
  }
  return null;
}

/**
 * Pure, Electron-independent dispatcher: allowlist -> size guard -> per-command Zod -> handler -> safe Result.
 * Never exposes stack traces, SQL text, or unknown thrown values to the renderer.
 */
export async function dispatchIpcCommand(handlers: CommandHandlers, envelope: unknown): Promise<Result<unknown>> {
  const oversized = payloadSizeError(envelope);
  if (oversized) return fail(oversized);
  if (envelope === null || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return fail({ code: 'VALIDATION_ERROR', message: 'Invalid IPC request envelope.' });
  }
  const { command, payload } = envelope as { command?: unknown; payload?: unknown };
  if (typeof command !== 'string' || !isAllowedCommand(command)) {
    // Include only a short, character-filtered command label so a stale/mismatched renderer can be diagnosed safely.
    const reportedCommand = typeof command === 'string'
      ? command.replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 80) || '(invalid)'
      : '(missing)';
    return fail({
      code: 'UNKNOWN_COMMAND',
      message: `IPC command "${reportedCommand}" is not in the application allowlist.`,
      messageKey: 'errors.unknownCommand',
    });
  }
  const schema = IPC_COMMANDS[command];
  let parsed: unknown;
  try {
    parsed = schema.parse(payload);
  } catch (error) {
    return fail(toErrorPayload(error));
  }
  try {
    const handler = handlers[command] as (input: unknown) => Promise<unknown> | unknown;
    const data = await handler(parsed);
    // Force plain structured-clone-safe data and ensure no accidental class/Error leakage.
    return ok(JSON.parse(JSON.stringify(data ?? null)) as unknown);
  } catch (error) {
    if (error instanceof ZodError) return fail(toErrorPayload(error));
    return fail(toErrorPayload(error));
  }
}

export function registerIpcMain(
  ipcMain: IpcMainLike,
  handlers: CommandHandlers,
  isTrustedRendererUrl: (url: string) => boolean,
  onRejectedSender?: (url: string) => void,
  isCommandAllowed?: (envelope: unknown) => boolean,
): void {
  ipcMain.handle(GYM_CMD_CHANNEL, async (event, envelope) => {
    const url = event.senderFrame?.url ?? '';
    if (!isTrustedRendererUrl(url)) {
      onRejectedSender?.(url);
      return fail(
        new AppError('FORBIDDEN', 'Rejected IPC call from an untrusted renderer origin.', { messageKey: 'errors.forbidden' }).toPayload(),
      );
    }
    if (isCommandAllowed && !isCommandAllowed(envelope)) {
      return fail(new AppError('FORBIDDEN', 'License verification is required before using the club workspace.', { messageKey: 'errors.forbidden' }).toPayload());
    }
    return dispatchIpcCommand(handlers, envelope);
  });
}
