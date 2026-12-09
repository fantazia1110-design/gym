const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;

function easternDigitToAscii(ch: string): string {
  const code = ch.codePointAt(0)!;
  const zero = code >= 0x06f0 ? 0x06f0 : 0x0660;
  return String(code - zero);
}

/**
 * Normalizes Arabic & Latin text for accent/diacritic-insensitive offline search.
 * Preserves semantic letters while unifying common Arabic orthographic variants.
 */
export function normalizeSearchText(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(EASTERN_DIGITS, easternDigitToAscii)
    .replace(ARABIC_DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function digitsOnly(input: string | null | undefined): string {
  if (!input) return '';
  return input.normalize('NFKC').replace(EASTERN_DIGITS, easternDigitToAscii).replace(/\D/g, '');
}

export function normalizeUsername(input: string): string {
  return input.normalize('NFKC').trim().toLowerCase();
}

export function normalizePhoneForEgypt(input: string): { e164: string; national: string } | undefined {
  let digits = digitsOnly(input);
  if (!digits) return undefined;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('20') && digits.length >= 12) {
    const national = digits.slice(2);
    return { e164: `+20${national}`, national: `0${national}` };
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return { e164: `+20${digits.slice(1)}`, national: digits };
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return { e164: `+20${digits}`, national: `0${digits}` };
  }
  if (digits.length >= 8 && digits.length <= 15) {
    return { e164: `+${digits}`, national: digits };
  }
  return undefined;
}

export function buildMemberSearchNorm(parts: Array<string | null | undefined>): string {
  const joined = parts.filter((p): p is string => Boolean(p && p.trim())).join(' ');
  const textNorm = normalizeSearchText(joined);
  const phones = parts.map((p) => digitsOnly(p)).filter((d) => d.length >= 4);
  return [...new Set([textNorm, ...phones].filter(Boolean))].join(' ').slice(0, 1000);
}

/** Escapes user input as a literal FTS5 trigram phrase (prevents MATCH syntax injection). */
export function toFtsTrigramQuery(input: string): string | undefined {
  const norm = normalizeSearchText(input).replace(/"/g, ' ');
  const tokens = norm.split(' ').filter((t) => t.length >= 3);
  if (tokens.length === 0) return undefined;
  return tokens.map((t) => `"${t}"`).join(' AND ');
}
