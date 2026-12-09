import { AppError } from '../../shared/errors';

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidYmd(value: string): boolean {
  const m = YMD_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function assertYmd(value: string, field = 'date'): string {
  if (!isValidYmd(value)) {
    throw new AppError('VALIDATION_ERROR', `${field} must be a valid YYYY-MM-DD calendar date.`, {
      fields: [{ path: field, message: 'Expected valid YYYY-MM-DD' }],
    });
  }
  return value;
}

function ymdToUtcMs(ymd: string): number {
  assertYmd(ymd);
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function msToYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDaysYmd(ymd: string, days: number): string {
  if (!Number.isInteger(days)) throw new AppError('VALIDATION_ERROR', 'days must be an integer.');
  return msToYmd(ymdToUtcMs(ymd) + days * 86_400_000);
}

export function diffDaysYmd(fromYmd: string, toYmd: string): number {
  return Math.round((ymdToUtcMs(toYmd) - ymdToUtcMs(fromYmd)) / 86_400_000);
}

export function daysInUtcMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

/**
 * Calendar-month addition with end-of-month clamping: 2026-01-31 + 1 month = 2026-02-28.
 * A term starting on startDate for N months ends the day before the same clamped day in month+N.
 */
export function addMonthsClampedYmd(ymd: string, months: number): string {
  assertYmd(ymd);
  if (!Number.isInteger(months)) throw new AppError('VALIDATION_ERROR', 'months must be an integer.');
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const total = (y * 12 + (m - 1)) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const td = Math.min(d, daysInUtcMonth(ty, tm));
  return msToYmd(Date.UTC(ty, tm - 1, td));
}

export function monthTermEndYmd(startYmd: string, months: number): string {
  if (months <= 0) throw new AppError('VALIDATION_ERROR', 'months must be positive.');
  return addDaysYmd(addMonthsClampedYmd(startYmd, months), -1);
}

export function daysTermEndYmd(startYmd: string, days: number): string {
  if (days <= 0) throw new AppError('VALIDATION_ERROR', 'days must be positive.');
  return addDaysYmd(startYmd, days - 1);
}

export function compareYmd(a: string, b: string): number {
  assertYmd(a, 'a');
  assertYmd(b, 'b');
  return a < b ? -1 : a > b ? 1 : 0;
}

export function maxYmd(a: string, b: string): string {
  return compareYmd(a, b) >= 0 ? a : b;
}

export function minYmd(a: string, b: string): string {
  return compareYmd(a, b) <= 0 ? a : b;
}

export function weekdayOfYmd(ymd: string): number {
  return new Date(ymdToUtcMs(ymd)).getUTCDay(); // 0 = Sunday .. 6 = Saturday
}

export function isValidHm(value: string): boolean {
  return HM_RE.test(value);
}

export function hmToMinutes(hm: string): number {
  const m = HM_RE.exec(hm);
  if (!m) throw new AppError('VALIDATION_ERROR', `Invalid HH:mm time: ${hm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Supports same-day and overnight windows (e.g. 22:00..02:00). Equal start/end means 24 hours. */
export function isTimeInWindow(hm: string, start?: string | null, end?: string | null): boolean {
  if (!start && !end) return true;
  const t = hmToMinutes(hm);
  if (start && end) {
    const s = hmToMinutes(start);
    const e = hmToMinutes(end);
    if (s === e) return true;
    if (s < e) return t >= s && t < e;
    return t >= s || t < e;
  }
  if (start) return t >= hmToMinutes(start);
  return t < hmToMinutes(end!);
}

export interface ZonedParts {
  ymd: string;
  hm: string;
  weekday: number;
  hour: number;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

export function zonedParts(iso: string | Date, timeZone: string): ZonedParts {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) throw new AppError('VALIDATION_ERROR', 'Invalid timestamp.');
  let dtf = dtfCache.get(timeZone);
  if (!dtf) {
    try {
      dtf = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
      });
    } catch (error) {
      throw new AppError('VALIDATION_ERROR', `Unknown IANA timezone: ${timeZone}`, { cause: error });
    }
    dtfCache.set(timeZone, dtf);
  }
  const parts = dtf.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const ymd = `${get('year')}-${get('month')}-${get('day')}`;
  const hour = Number(get('hour')) % 24;
  const hm = `${String(hour).padStart(2, '0')}:${get('minute')}`;
  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { ymd, hm, weekday: wdMap[get('weekday')] ?? weekdayOfYmd(ymd), hour };
}

export function todayInTimezone(timeZone: string, now: Date | string = new Date()): string {
  return zonedParts(now, timeZone).ymd;
}

export function addMinutesIso(iso: string, minutes: number): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t) || !Number.isFinite(minutes)) throw new AppError('VALIDATION_ERROR', 'Invalid timestamp/minutes.');
  return new Date(t + Math.trunc(minutes * 60_000)).toISOString();
}

export function minutesBetweenIso(startIso: string, endIso: string): number {
  const a = new Date(startIso).getTime();
  const b = new Date(endIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) throw new AppError('VALIDATION_ERROR', 'Invalid timestamp.');
  return Math.max(0, Math.round((b - a) / 60_000));
}
