import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission } from '../../security/rbac';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';
import {
  cashboxes, cashTransactions, cashboxClosures, expenseCategories, expenses,
  incomeCategories, invoices, paymentMethods, payments, paymentAllocations, memberships, ptPackages,
} from '../../db/schema';
import type { FinanceOverviewDto, FinanceTransactionDto } from '../../shared/ipc/contracts';

function validDate(value: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)); }
function normalizeDescription(value: string): string { return value.trim().replace(/\s+/g, ' '); }

export class FinanceService {
  constructor(private readonly runtime: ServiceRuntime) {}

  overview(actor: Actor, range: { fromDate: string; toDate: string }): FinanceOverviewDto {
    requirePermission(actor, 'finance:view'); this.runtime.assertModuleEnabled('finance');
    if (!validDate(range.fromDate) || !validDate(range.toDate) || range.fromDate > range.toDate) throw new AppError('VALIDATION_ERROR', 'Invalid financial date range.');
    const db = this.runtime.db.orm;
    const boxes = db.select().from(cashboxes).where(and(eq(cashboxes.isActive, true), sql`${cashboxes.archivedAt} is null`)).orderBy(asc(cashboxes.name)).all();
    const categoriesIn = db.select().from(incomeCategories).where(eq(incomeCategories.isActive, true)).orderBy(asc(incomeCategories.sortOrder)).all();
    const categoriesOut = db.select().from(expenseCategories).where(eq(expenseCategories.isActive, true)).orderBy(asc(expenseCategories.sortOrder)).all();
    const methods = db.select().from(paymentMethods).where(eq(paymentMethods.isActive, true)).orderBy(asc(paymentMethods.sortOrder)).all();
    const rows = db.select({ row: cashTransactions, cashboxName: cashboxes.name })
      .from(cashTransactions).innerJoin(cashboxes, eq(cashTransactions.cashboxId, cashboxes.id))
      .where(and(gte(cashTransactions.businessDate, range.fromDate), lte(cashTransactions.businessDate, range.toDate), eq(cashTransactions.status, 'posted')))
      .orderBy(desc(cashTransactions.occurredAt)).limit(250).all();
    const totals = db.select({
      count: sql<number>`count(*)`,
      cashInMinor: sql<number>`coalesce(sum(case when ${cashTransactions.direction} = 'in' then ${cashTransactions.amountMinor} else 0 end), 0)`,
      cashOutMinor: sql<number>`coalesce(sum(case when ${cashTransactions.direction} = 'out' then ${cashTransactions.amountMinor} else 0 end), 0)`,
    }).from(cashTransactions).where(and(gte(cashTransactions.businessDate, range.fromDate), lte(cashTransactions.businessDate, range.toDate), eq(cashTransactions.status, 'posted'))).get();
    const walkInTotals = db.select({ currencyCode: cashTransactions.currencyCode, amountMinor: sql<number>`coalesce(sum(${cashTransactions.amountMinor}), 0)` })
      .from(cashTransactions).where(and(gte(cashTransactions.businessDate, range.fromDate), lte(cashTransactions.businessDate, range.toDate),
        eq(cashTransactions.status, 'posted'), eq(cashTransactions.direction, 'in'), eq(cashTransactions.sourceType, 'class')))
      .groupBy(cashTransactions.currencyCode).all();
    return {
      range,
      summary: { cashInMinor: totals?.cashInMinor ?? 0, cashOutMinor: totals?.cashOutMinor ?? 0, netCashMovementMinor: (totals?.cashInMinor ?? 0) - (totals?.cashOutMinor ?? 0), transactionCount: totals?.count ?? 0, walkInIncomeByCurrency: walkInTotals.map((row) => ({ currencyCode: row.currencyCode, amountMinor: row.amountMinor })) },
      cashboxes: boxes.map((box) => ({ id: box.id, code: box.code, name: box.name, nameEn: box.nameEn, currencyCode: box.currencyCode, balanceMinor: box.currentBalanceMinor, isDefault: box.isDefault, allowNegative: box.allowNegative })),
      incomeCategories: categoriesIn.map((c) => ({ id: c.id, code: c.code, name: c.name, nameEn: c.nameEn, sourceType: c.sourceType })),
      expenseCategories: categoriesOut.map((c) => ({ id: c.id, code: c.code, name: c.name, nameEn: c.nameEn, kind: c.kind })),
      paymentMethods: methods.map((m) => ({ id: m.id, code: m.code, name: m.name, nameEn: m.nameEn, requiresReference: m.requiresReference })),
      transactions: rows.map(({ row, cashboxName }) => this.transactionDto(row, cashboxName)),
    };
  }

