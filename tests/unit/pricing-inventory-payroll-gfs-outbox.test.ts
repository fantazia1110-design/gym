import { describe, expect, it } from 'vitest';
import { priceCart } from '../../src/domain/pricing/cart';
import { issueStock, receiveStock, reconcileStocktake } from '../../src/domain/inventory/costing';
import { calculatePayslip } from '../../src/domain/hr/payroll';
import { planGfsRetention } from '../../src/domain/backup/gfs';
import {
  buildMessageDedupeKey,
  computeRetryDelaySeconds,
  isRetryableWhatsAppStatus,
  renderMessageTemplate,
  validateMessageTemplate,
} from '../../src/domain/messaging/outbox';

describe('POS cart pricing', () => {
  it('apportions order discount exactly across lines and reconciles tax/total invariants', () => {
    const cart = priceCart(
      [
        { productId: 'p1', name: 'واي بروتين', quantityMilli: 1000, unitPriceMinor: 250_000, taxRateBps: 1400, unitCostMinor: 180_000 },
        { productId: 'p2', name: 'مياه', quantityMilli: 3000, unitPriceMinor: 1001, taxRateBps: 0, unitCostMinor: 600 },
      ],
      { orderDiscountMinor: 10_000, maxDiscountBps: 2000 },
    );
    expect(cart.subtotalMinor).toBe(253_003);
    expect(cart.discountMinor).toBe(10_000);
    expect(cart.lines.reduce((s, l) => s + l.discountMinor, 0)).toBe(cart.discountMinor);
    expect(cart.lines.reduce((s, l) => s + l.lineTotalMinor, 0)).toBe(cart.totalMinor);
    expect(cart.totalMinor).toBe(cart.netMinor + cart.taxMinor);
    expect(cart.costMinor).toBe(181_800);
    expect(cart.grossProfitMinor).toBe(cart.totalMinor - cart.taxMinor - cart.costMinor);
    expect(() =>
      priceCart([{ productId: 'p1', name: 'x', quantityMilli: 1000, unitPriceMinor: 100_000 }], { orderDiscountMinor: 30_000, maxDiscountBps: 2000 }),
    ).toThrow(/POS limit/);
    expect(() => priceCart([])).toThrow(/at least one/);
  });

  it('supports tax-inclusive prices', () => {
    const cart = priceCart(
      [{ productId: 'p1', name: 'حزام', quantityMilli: 1000, unitPriceMinor: 11_400, taxRateBps: 1400, unitCostMinor: 5_000 }],
      { pricesIncludeTax: true },
    );
    expect(cart.totalMinor).toBe(11_400);
    expect(cart.taxMinor).toBe(1_400);
    expect(cart.grossProfitMinor).toBe(5_000);
  });
});

describe('Weighted-average inventory costing', () => {
  it('updates weighted average on receipt, clears residual value on full issue, and blocks negative stock', () => {
    let s = { onHandMilli: 0, avgCostMinor: 0, totalValueMinor: 0 };
    const r1 = receiveStock(s, 10_000, 1000); // 10 @ 10.00
    expect(r1).toMatchObject({ onHandMilli: 10_000, avgCostMinor: 1000, totalValueMinor: 10_000 });
    const r2 = receiveStock(r1, 10_000, 1600); // 10 @ 16.00 -> avg 13.00
    expect(r2).toMatchObject({ onHandMilli: 20_000, avgCostMinor: 1300, totalValueMinor: 26_000 });
    const out = issueStock(r2, 5_000);
    expect(out).toMatchObject({ onHandMilli: 15_000, avgCostMinor: 1300, totalCostDeltaMinor: -6_500 });
    expect(() => issueStock(out, 16_000)).toThrowError(/Insufficient stock/);
    const rest = issueStock(out, 15_000);
    expect(rest).toMatchObject({ onHandMilli: 0, avgCostMinor: 0, totalValueMinor: 0 });
    s = rest;
    // Fractional rounding dust never survives zero stock.
    const odd = receiveStock(s, 3_000, 333); // value 999
    const one = issueStock(odd, 1_000); // 333
    expect(issueStock(one, 2_000)).toMatchObject({ onHandMilli: 0, totalValueMinor: 0, totalCostDeltaMinor: -666 });
  });

  it('computes stocktake gain/loss movements', () => {
    const state = { onHandMilli: 10_000, avgCostMinor: 1200, totalValueMinor: 12_000 };
    expect(reconcileStocktake(state, 10_000).result).toBeNull();
    expect(reconcileStocktake(state, 12_000)).toMatchObject({ varianceMilli: 2_000, varianceValueMinor: 2_400 });
    expect(reconcileStocktake(state, 8_000)).toMatchObject({ varianceMilli: -2_000, varianceValueMinor: -2_400 });
  });
});

