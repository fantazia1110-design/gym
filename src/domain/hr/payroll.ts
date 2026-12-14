import { AppError } from '../../shared/errors';
import { assertMinorInt, ratioOf } from '../money/minor';

export interface PayslipInput {
  baseMinor: number;
  fixedAllowancesMinor?: number;
  extraAllowancesMinor?: number;
  bonusesMinor?: number;
  commissionsMinor?: number;
  overtimeMinor?: number;
  deductionsMinor?: number;
  penaltiesMinor?: number;
  unpaidLeaveDaysTenths?: number;
  workingDaysInMonth?: number;
  advanceScheduledMinor?: number;
  advanceRemainingMinor?: number;
}

export interface PayslipResult {
  baseMinor: number;
  allowancesMinor: number;
  bonusesMinor: number;
  commissionsMinor: number;
  overtimeMinor: number;
  grossMinor: number;
  unpaidLeaveMinor: number;
  deductionsBeforeAdvanceMinor: number;
  maxAdvanceDeductibleMinor: number;
  advancesMinor: number;
  totalDeductionsMinor: number;
  netMinor: number;
  advanceCarryForwardMinor: number;
}

export function calculatePayslip(input: PayslipInput): PayslipResult {
  const nonNeg = (v: number | undefined, name: string) => {
    const n = assertMinorInt(v ?? 0, name);
    if (n < 0) throw new AppError('VALIDATION_ERROR', `${name} cannot be negative.`);
    return n;
  };
  const base = nonNeg(input.baseMinor, 'baseMinor');
  const allowances = nonNeg(input.fixedAllowancesMinor, 'fixedAllowancesMinor') + nonNeg(input.extraAllowancesMinor, 'extraAllowancesMinor');
  const bonuses = nonNeg(input.bonusesMinor, 'bonusesMinor');
  const commissions = nonNeg(input.commissionsMinor, 'commissionsMinor');
  const overtime = nonNeg(input.overtimeMinor, 'overtimeMinor');
  const gross = base + allowances + bonuses + commissions + overtime;

  const workDaysTenths = Math.max(10, Math.trunc((input.workingDaysInMonth ?? 30) * 10));
  const unpaidTenths = Math.max(0, Math.min(workDaysTenths, Math.trunc(input.unpaidLeaveDaysTenths ?? 0)));
  const unpaidLeaveMinor = ratioOf(base, unpaidTenths, workDaysTenths);
  const deductionsBeforeAdvance =
    nonNeg(input.deductionsMinor, 'deductionsMinor') + nonNeg(input.penaltiesMinor, 'penaltiesMinor') + unpaidLeaveMinor;
  const afterDeductions = gross - deductionsBeforeAdvance;
  if (afterDeductions < 0) {
    throw new AppError('BUSINESS_RULE_VIOLATION', 'Deductions and penalties exceed gross pay; adjust or defer items explicitly.');
  }
  const scheduled = nonNeg(input.advanceScheduledMinor, 'advanceScheduledMinor');
  const remaining = nonNeg(input.advanceRemainingMinor, 'advanceRemainingMinor');
  const advance = Math.min(scheduled, remaining, afterDeductions);
  const net = afterDeductions - advance;
  const carry = Math.max(0, Math.min(scheduled, remaining) - advance);
  return {
    baseMinor: base,
    allowancesMinor: allowances,
    bonusesMinor: bonuses,
    commissionsMinor: commissions,
    overtimeMinor: overtime,
    grossMinor: gross,
    unpaidLeaveMinor,
    deductionsBeforeAdvanceMinor: deductionsBeforeAdvance,
    maxAdvanceDeductibleMinor: afterDeductions,
    advancesMinor: advance,
    totalDeductionsMinor: deductionsBeforeAdvance + advance,
    netMinor: net,
    advanceCarryForwardMinor: carry,
  };
}
