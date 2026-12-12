import { describe, expect, it } from 'vitest';
import {
  allocateProportional,
  evaluateTender,
  formatMinor,
  mulBps,
  mulMilliToMinor,
  parseMajorToMinor,
  ratioOf,
} from '../../src/domain/money/minor';
import {
  addDaysYmd,
  addMonthsClampedYmd,
  daysTermEndYmd,
  diffDaysYmd,
  isTimeInWindow,
  minutesBetweenIso,
  monthTermEndYmd,
  todayInTimezone,
  weekdayOfYmd,
  zonedParts,
} from '../../src/domain/dates/gym-date';
import { formatDigits, formatLocalDateTime } from '../../src/renderer/src/lib/error-text';

describe('Domain money — integer minor units, no floating point drift', () => {
  it('parses and formats EGP (2 digits), KWD (3 digits), and 0-digit currencies exactly', () => {
    expect(parseMajorToMinor('1,250.75', 2)).toBe(125075);
    expect(parseMajorToMinor('0.10', 2) + parseMajorToMinor('0.20', 2)).toBe(30);
    expect(parseMajorToMinor('12.345', 3)).toBe(12345);
    expect(parseMajorToMinor('12.3400', 2)).toBe(1234);
    expect(parseMajorToMinor(99.95, 2)).toBe(9995);
    expect(parseMajorToMinor(1e-7, 2)).toBe(0);
    expect(parseMajorToMinor('-50.00', 2)).toBe(-5000);
    expect(formatMinor(125075, 2)).toBe('1250.75');
    expect(formatMinor(-5, 2)).toBe('-0.05');
    expect(formatMinor(12345, 3)).toBe('12.345');
    expect(formatMinor(500, 0)).toBe('500');
    expect(() => parseMajorToMinor('10.001', 2)).toThrow(/at most 2 decimal/);
    expect(() => parseMajorToMinor('abc', 2)).toThrow();
    expect(() => formatMinor(1.5, 2)).toThrow(/safe integer/);
  });

  it('applies basis points, milli-quantities and ratios deterministically', () => {
    expect(mulBps(10001, 1400)).toBe(1400); // 1400.14 -> 1400
    expect(mulBps(10005, 1500)).toBe(1501); // 1500.75 -> 1501
    expect(mulBps(-10001, 1400)).toBe(-1400);
    expect(mulBps(1000, 500, 'half_even')).toBe(50);
    expect(mulMilliToMinor(333, 3000)).toBe(999);
    expect(mulMilliToMinor(100, 1500)).toBe(150);
    expect(ratioOf(10000, 10, 30)).toBe(3333);
  });

  it('allocates proportional amounts by largest remainder with exact sum invariants', () => {
    for (const [total, weights] of [
      [100, [1, 1, 1]],
      [1000, [3333, 3333, 3334]],
      [9999, [0, 5000, 5000]],
      [-101, [1, 2, 3]],
      [5000, [0, 0, 0]],
    ] as const) {
      const parts = allocateProportional(total, weights);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      expect(parts).toHaveLength(weights.length);
    }
    expect(allocateProportional(100, [1, 1, 1])).toEqual([34, 33, 33]);
  });

  it('computes tender, due and change without overpayment unless explicitly allowed', () => {
    expect(evaluateTender(5000, 3000)).toMatchObject({ appliedMinor: 3000, dueMinor: 2000, changeMinor: 0 });
    expect(evaluateTender(5000, 6000, true)).toMatchObject({ appliedMinor: 5000, dueMinor: 0, changeMinor: 1000 });
    expect(() => evaluateTender(5000, 6000, false)).toThrow(/exceeds/);
  });
});