describe('Payroll calculation', () => {
  it('combines earnings, unpaid leave, penalties and caps advance deduction without negative net', () => {
    const slip = calculatePayslip({
      baseMinor: 300_000, fixedAllowancesMinor: 30_000, bonusesMinor: 20_000, commissionsMinor: 15_000,
      unpaidLeaveDaysTenths: 30, workingDaysInMonth: 30, penaltiesMinor: 5_000,
      advanceScheduledMinor: 50_000, advanceRemainingMinor: 40_000,
    });
    expect(slip.grossMinor).toBe(365_000);
    expect(slip.unpaidLeaveMinor).toBe(30_000);
    expect(slip.advancesMinor).toBe(40_000);
    expect(slip.netMinor).toBe(290_000);
    const capped = calculatePayslip({
      baseMinor: 100_000, penaltiesMinor: 80_000, advanceScheduledMinor: 50_000, advanceRemainingMinor: 50_000,
    });
    expect(capped.advancesMinor).toBe(20_000);
    expect(capped.netMinor).toBe(0);
    expect(capped.advanceCarryForwardMinor).toBe(30_000);
    expect(() => calculatePayslip({ baseMinor: 100_000, penaltiesMinor: 100_001 })).toThrow(/exceed gross pay/);
  });
});

describe('GFS backup retention (7 daily / 4 weekly / 12 monthly)', () => {
  it('keeps newest verified, pinned, pre-restore and unverified backups and prunes old redundant dailies', () => {
    const candidates = [
      { id: 'new', createdAt: '2026-12-09T23:30:00Z', verified: true },
      { id: 'd8', createdAt: '2026-12-09T10:00:00Z', verified: true },
      { id: 'd7', createdAt: '2026-12-02T23:30:00Z', verified: true },
      { id: 'w-old', createdAt: '2026-10-15T23:30:00Z', verified: true },
      { id: 'oct-old', createdAt: '2026-10-01T23:30:00Z', verified: true },
      { id: 'oct-same-week', createdAt: '2026-10-01T08:00:00Z', verified: true },
      ...['2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12', '2025-11'].map(
        (ym) => ({ id: `m-${ym}`, createdAt: `${ym}-20T23:30:00Z`, verified: true }),
      ),
      { id: 'pre', createdAt: '2025-01-01T00:00:00Z', verified: true, triggerType: 'pre_restore' },
      { id: 'pin', createdAt: '2024-01-01T00:00:00Z', verified: true, pinned: true },
      { id: 'unver', createdAt: '2026-12-08T00:00:00Z', verified: false },
    ];
    const plan = planGfsRetention(candidates, { daily: 7, weekly: 4, monthly: 12 }, 'new');
    expect(plan.keepIds.has('new')).toBe(true);
    expect(plan.keepIds.has('pre')).toBe(true);
    expect(plan.keepIds.has('pin')).toBe(true);
    expect(plan.keepIds.has('unver')).toBe(true);
    expect(plan.deleteIds).toContain('d8'); // same-day duplicate beyond newest of day
    // Distinct monthly buckets: 2026-12 (new), 10 (w-old), 09..02, 01 (2026-01-20), 2025-12 => 12 kept;
    // 2025-11 is the 13th distinct month and is pruned.
    expect(plan.deleteIds).toContain('m-2025-11');
    expect(plan.keepIds.has('m-2025-12')).toBe(true);
    expect(plan.keepIds.has('m-2026-01')).toBe(true);
    expect(plan.keepIds.has('w-old')).toBe(true); // newest backup in October -> monthly representative
    expect(plan.keepIds.has('oct-old')).toBe(true); // newest in ISO week 2026-09-28 (sparse weeks present)
    expect(plan.deleteIds).toContain('oct-same-week'); // older backup in the same ISO week, same month

    // Dense 10-week run inside one monthly window: only 4 weekly representatives (+7 daily) survive.
    const dense = Array.from({ length: 70 }, (_, i) => {
      const day = new Date(Date.UTC(2026, 9, 1 + i));
      return { id: `d-${i}`, createdAt: `${day.toISOString().slice(0, 10)}T22:00:00Z`, verified: true };
    });
    const densePlan = planGfsRetention(dense, { daily: 7, weekly: 4, monthly: 3 }, 'd-69');
    // Last 7 days (d-63..d-69) all kept; weekly picks may overlap those days rather than double-count.
    for (let i = 63; i < 70; i += 1) expect(densePlan.keepIds.has(`d-${i}`)).toBe(true);
    const weekOf = (i: number) => {
      const d = new Date(Date.UTC(2026, 9, 1 + i));
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    };
    const newestFourWeeks = [...new Set(dense.map((_, i) => weekOf(69 - i)))].slice(0, 4);
    for (const wk of newestFourWeeks) {
      const keptInWeek = dense.filter((c, i) => weekOf(i) === wk && densePlan.keepIds.has(c.id));
      expect(keptInWeek.length, `week ${wk}`).toBeGreaterThanOrEqual(1);
    }
    expect(densePlan.keepIds.size).toBeLessThanOrEqual(7 + 4);
    expect(densePlan.keepIds.size + densePlan.deleteIds.length).toBe(70);
    for (const id of densePlan.deleteIds) {
      expect(densePlan.keepIds.has(id)).toBe(false);
      expect(Number(id.slice(2))).toBeLessThan(63);
    }
  });
});

