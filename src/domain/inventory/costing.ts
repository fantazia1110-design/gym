import { AppError } from '../../shared/errors';
import { assertMinorInt, mulMilliToMinor } from '../money/minor';

export interface StockState {
  onHandMilli: number;
  avgCostMinor: number;
  totalValueMinor: number;
}

export interface StockMutationResult extends StockState {
  quantityDeltaMilli: number;
  balanceAfterMilli: number;
  unitCostMinor: number;
  totalCostDeltaMinor: number;
  avgCostAfterMinor: number;
}

function assertStock(s: StockState): void {
  if (!Number.isSafeInteger(s.onHandMilli) || s.onHandMilli < 0) throw new AppError('STATE_CONFLICT', 'Invalid stock quantity state.');
  assertMinorInt(s.avgCostMinor);
  assertMinorInt(s.totalValueMinor);
}

/** Weighted-average receipt with exact value carry so no rounding dust remains at zero stock. */
export function receiveStock(
  state: StockState,
  quantityInMilli: number,
  unitCostMinor: number,
  allowNegative = false,
): StockMutationResult {
  assertStock(state);
  if (!Number.isSafeInteger(quantityInMilli) || quantityInMilli <= 0) throw new AppError('VALIDATION_ERROR', 'Receipt quantity must be positive.');
  assertMinorInt(unitCostMinor, 'unitCostMinor');
  if (unitCostMinor < 0) throw new AppError('VALIDATION_ERROR', 'Unit cost cannot be negative.');
  const balanceAfter = state.onHandMilli + quantityInMilli;
  if (balanceAfter < 0 && !allowNegative) throw new AppError('INSUFFICIENT_STOCK', 'Resulting stock would be negative.');
  const incomingValue = mulMilliToMinor(unitCostMinor, quantityInMilli);
  const newValue = state.totalValueMinor + incomingValue;
  const newAvg = balanceAfter > 0 ? Math.round((newValue * 1000) / balanceAfter) : 0;
  return {
    onHandMilli: balanceAfter,
    avgCostMinor: newAvg,
    totalValueMinor: newValue,
    quantityDeltaMilli: quantityInMilli,
    balanceAfterMilli: balanceAfter,
    unitCostMinor,
    totalCostDeltaMinor: incomingValue,
    avgCostAfterMinor: newAvg,
  };
}

/** Issues stock at current weighted-average cost; last unit clears residual value exactly. */
export function issueStock(
  state: StockState,
  quantityOutMilli: number,
  allowNegative = false,
): StockMutationResult {
  assertStock(state);
  if (!Number.isSafeInteger(quantityOutMilli) || quantityOutMilli <= 0) throw new AppError('VALIDATION_ERROR', 'Issue quantity must be positive.');
  const balanceAfter = state.onHandMilli - quantityOutMilli;
  if (balanceAfter < 0 && !allowNegative) {
    throw new AppError('INSUFFICIENT_STOCK', `Insufficient stock: available ${(state.onHandMilli / 1000).toFixed(3)}, requested ${(quantityOutMilli / 1000).toFixed(3)}.`);
  }
  const qty = balanceAfter < 0 ? state.onHandMilli : quantityOutMilli;
  const costOut = balanceAfter <= 0 ? state.totalValueMinor : mulMilliToMinor(state.avgCostMinor, qty);
  const newValue = Math.max(0, state.totalValueMinor - costOut);
  return {
    onHandMilli: balanceAfter,
    avgCostMinor: balanceAfter > 0 ? state.avgCostMinor : 0,
    totalValueMinor: balanceAfter > 0 ? newValue : 0,
    quantityDeltaMilli: -quantityOutMilli,
    balanceAfterMilli: balanceAfter,
    unitCostMinor: state.avgCostMinor,
    totalCostDeltaMinor: -costOut,
    avgCostAfterMinor: balanceAfter > 0 ? state.avgCostMinor : 0,
  };
}

export function reconcileStocktake(
  system: StockState,
  countedMilli: number,
): { varianceMilli: number; varianceValueMinor: number; result: StockMutationResult | null } {
  assertStock(system);
  if (!Number.isSafeInteger(countedMilli) || countedMilli < 0) throw new AppError('VALIDATION_ERROR', 'Counted quantity must be non-negative.');
  const variance = countedMilli - system.onHandMilli;
  if (variance === 0) return { varianceMilli: 0, varianceValueMinor: 0, result: null };
  const result = variance > 0
    ? receiveStock(system, variance, system.avgCostMinor)
    : issueStock(system, -variance);
  return { varianceMilli: variance, varianceValueMinor: result.totalCostDeltaMinor, result };
}