describe('Domain gym calendar & timezone', () => {
  it('handles leap years, month-end clamping and inclusive term ends', () => {
    expect(addDaysYmd('2024-02-28', 1)).toBe('2024-02-29');
    expect(diffDaysYmd('2024-02-28', '2024-03-01')).toBe(2);
    expect(addMonthsClampedYmd('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClampedYmd('2024-01-31', 1)).toBe('2024-02-29');
    expect(monthTermEndYmd('2026-01-15', 1)).toBe('2026-02-14');
    expect(monthTermEndYmd('2026-01-31', 1)).toBe('2026-02-27');
    expect(monthTermEndYmd('2026-01-01', 12)).toBe('2026-12-31');
    expect(daysTermEndYmd('2026-12-10', 1)).toBe('2026-12-10');
    expect(daysTermEndYmd('2026-12-10', 7)).toBe('2026-12-16');
    expect(() => addDaysYmd('2026-02-30', 1)).toThrow(/valid YYYY-MM-DD/);
  });

  it('evaluates normal and overnight access windows', () => {
    expect(isTimeInWindow('10:00', '08:00', '22:00')).toBe(true);
    expect(isTimeInWindow('22:00', '08:00', '22:00')).toBe(false);
    expect(isTimeInWindow('23:30', '22:00', '02:00')).toBe(true);
    expect(isTimeInWindow('01:59', '22:00', '02:00')).toBe(true);
    expect(isTimeInWindow('12:00', '22:00', '02:00')).toBe(false);
    expect(isTimeInWindow('04:00', '00:00', '00:00')).toBe(true);
  });

  it('derives gym-local date, weekday and time in Africa/Cairo independent of UTC day boundary', () => {
    const iso = '2026-12-09T22:30:00.000Z'; // 00:30 on Dec 10 in Cairo (UTC+2)
    const parts = zonedParts(iso, 'Africa/Cairo');
    expect(parts.ymd).toBe('2026-12-10');
    expect(parts.hm).toBe('00:30');
    expect(parts.weekday).toBe(weekdayOfYmd('2026-12-10'));
    expect(todayInTimezone('Africa/Cairo', iso)).toBe('2026-12-10');
    expect(todayInTimezone('UTC', iso)).toBe('2026-12-09');
    expect(minutesBetweenIso('2026-12-09T10:00:00Z', '2026-12-09T11:15:00Z')).toBe(75);
    expect(() => zonedParts(iso, 'Not/AZone')).toThrow(/timezone/);
  });
});

describe('Renderer technical timestamp formatting', () => {
  it('applies the chosen digit style to date strings without changing their format', () => {
    expect(formatDigits('2026-12-10', 'arabic')).toBe('٢٠٢٦-١٢-١٠');
    expect(formatDigits('٢٠٢٦-١٢-١٠', 'english')).toBe('2026-12-10');
    expect(formatDigits('2026-12-10')).toBe('2026-12-10');
  });

  it('supports selecting Arabic-Indic digits while retaining the selected locale format', () => {
    const value = formatLocalDateTime('2026-12-09T20:30:05.000Z', 'ar', 'Africa/Cairo', 'arabic');
    expect(value).toMatch(/[\u0660-\u0669]/);
    expect(value).not.toContain('2026');
  });

  it('uses Latin digits and 24-hour time without hidden bidi controls in Arabic and English', () => {
    const iso = '2026-12-09T20:30:05.000Z';
    const ar = formatLocalDateTime(iso, 'ar', 'Africa/Cairo');
    const en = formatLocalDateTime(iso, 'en', 'Africa/Cairo');
    expect(ar).toContain('2026');
    expect(ar).toContain('22:30:05');
    expect(en).toContain('2026');
    expect(en).toContain('22:30:05');
    for (const s of [ar, en]) {
      expect(s).not.toMatch(/[\u0660-\u0669]/);
      expect(s).not.toMatch(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/);
    }
    expect(formatLocalDateTime(null, 'ar', 'Africa/Cairo')).toBe('—');
    expect(formatLocalDateTime('not-a-date', 'ar', 'Africa/Cairo')).toBe('not-a-date');
  });
});
