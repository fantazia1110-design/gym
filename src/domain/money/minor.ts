import { AppError } from '../../shared/errors';
import { formatMinorDecimal, parseDecimalToMinor } from '../../shared/money/decimal';

const MAX_SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER);

export type RoundingMode = 'half_up' | 'half_even' | 'floor' | 'ceil';

export function assertMinorInt(value: number, field = 'amountMinor'): number {
  if (!Number.isSafeInteger(value)) {
    throw new AppError('VALIDATION_ERROR', `${field} must be a safe integer in minor currency units.`, {
      fields: [{ path: field, message: 'Expected safe integer minor units' }],
    });
  }
  return value;
}

export function minorUnitScale(fractionDigits: number): number {
  if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 3) {
    throw new AppError('VALIDATION_ERROR', 'Currency fraction digits must be an integer between 0 and 3.');
  }
  return 10 ** fractionDigits;
}

/**
 * Parses a human decimal amount into integer minor units without binary float drift.
 * String input is parsed digit-by-digit; number input must have at most `fractionDigits` decimals.
 */
export function parseMajorToMinor(input: string | number, fractionDigits = 2): number {
  minorUnitScale(fractionDigits);
  const parsed = parseDecimalToMinor(input, fractionDigits);
  if (!parsed.ok) {
    if (parsed.reason === 'precision') {
      throw new AppError('VALIDATION_ERROR', `Amount supports at most ${fractionDigits} decimal place(s).`, {
        fields: [{ path: 'amount', message: `Too many decimal places (max ${fractionDigits})` }],
      });
    }
    if (parsed.reason === 'range') {
      throw new AppError('VALIDATION_ERROR', 'Amount exceeds the supported safe range.');
    }
    throw new AppError('VALIDATION_ERROR', 'Enter a valid monetary amount.', {
      fields: [{ path: 'amount', message: 'Invalid decimal amount' }],
    });
  }
  return parsed.minor;
}

export function formatMinor(minor: number, fractionDigits = 2): string {
  assertMinorInt(minor);
  minorUnitScale(fractionDigits);
  const formatted = formatMinorDecimal(minor, fractionDigits);
  if (formatted === null) throw new AppError('VALIDATION_ERROR', 'Invalid minor amount or fraction digits.');
  return formatted;
}

function bigIntToSafeNumber(v: bigint, field: string): number {
  if (v > MAX_SAFE_MINOR || v < -MAX_SAFE_MINOR) {
    throw new AppError('VALIDATION_ERROR', `${field} exceeds safe integer range.`);
  }
  return Number(v);
}

export function mulBps(amountMinor: number, bps: number, mode: RoundingMode = 'half_up'): number {
  assertMinorInt(amountMinor);
  if (!Number.isInteger(bps) || bps < 0 || bps > 1_000_000) {
    throw new AppError('VALIDATION_ERROR', 'Basis points must be a non-negative integer.');
  }
  return divRound(BigInt(amountMinor) * BigInt(bps), 10_000n, mode, 'mulBps');
}

export function mulMilliToMinor(unitPriceMinor: number, quantityMilli: number, mode: RoundingMode = 'half_up'): number {
  assertMinorInt(unitPriceMinor, 'unitPriceMinor');
  if (!Number.isSafeInteger(quantityMilli)) {
    throw new AppError('VALIDATION_ERROR', 'quantityMilli must be a safe integer.');
  }
  return divRound(BigInt(unitPriceMinor) * BigInt(quantityMilli), 1000n, mode, 'lineAmount');
}

export function ratioOf(amountMinor: number, numerator: number, denominator: number, mode: RoundingMode = 'half_up'): number {
  assertMinorInt(amountMinor);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0 || numerator < 0) {
    throw new AppError('VALIDATION_ERROR', 'Invalid ratio inputs.');
  }
  return divRound(BigInt(amountMinor) * BigInt(numerator), BigInt(denominator), mode, 'ratioOf');
}

function divRound(numerator: bigint, denominator: bigint, mode: RoundingMode, field: string): number {
  const neg = numerator < 0n;
  const n = neg ? -numerator : numerator;
  let q = n / denominator;
  const r = n % denominator;
  const twice = r * 2n;
  let bump = false;
  if (r !== 0n) {
    if (mode === 'ceil') bump = true;
    else if (mode === 'half_up') bump = twice >= denominator;
    else if (mode === 'half_even') bump = twice > denominator || (twice === denominator && q % 2n === 1n);
  }
  if (bump) q += 1n;
  return bigIntToSafeNumber(neg ? -q : q, field);
}

/**
 * Largest-remainder apportionment: guarantees sum(allocations) === totalMinor exactly.
 */
export function allocateProportional(totalMinor: number, weights: readonly number[]): number[] {
  assertMinorInt(totalMinor, 'totalMinor');
  if (weights.length === 0) return [];
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new AppError('VALIDATION_ERROR', 'Weights must be non-negative safe integers.');
  }
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) {
    const out = weights.map(() => 0);
    if (totalMinor !== 0) out[weights.length - 1] = totalMinor;
    return out;
  }
  const neg = totalMinor < 0;
  const target = BigInt(Math.abs(totalMinor));
  const denom = BigInt(sum);
  const shares = weights.map((w, index) => {
    const exact = target * BigInt(w);
    const base = exact / denom;
    return { index, base: Number(base), rem: exact % denom };
  });
  let distributed = shares.reduce((acc, s) => acc + s.base, 0);
  let remaining = Number(target) - distributed;
  const order = [...shares].sort((a, b) => (a.rem === b.rem ? a.index - b.index : a.rem > b.rem ? -1 : 1));
  for (let i = 0; remaining > 0; i = (i + 1) % order.length) {
    order[i]!.base += 1;
    distributed += 1;
    remaining -= 1;
  }
  const out = new Array<number>(weights.length).fill(0);
  for (const s of shares) out[s.index] = neg ? -s.base : s.base;
  return out;
}

export interface SplitPaymentCheck {
  totalMinor: number;
  paidMinor: number;
  appliedMinor: number;
  changeMinor: number;
  dueMinor: number;
}

export function evaluateTender(totalMinor: number, tenderedMinor: number, allowOverpayment = false): SplitPaymentCheck {
  assertMinorInt(totalMinor, 'totalMinor');
  assertMinorInt(tenderedMinor, 'tenderedMinor');
  if (totalMinor < 0 || tenderedMinor < 0) throw new AppError('VALIDATION_ERROR', 'Totals and tenders cannot be negative.');
  if (tenderedMinor > totalMinor && !allowOverpayment) {
    throw new AppError('VALIDATION_ERROR', 'Tendered amount exceeds the invoice total.', { messageKey: 'errors.overpayment' });
  }
  const appliedMinor = Math.min(totalMinor, tenderedMinor);
  return {
    totalMinor,
    paidMinor: tenderedMinor,
    appliedMinor,
    changeMinor: Math.max(0, tenderedMinor - totalMinor),
    dueMinor: Math.max(0, totalMinor - appliedMinor),
  };
}
