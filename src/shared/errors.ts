import { ZodError } from 'zod';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'SESSION_EXPIRED'
  | 'SESSION_LOCKED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'STATE_CONFLICT'
  | 'BUSINESS_RULE_VIOLATION'
  | 'INSUFFICIENT_STOCK'
  | 'INSUFFICIENT_FUNDS'
  | 'IDEMPOTENCY_CONFLICT'
  | 'LOGIN_THROTTLED'
  | 'ACCOUNT_DISABLED'
  | 'WEAK_PASSWORD'
  | 'INVALID_CREDENTIALS'
  | 'RECOVERY_FAILED'
  | 'SETUP_ALREADY_COMPLETED'
  | 'MODULE_DISABLED'
  | 'APPROVAL_REQUIRED'
  | 'BACKUP_FAILED'
  | 'BACKUP_VERIFICATION_FAILED'
  | 'RESTORE_FAILED'
  | 'MIGRATION_FAILED'
  | 'INTEGRITY_ERROR'
  | 'NETWORK_PATH_FORBIDDEN'
  | 'ATTACHMENT_INVALID'
  | 'INTEGRATION_NOT_CONFIGURED'
  | 'OFFLINE_QUEUED'
  | 'UNKNOWN_COMMAND'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface FieldIssue {
  path: string;
  message: string;
}

export interface ErrorPayload {
  code: ErrorCode;
  message: string;
  messageKey?: string;
  fields?: FieldIssue[];
  retryAfterSeconds?: number;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: ErrorPayload };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function fail(error: ErrorPayload): Result<never> {
  return { ok: false, error };
}

export interface AppErrorOptions {
  messageKey?: string;
  fields?: FieldIssue[];
  retryAfterSeconds?: number;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly messageKey?: string;
  readonly fields?: FieldIssue[];
  readonly retryAfterSeconds?: number;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.messageKey = options.messageKey;
    this.fields = options.fields;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  toPayload(): ErrorPayload {
    const payload: ErrorPayload = { code: this.code, message: this.message };
    if (this.messageKey) payload.messageKey = this.messageKey;
    if (this.fields && this.fields.length > 0) payload.fields = this.fields;
    if (this.retryAfterSeconds !== undefined) payload.retryAfterSeconds = this.retryAfterSeconds;
    return payload;
  }
}

function fromZod(error: ZodError): AppError {
  const fields = error.issues.slice(0, 30).map((issue) => ({
    path: issue.path.join('.') || 'root',
    message: issue.message,
  }));
  return new AppError('VALIDATION_ERROR', 'One or more fields are invalid.', {
    messageKey: 'errors.validation',
    fields,
    cause: error,
  });
}

function fromSqliteConstraint(error: unknown): AppError | undefined {
  if (!(error instanceof Error)) return undefined;
  const code = (error as Error & { errcode?: number; code?: string }).code ?? '';
  const msg = error.message;
  if (!code.startsWith('ERR_SQLITE_ERROR') && !/SQLITE_CONSTRAINT|UNIQUE constraint|FOREIGN KEY constraint|CHECK constraint/i.test(msg)) {
    return undefined;
  }
  if (/UNIQUE constraint failed/i.test(msg)) {
    return new AppError('CONFLICT', 'A record with the same unique value already exists.', {
      messageKey: 'errors.uniqueConstraint',
      cause: error,
    });
  }
  if (/FOREIGN KEY constraint failed/i.test(msg)) {
    return new AppError('STATE_CONFLICT', 'The record is referenced by other records or references a missing record.', {
      messageKey: 'errors.foreignKeyConstraint',
      cause: error,
    });
  }
  if (/CHECK constraint failed/i.test(msg)) {
    return new AppError('VALIDATION_ERROR', 'A database check constraint rejected the value.', {
      messageKey: 'errors.checkConstraint',
      cause: error,
    });
  }
  if (/immutable|append-only|cannot be modified|not allowed/i.test(msg)) {
    return new AppError('STATE_CONFLICT', 'This record is protected against silent modification.', {
      messageKey: 'errors.immutableRecord',
      cause: error,
    });
  }
  return undefined;
}

/**
 * Converts unknown errors into a safe renderer-facing payload.
 * Never forwards raw SQLite messages, stack traces, tokens, or SQL text.
 */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) return fromZod(error);
  const sqlite = fromSqliteConstraint(error);
  if (sqlite) return sqlite;
  return new AppError('INTERNAL_ERROR', 'An unexpected error occurred. The incident was logged.', {
    messageKey: 'errors.internal',
    cause: error,
  });
}

export function toErrorPayload(error: unknown): ErrorPayload {
  return toAppError(error).toPayload();
}

export async function runSafely<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(toErrorPayload(error));
  }
}

export function assertCondition(condition: unknown, code: ErrorCode, message: string, messageKey?: string): asserts condition {
  if (!condition) {
    throw new AppError(code, message, messageKey ? { messageKey } : {});
  }
}
