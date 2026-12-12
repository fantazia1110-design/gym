import type { ErrorPayload } from '@shared/errors';
import type { MessageKey } from '@shared/i18n/messages';

type Translator = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function describeError(error: ErrorPayload | null | undefined, t: Translator): string {
  if (!error) return '';
  if (error.messageKey === 'members.deleteBlocked') return t('members.deleteBlocked');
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

const BIDI_CONTROLS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Rewrites digit glyphs in a display string without changing its punctuation or date format. */
export function formatDigits(value: string | number, digitStyle: 'arabic' | 'english' = 'english'): string {
  return String(value).replace(/[0-9\u0660-\u0669\u06F0-\u06F9]/g, (character) => {
    const digit = /[0-9]/.test(character)
      ? Number(character)
      : character.charCodeAt(0) - (character >= '\u06F0' ? 0x06f0 : 0x0660);
    return digitStyle === 'arabic' ? ARABIC_INDIC_DIGITS[digit]! : String(digit);
  });
}

/**
 * Formats a technical timestamp with selectable Latin or Arabic-Indic digits, 24-hour time, and no
 * embedded bidi control marks so callers can safely wrap the result in <bdi dir="auto">.
 */
export function formatLocalDateTime(iso: string | null | undefined, locale: 'ar' | 'en', timeZone?: string, digitStyle: 'arabic' | 'english' = 'english', timeFormat: '12h' | '24h' = '24h'): string {
  if (!iso) return '—';
  try {
    const numberingSystem = digitStyle === 'arabic' ? 'arab' : 'latn';
    return new Intl.DateTimeFormat(locale === 'ar' ? `ar-EG-u-nu-${numberingSystem}` : `en-GB-u-nu-${numberingSystem}`, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: timeFormat === '12h' ? 'h12' : 'h23',
      ...(timeZone ? { timeZone } : {}),
    })
      .format(new Date(iso))
      .replace(BIDI_CONTROLS, '');
  } catch {
    return iso;
  }
}