describe('Messaging outbox domain', () => {
  it('backs off exponentially with bounded deterministic jitter and classifies transient errors', () => {
    const a = computeRetryDelaySeconds({ attempt: 3, baseSeconds: 60, maxSeconds: 900, seed: 'q1' });
    const b = computeRetryDelaySeconds({ attempt: 3, baseSeconds: 60, maxSeconds: 900, seed: 'q1' });
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(190);
    expect(a).toBeLessThanOrEqual(290);
    expect(computeRetryDelaySeconds({ attempt: 9, baseSeconds: 60, maxSeconds: 900, seed: 'q1' })).toBeLessThanOrEqual(1080);
    expect(isRetryableWhatsAppStatus(429)).toBe(true);
    expect(isRetryableWhatsAppStatus(503)).toBe(true);
    expect(isRetryableWhatsAppStatus(null)).toBe(true);
    expect(isRetryableWhatsAppStatus(400, '132000')).toBe(false);
    expect(isRetryableWhatsAppStatus(401)).toBe(false);
  });

  it('renders only whitelisted placeholders, strips control chars, and deduplicates per window', () => {
    const body = renderMessageTemplate('مرحبًا {{member_name}}، ينتهي {{end_date}}', { member_name: 'أحمد\n\u0000محمد', end_date: '2026-12-31' });
    expect(body).toBe('مرحبًا أحمد محمد، ينتهي 2026-12-31');
    expect(validateMessageTemplate('{{secret_token}}')).toEqual(['secret_token']);
    expect(() => renderMessageTemplate('{{secret_token}}', { secret_token: 'x' })).toThrow(/Unknown template/);
    const k1 = buildMessageDedupeKey({ channel: 'whatsapp', recipientPhoneE164: '+201001234567', templateKey: 'membership_expiring', referenceType: 'membership', referenceId: 's1', windowKey: '2026-12-24' });
    const k2 = buildMessageDedupeKey({ channel: 'whatsapp', recipientPhoneE164: '+201001234567', templateKey: 'membership_expiring', referenceType: 'membership', referenceId: 's1', windowKey: '2026-12-24' });
    const k3 = buildMessageDedupeKey({ channel: 'whatsapp', recipientPhoneE164: '+201001234567', templateKey: 'membership_expiring', referenceType: 'membership', referenceId: 's1', windowKey: '2026-12-28' });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });
});
