import type { ErrorPayload } from '@shared/errors';
import type { MessageKey } from '@shared/i18n/messages';

type Translator = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function describeError(error: ErrorPayload | null | undefined, t: Translator): string {
  if (!error) return '';
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return t('auth.err.invalid');
    case 'LOGIN_THROTTLED':
      return t('auth.err.throttled', { seconds: error.retryAfterSeconds ?? 1 });
    case 'ACCOUNT_DISABLED':
      return t('auth.err.disabled');
    case 'RECOVERY_FAILED':
      return t('auth.err.recovery');
    case 'SESSION_EXPIRED':
    case 'UNAUTHENTICATED':
      return t('auth.err.expired');
    case 'SESSION_LOCKED':
      return t('auth.err.locked');
    case 'VALIDATION_ERROR':
      return error.fields && error.fields.length > 0
        ? `${t('errors.validation')} ${error.message}`
        : error.message || t('errors.validation');
    default:
      return error.message || t('errors.generic');
  }
}

export function formatLocalDateTime(iso: string | null | undefined, locale: 'ar' | 'en', timeZone?: string): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'medium',
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
