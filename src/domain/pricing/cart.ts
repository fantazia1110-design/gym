import { AppError } from '../../shared/errors';
import { allocateProportional, assertMinorInt, mulBps, mulMilliToMinor } from '../money/minor';

export interface CartLineInput {
  productId: string;
  name: string;
  quantityMilli: number;
  unitPriceMinor: number;
  taxRateBps?: number;
  lineDiscountMinor?: number;
  unitCostMinor?: number;
}

export interface PricedCartLine extends CartLineInput {
  lineNo: number;
  grossMinor: number;
  discountMinor: number;
  netMinor: number;
  taxMinor: number;
  lineTotalMinor: number;
  unitCostMinor: number;
  lineCostMinor: number;
}

export interface CartTotals {
  lines: PricedCartLine[];
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
  costMinor: number;
  grossProfitMinor: number;
}

export function priceCart(
  items: readonly CartLineInput[],
  options: { orderDiscountMinor?: number; pricesIncludeTax?: boolean; maxDiscountBps?: number } = {},
): CartTotals {
  if (items.length === 0) throw new AppError('VALIDATION_ERROR', 'Cart must contain at least one item.');
  const includeTax = options.pricesIncludeTax ?? false;
  const baseLines = items.map((item, i) => {
    if (!Number.isSafeInteger(item.quantityMilli) || item.quantityMilli <= 0) {
      throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: quantity must be positive.`);
    }
    const unit = assertMinorInt(item.unitPriceMinor, `items.${i}.unitPriceMinor`);
    if (unit < 0) throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: unit price cannot be negative.`);
    const gross = mulMilliToMinor(unit, item.quantityMilli);
    const ld = assertMinorInt(item.lineDiscountMinor ?? 0, `items.${i}.lineDiscountMinor`);
    if (ld < 0 || ld > gross) throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: invalid line discount.`);
    const bps = item.taxRateBps ?? 0;
    if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new AppError('VALIDATION_ERROR', `Line ${i + 1}: invalid tax rate.`);
    const unitCost = assertMinorInt(item.unitCostMinor ?? 0);
    return { ...item, lineNo: i + 1, grossMinor: gross, lineDiscount: ld, afterLineDiscount: gross - ld, taxRateBps: bps, unitCost };
  });

  const subtotalMinor = baseLines.reduce((s, l) => s + l.grossMinor, 0);
  const lineDiscountSum = baseLines.reduce((s, l) => s + l.lineDiscount, 0);
  const orderDiscount = assertMinorInt(options.orderDiscountMinor ?? 0, 'orderDiscountMinor');
  if (orderDiscount < 0 || orderDiscount > subtotalMinor - lineDiscountSum) {
    throw new AppError('VALIDATION_ERROR', 'Order discount exceeds the remaining cart amount.');
  }
  const totalDiscount = lineDiscountSum + orderDiscount;
  if (options.maxDiscountBps !== undefined && mulBps(subtotalMinor, options.maxDiscountBps) < totalDiscount && totalDiscount > 0) {
    throw new AppError('BUSINESS_RULE_VIOLATION', `Discount exceeds the allowed ${(options.maxDiscountBps / 100).toFixed(0)}% POS limit.`);
  }

  const orderShares = allocateProportional(orderDiscount, baseLines.map((l) => l.afterLineDiscount));
  const prelim = baseLines.map((l, i) => {
    const discountMinor = l.lineDiscount + orderShares[i]!;
    const netMinor = l.grossMinor - discountMinor;
    const taxMinor = includeTax && l.taxRateBps > 0
      ? netMinor - Math.round((netMinor * 10_000) / (10_000 + l.taxRateBps))
      : mulBps(netMinor, l.taxRateBps);
    const lineTotalMinor = includeTax ? netMinor : netMinor + taxMinor;
    const lineCostMinor = mulMilliToMinor(l.unitCost, l.quantityMilli);
    return {
      productId: l.productId,
      name: l.name,
      quantityMilli: l.quantityMilli,
      unitPriceMinor: l.unitPriceMinor,
      taxRateBps: l.taxRateBps,
      lineNo: l.lineNo,
      grossMinor: l.grossMinor,
      discountMinor,
      netMinor,
      taxMinor,
      lineTotalMinor,
      unitCostMinor: l.unitCost,
      lineCostMinor,
    } satisfies PricedCartLine;
  });

  // Reconcile single-piaster rounding differences across mixed-rate lines onto the largest line deterministically.
  const netMinor = prelim.reduce((s, l) => s + l.netMinor, 0);
  const targetTotal = includeTax ? netMinor : prelim.reduce((s, l) => s + l.netMinor + l.taxMinor, 0);
  const actualTotal = prelim.reduce((s, l) => s + l.lineTotalMinor, 0);
  if (actualTotal !== targetTotal && prelim.length > 0) {
    const diff = targetTotal - actualTotal;
    let idx = 0;
    for (let i = 1; i < prelim.length; i += 1) if (prelim[i]!.netMinor > prelim[idx]!.netMinor) idx = i;
    prelim[idx]!.lineTotalMinor += diff;
  }

  const taxMinor = prelim.reduce((s, l) => s + l.taxMinor, 0);
  const totalMinor = prelim.reduce((s, l) => s + l.lineTotalMinor, 0);
  const costMinor = prelim.reduce((s, l) => s + l.lineCostMinor, 0);
  return {
    lines: prelim,
    subtotalMinor,
    discountMinor: totalDiscount,
    netMinor,
    taxMinor,
    totalMinor,
    costMinor,
    grossProfitMinor: totalMinor - taxMinor - costMinor,
  };
}