  record(actor: Actor, input: { direction: 'in' | 'out'; cashboxId: string; categoryId: string; paymentMethodId: string; amountMinor: number; description: string; businessDate: string; reference?: string | null; reason?: string | null; sourceType?: 'manual' | 'class' }): FinanceTransactionDto {
    requirePermission(actor, 'finance:create'); this.runtime.assertModuleEnabled('finance');
    const description = normalizeDescription(input.description);
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1 || input.amountMinor > 100_000_000_000 || description.length < 3 || description.length > 240 || !validDate(input.businessDate)) throw new AppError('VALIDATION_ERROR', 'Financial entry is invalid.');
    return this.runtime.db.tx((tx) => {
      const box = tx.select().from(cashboxes).where(and(eq(cashboxes.id, input.cashboxId), eq(cashboxes.isActive, true), sql`${cashboxes.archivedAt} is null`)).get();
      const method = tx.select().from(paymentMethods).where(and(eq(paymentMethods.id, input.paymentMethodId), eq(paymentMethods.isActive, true))).get();
      if (!box || !method) throw new AppError('NOT_FOUND', 'Active cashbox and payment method are required.');
      if (method.requiresReference && !input.reference?.trim()) throw new AppError('VALIDATION_ERROR', 'This payment method requires a transaction reference.');
      const category = input.direction === 'in'
        ? tx.select().from(incomeCategories).where(and(eq(incomeCategories.id, input.categoryId), eq(incomeCategories.isActive, true))).get()
        : tx.select().from(expenseCategories).where(and(eq(expenseCategories.id, input.categoryId), eq(expenseCategories.isActive, true))).get();
      if (!category) throw new AppError('NOT_FOUND', 'Active category was not found.');
      if (input.sourceType === 'class' && (input.direction !== 'in' || !('sourceType' in category) || category.sourceType !== 'class')) {
        throw new AppError('VALIDATION_ERROR', 'Walk-in income must use an active class income category.');
      }
      const signed = input.direction === 'in' ? input.amountMinor : -input.amountMinor;
      const balance = box.currentBalanceMinor + signed;
      if (balance < 0 && !box.allowNegative) throw new AppError('STATE_CONFLICT', 'Cashbox does not allow a negative balance.');
      const now = this.runtime.nowIso(); const id = newId(); const entryNo = this.runtime.nextNumber(tx, 'cash_entry_no');
      let expenseId: string | null = null;
      if (input.direction === 'out') expenseId = newId();
      tx.insert(cashTransactions).values({ id, entryNo, cashboxId: box.id, paymentMethodId: method.id, direction: input.direction,
        entryKind: input.direction === 'in' ? 'receipt' : 'expense', amountMinor: input.amountMinor, signedAmountMinor: signed,
        balanceAfterMinor: balance, currencyCode: box.currencyCode, incomeCategoryId: input.direction === 'in' ? input.categoryId : null,
        expenseCategoryId: input.direction === 'out' ? input.categoryId : null, isOperational: true, sourceType: input.direction === 'in' ? (input.sourceType ?? 'manual') : 'expense',
        sourceId: expenseId ?? id, occurredAt: now, businessDate: input.businessDate, status: 'posted', reason: input.reason?.trim() || null,
        description, createdBy: actor.userId, createdAt: now }).run();
      if (input.direction === 'out') {
        const expenseNo = this.runtime.nextNumber(tx, 'expense_no');
        tx.insert(expenses).values({ id: expenseId!, expenseNo, categoryId: input.categoryId, cashboxId: box.id, paymentMethodId: method.id,
          description, amountMinor: input.amountMinor, taxMinor: 0, totalMinor: input.amountMinor, currencyCode: box.currencyCode,
          expenseDate: input.businessDate, status: 'paid', paymentId: null, cashTransactionId: id, paidBy: actor.userId, paidAt: now,
          notes: input.reason?.trim() || null, createdBy: actor.userId, createdAt: now, updatedAt: now }).run();
      }
      tx.update(cashboxes).set({ currentBalanceMinor: balance, updatedAt: now }).where(eq(cashboxes.id, box.id)).run();
      this.runtime.audit(tx, actor, { action: `finance.manual_${input.direction}`, entityType: input.direction === 'in' ? 'cash_transaction' : 'expense', entityId: expenseId ?? id,
        after: { amountMinor: input.amountMinor, cashboxId: box.id, categoryId: input.categoryId, direction: input.direction, businessDate: input.businessDate } });
      const saved = tx.select().from(cashTransactions).where(eq(cashTransactions.id, id)).get();
      if (!saved) throw new AppError('INTEGRITY_ERROR', 'Financial entry could not be read after saving.');
      return this.transactionDto(saved, box.name);
    });
  }

  collectInvoice(actor: Actor, input: { invoiceId: string; cashboxId: string; paymentMethodId: string; amountMinor: number; paidAtDate: string; reference?: string | null }): { paymentId: string; receiptNo: string; invoiceId: string; paidMinor: number; status: string } {
    requirePermission(actor, 'finance:create'); this.runtime.assertModuleEnabled('finance');
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1 || !validDate(input.paidAtDate)) throw new AppError('VALIDATION_ERROR', 'Payment amount and date are required.');
    return this.runtime.db.tx((tx) => {
      const invoice = tx.select().from(invoices).where(eq(invoices.id, input.invoiceId)).get();
      const box = tx.select().from(cashboxes).where(and(eq(cashboxes.id, input.cashboxId), eq(cashboxes.isActive, true))).get();
      const method = tx.select().from(paymentMethods).where(and(eq(paymentMethods.id, input.paymentMethodId), eq(paymentMethods.isActive, true))).get();
      if (!invoice || invoice.direction !== 'receivable' || invoice.status === 'void') throw new AppError('NOT_FOUND', 'Open receivable invoice was not found.');
      if (!box || !method) throw new AppError('NOT_FOUND', 'Active cashbox and payment method are required.');
      if (method.requiresReference && !input.reference?.trim()) throw new AppError('VALIDATION_ERROR', 'This payment method requires a transaction reference.');
      const outstanding = invoice.totalMinor - invoice.paidMinor;
      if (input.amountMinor > outstanding) throw new AppError('VALIDATION_ERROR', 'Payment exceeds the invoice outstanding balance.');
      const balance = box.currentBalanceMinor + input.amountMinor; const now = this.runtime.nowIso();
      const paymentId = newId(); const receiptNo = this.runtime.nextNumber(tx, 'receipt_no'); const cashId = newId(); const entryNo = this.runtime.nextNumber(tx, 'cash_entry_no');
      const membership = invoice.referenceType === 'membership' && invoice.referenceId ? tx.select().from(memberships).where(eq(memberships.id, invoice.referenceId)).get() : undefined;
      tx.insert(payments).values({ id: paymentId, receiptNo, direction: 'in', purpose: invoice.kind === 'membership' ? 'membership' : invoice.kind === 'pt' ? 'pt' : invoice.kind === 'class' ? 'class' : invoice.kind === 'pos' ? 'pos' : 'other',
        memberId: invoice.memberId, invoiceId: invoice.id, membershipId: membership?.id ?? null, amountMinor: input.amountMinor, currencyCode: invoice.currencyCode,
        paymentMethodId: method.id, cashboxId: box.id, reference: input.reference?.trim() || null, status: 'posted', cashTransactionId: cashId,
        paidAt: `${input.paidAtDate}T${now.slice(11)}`, businessDate: input.paidAtDate, createdBy: actor.userId, createdAt: now }).run();
      tx.insert(cashTransactions).values({ id: cashId, entryNo, cashboxId: box.id, paymentMethodId: method.id, direction: 'in', entryKind: 'receipt',
        amountMinor: input.amountMinor, signedAmountMinor: input.amountMinor, balanceAfterMinor: balance, currencyCode: invoice.currencyCode,
        isOperational: true, sourceType: 'payment', sourceId: paymentId, occurredAt: `${input.paidAtDate}T${now.slice(11)}`, businessDate: input.paidAtDate,
        status: 'posted', description: `تحصيل فاتورة ${invoice.invoiceNo}`, createdBy: actor.userId, createdAt: now }).run();
      tx.insert(paymentAllocations).values({ id: newId(), paymentId, installmentId: null, invoiceId: invoice.id, membershipId: membership?.id ?? null, amountMinor: input.amountMinor, createdAt: now }).run();
      const paidMinor = invoice.paidMinor + input.amountMinor; const status = paidMinor === invoice.totalMinor ? 'paid' : 'partially_paid';
      tx.update(invoices).set({ paidMinor, status, updatedAt: now }).where(eq(invoices.id, invoice.id)).run();
      if (membership) tx.update(memberships).set({ paidAmountMinor: Math.min(membership.totalAmountMinor, membership.paidAmountMinor + input.amountMinor), updatedBy: actor.userId, updatedAt: now }).where(eq(memberships.id, membership.id)).run();
      if (invoice.referenceType === 'pt_package' && invoice.referenceId) {
        const pkg = tx.select().from(ptPackages).where(eq(ptPackages.id, invoice.referenceId)).get();
        if (pkg) tx.update(ptPackages).set({ paidMinor: Math.min(pkg.priceMinor, pkg.paidMinor + input.amountMinor), updatedAt: now }).where(eq(ptPackages.id, pkg.id)).run();
      }
      tx.update(cashboxes).set({ currentBalanceMinor: balance, updatedAt: now }).where(eq(cashboxes.id, box.id)).run();
      this.runtime.audit(tx, actor, { action: 'finance.invoice_payment_collected', entityType: 'invoice', entityId: invoice.id, after: { paymentId, amountMinor: input.amountMinor, paidMinor, status } });
      return { paymentId, receiptNo, invoiceId: invoice.id, paidMinor, status };
    });
  }

  transfer(actor: Actor, input: { fromCashboxId: string; toCashboxId: string; amountMinor: number; businessDate: string; reason: string }): { transferGroupId: string; fromBalanceMinor: number; toBalanceMinor: number } {
    requirePermission(actor, 'finance:create'); this.runtime.assertModuleEnabled('finance');
    const reason = input.reason.trim();
    if (input.fromCashboxId === input.toCashboxId || !Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1 || reason.length < 3 || reason.length > 240 || !validDate(input.businessDate)) throw new AppError('VALIDATION_ERROR', 'Transfer details are invalid.');
    return this.runtime.db.tx((tx) => {
      const from = tx.select().from(cashboxes).where(and(eq(cashboxes.id, input.fromCashboxId), eq(cashboxes.isActive, true))).get();
      const to = tx.select().from(cashboxes).where(and(eq(cashboxes.id, input.toCashboxId), eq(cashboxes.isActive, true))).get();
      if (!from || !to || from.currencyCode !== to.currencyCode) throw new AppError('VALIDATION_ERROR', 'Transfer requires active cashboxes with the same currency.');
      const fromBalance = from.currentBalanceMinor - input.amountMinor; const toBalance = to.currentBalanceMinor + input.amountMinor;
      if (fromBalance < 0 && !from.allowNegative) throw new AppError('STATE_CONFLICT', 'Source cashbox does not have enough balance.');
      const now = this.runtime.nowIso(); const group = newId();
      for (const [box, direction, signed, kind, source] of [[from, 'out', -input.amountMinor, 'transfer_out', 'transfer'] as const, [to, 'in', input.amountMinor, 'transfer_in', 'transfer'] as const]) {
        const id = newId(); const entryNo = this.runtime.nextNumber(tx, 'cash_entry_no'); const after = box.id === from.id ? fromBalance : toBalance;
        tx.insert(cashTransactions).values({ id, entryNo, cashboxId: box.id, direction, entryKind: kind, amountMinor: input.amountMinor,
          signedAmountMinor: signed, balanceAfterMinor: after, currencyCode: box.currencyCode, isOperational: false, transferGroupId: group,
          sourceType: source, sourceId: group, occurredAt: now, businessDate: input.businessDate, status: 'posted', reason,
          description: `تحويل داخلي ${box.id === from.id ? 'صادر' : 'وارد'}: ${reason}`, createdBy: actor.userId, createdAt: now }).run();
      }
      tx.update(cashboxes).set({ currentBalanceMinor: fromBalance, updatedAt: now }).where(eq(cashboxes.id, from.id)).run();
      tx.update(cashboxes).set({ currentBalanceMinor: toBalance, updatedAt: now }).where(eq(cashboxes.id, to.id)).run();
      this.runtime.audit(tx, actor, { action: 'finance.cashbox_transfer', entityType: 'cashbox_transfer', entityId: group, after: { fromCashboxId: from.id, toCashboxId: to.id, amountMinor: input.amountMinor, businessDate: input.businessDate, reason } });
      return { transferGroupId: group, fromBalanceMinor: fromBalance, toBalanceMinor: toBalance };
    });
  }

  closeDay(actor: Actor, input: { cashboxId: string; businessDate: string; countedBalanceMinor: number; reason?: string | null }): { cashboxId: string; businessDate: string; expectedBalanceMinor: number; countedBalanceMinor: number; varianceMinor: number; transactionCount: number } {
    requirePermission(actor, ['finance:closeDay', 'finance:adjust']); this.runtime.assertModuleEnabled('finance');
    if (!validDate(input.businessDate) || input.businessDate !== this.runtime.today() || !Number.isSafeInteger(input.countedBalanceMinor) || input.countedBalanceMinor < 0) throw new AppError('VALIDATION_ERROR', 'Close only the current business date with a valid counted balance.');
    return this.runtime.db.tx((tx) => {
      const box = tx.select().from(cashboxes).where(eq(cashboxes.id, input.cashboxId)).get();
      if (!box) throw new AppError('NOT_FOUND', 'Cashbox was not found.');
      if (tx.select({ id: cashboxClosures.id }).from(cashboxClosures).where(and(eq(cashboxClosures.cashboxId, box.id), eq(cashboxClosures.businessDate, input.businessDate))).get()) throw new AppError('STATE_CONFLICT', 'This cashbox was already closed for that date.');
      const rows = tx.select().from(cashTransactions).where(and(eq(cashTransactions.cashboxId, box.id), eq(cashTransactions.businessDate, input.businessDate), eq(cashTransactions.status, 'posted'))).all();
      const totalInMinor = rows.filter((r) => r.direction === 'in').reduce((n, r) => n + r.amountMinor, 0);
      const totalOutMinor = rows.filter((r) => r.direction === 'out').reduce((n, r) => n + r.amountMinor, 0);
      const allPosted = tx.select().from(cashTransactions).where(and(eq(cashTransactions.cashboxId, box.id), lte(cashTransactions.businessDate, input.businessDate), eq(cashTransactions.status, 'posted'))).all();
      // The cashbox opening balance is the baseline; the opening ledger row is informational and must not be counted twice.
      const expectedBalanceMinor = box.openingBalanceMinor + allPosted.filter((r) => r.entryKind !== 'opening').reduce((n, r) => n + r.signedAmountMinor, 0);
      const varianceMinor = input.countedBalanceMinor - expectedBalanceMinor;
      const reason = input.reason?.trim() ?? '';
      if (varianceMinor !== 0 && reason.length < 3) throw new AppError('VALIDATION_ERROR', 'A reason of at least three characters is required for a cash variance.');
      if (varianceMinor < 0 && box.currentBalanceMinor + varianceMinor < 0 && !box.allowNegative) throw new AppError('STATE_CONFLICT', 'The adjustment would make this cashbox negative.');
      const now = this.runtime.nowIso(); let adjustmentTransactionId: string | null = null;
      if (varianceMinor !== 0) {
        adjustmentTransactionId = newId(); const entryNo = this.runtime.nextNumber(tx, 'cash_entry_no'); const amount = Math.abs(varianceMinor); const direction = varianceMinor > 0 ? 'in' : 'out';
        tx.insert(cashTransactions).values({ id: adjustmentTransactionId, entryNo, cashboxId: box.id, direction, entryKind: 'day_close_adjustment', amountMinor: amount,
          signedAmountMinor: varianceMinor, balanceAfterMinor: box.currentBalanceMinor + varianceMinor, currencyCode: box.currencyCode, isOperational: true,
          sourceType: 'adjustment', sourceId: `${box.id}:${input.businessDate}`, occurredAt: now, businessDate: input.businessDate, status: 'posted',
          reason, description: 'تسوية فرق إغلاق اليومية', createdBy: actor.userId, createdAt: now }).run();
        tx.update(cashboxes).set({ currentBalanceMinor: box.currentBalanceMinor + varianceMinor, lastClosedDate: input.businessDate, updatedAt: now }).where(eq(cashboxes.id, box.id)).run();
      } else {
        tx.update(cashboxes).set({ lastClosedDate: input.businessDate, updatedAt: now }).where(eq(cashboxes.id, box.id)).run();
      }
      tx.insert(cashboxClosures).values({ id: newId(), cashboxId: box.id, businessDate: input.businessDate, expectedBalanceMinor, countedBalanceMinor: input.countedBalanceMinor,
        varianceMinor, totalInMinor, totalOutMinor, transactionCount: rows.length, adjustmentTransactionId, notes: reason || null, closedBy: actor.userId!, createdAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'finance.cashbox_day_closed', entityType: 'cashbox', entityId: box.id, after: { businessDate: input.businessDate, expectedBalanceMinor, countedBalanceMinor: input.countedBalanceMinor, varianceMinor, transactionCount: rows.length } });
      return { cashboxId: box.id, businessDate: input.businessDate, expectedBalanceMinor, countedBalanceMinor: input.countedBalanceMinor, varianceMinor, transactionCount: rows.length };
    });
  }

  private transactionDto(row: typeof cashTransactions.$inferSelect, cashboxName: string): FinanceTransactionDto {
    return { id: row.id, entryNo: row.entryNo, cashboxId: row.cashboxId, cashboxName, direction: row.direction, entryKind: row.entryKind,
      amountMinor: row.amountMinor, signedAmountMinor: row.signedAmountMinor, balanceAfterMinor: row.balanceAfterMinor, currencyCode: row.currencyCode,
      businessDate: row.businessDate, occurredAt: row.occurredAt, description: row.description, reason: row.reason, sourceType: row.sourceType, sourceId: row.sourceId };
  }
}
