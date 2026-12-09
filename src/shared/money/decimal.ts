export type DecimalParseResult = { ok: true; minor: number } | { ok: false; reason: 'invalid' | 'precision' | 'range' };

const MAX_SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER);

export function scaleForFractionDigits(fractionDigits: number): number | null {
  // Currency minor units use 0..3 (enforced by Domain minorUnitScale); FX micros use up to 6.
  if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) return null;
  return 10 ** fractionDigits;
}

/**
 * Pure digit-by-digit decimal parser shared by Domain money math and renderer input conversion.
 * Performs no business rule decisions and never uses floating-point multiplication.
 */
export function parseDecimalToMinor(input: string | number, fractionDigits = 2): DecimalParseResult {
  const scale = scaleForFractionDigits(fractionDigits);
  if (!scale) return { ok: false, reason: 'invalid' };
  const raw = typeof input === 'number'
    ? String(input)
    : input
        .trim()
        .replace(/[,_\s\u066C]/g, '')
        .replace(/\u066B/g, '.')
        .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || Math.abs(input) > 1e12) return { ok: false, reason: 'range' };
    if (/e/i.test(raw)) return parseDecimalToMinor(input.toFixed(fractionDigits + 2), fractionDigits);
  }
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!m) return { ok: false, reason: 'invalid' };
  const fracRaw = m[3] ?? '';
  if (fracRaw.length > fractionDigits && /[1-9]/.test(fracRaw.slice(fractionDigits))) {
    return { ok: false, reason: 'precision' };
  }
  const sign = m[1] === '-' ? -1n : 1n;
  const whole = BigInt(m[2]!);
  const fracPadded = (fracRaw.slice(0, fractionDigits) + '0'.repeat(fractionDigits)).slice(0, fractionDigits);
  const frac = fracPadded ? BigInt(fracPadded) : 0n;
  const minor = sign * (whole * BigInt(scale) + frac);
  if (minor > MAX_SAFE_MINOR || minor < -MAX_SAFE_MINOR) return { ok: false, reason: 'range' };
  return { ok: true, minor: Number(minor) };
}

export function formatMinorDecimal(minor: number, fractionDigits = 2): string | null {
  if (!Number.isSafeInteger(minor)) return null;
  const scale = scaleForFractionDigits(fractionDigits);
  if (!scale) return null;
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / scale);
  const frac = abs % scale;
  const body = fractionDigits === 0 ? String(whole) : `${whole}.${String(frac).padStart(fractionDigits, '0')}`;
  return neg ? `-${body}` : body;
}
