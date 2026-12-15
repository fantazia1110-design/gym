import { afterEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { FinanceService } from '../../src/application/finance/finance-service';
import { PaymentsService } from '../../src/application/finance/payments-service';
import { MembersService } from '../../src/application/members/members-service';
import { TrainersService } from '../../src/application/trainers/trainers-service';
import { PTService } from '../../src/application/pt/pt-service';
import { ServiceRuntime } from '../../src/application/context';
import { createTestDatabase, type TestDatabaseHandle } from '../helpers/test-db';
import { cashboxes, auditLogs, paymentMethods, users } from '../../src/db/schema';
import { verifyAuditChain } from '../../src/security/audit';
import { newId } from '../../src/shared/ids';
import type { Actor } from '../../src/security/rbac';

let handle: TestDatabaseHandle | null = null;
afterEach(() => { handle?.cleanup(); handle = null; });

const actorId = newId();
const actor: Actor = { userId: actorId, username: 'finance-owner', displayName: 'Finance Owner', roleId: 'role-owner', roleKey: 'owner', permissions: new Set(), sessionId: null, source: 'test' };

describe('FinanceService', () => {
  it('posts income and expenses, transfers between cashboxes, collects an invoice, and closes the day with an audited variance', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db, { now: () => new Date('2026-12-10T12:00:00.000Z') });
    const db = handle.db.orm;
    db.insert(users).values({ id: actorId, username: 'finance-owner', usernameNorm: 'finance-owner', displayName: 'Finance Owner', passwordHash: 'test', roleId: 'role-owner' }).run();
    const now = runtime.nowIso();
    db.insert(cashboxes).values([
      { id: 'cashbox-test-main', code: 'TEST-MAIN', name: 'الخزينة الرئيسية', nameEn: 'Main', kind: 'main', currencyCode: 'EGP', openingBalanceMinor: 100000, currentBalanceMinor: 100000, isDefault: true, isActive: true, allowNegative: false, createdAt: now, updatedAt: now },
      { id: 'cashbox-test-bank', code: 'TEST-BANK', name: 'البنك', nameEn: 'Bank', kind: 'bank', currencyCode: 'EGP', openingBalanceMinor: 50000, currentBalanceMinor: 50000, isDefault: false, isActive: true, allowNegative: false, createdAt: now, updatedAt: now },
    ]).run();
    const service = new FinanceService(runtime);
    const member = new MembersService(runtime).create(actor, { fullName: 'عضو مالي', fullNameEn: null, phone: '01005551234', phoneAlt: null, email: null, birthDate: null, gender: null, address: null, joinDate: '2026-12-10', status: 'active', emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null });
    const trainer = new TrainersService(runtime).create(actor, { fullName: 'مدرب مالي', fullNameEn: null, phone: '01006661234', email: null, hireDate: '2026-12-10', employmentType: 'full_time', specialties: [], certifications: null, notes: null, status: 'active' });
    const invoicePackage = new PTService(runtime).createPackage(actor, { memberId: member.id, trainerId: trainer.id, name: 'باقة اختبار التحصيل', totalSessions: 2, priceMinor: 60000, startDate: '2026-12-10' });

    expect(service.record(actor, { direction: 'out', cashboxId: 'cashbox-test-main', categoryId: 'exp-rent', paymentMethodId: 'pm-cash', amountMinor: 3000, description: 'مصروف اختبار', businessDate: '2026-12-10' })).toMatchObject({ direction: 'out', amountMinor: 3000, balanceAfterMinor: 97000 });
    expect(service.transfer(actor, { fromCashboxId: 'cashbox-test-main', toCashboxId: 'cashbox-test-bank', amountMinor: 5000, businessDate: '2026-12-10', reason: 'تحويل بين الخزائن' })).toMatchObject({ fromBalanceMinor: 92000, toBalanceMinor: 55000 });
    expect(service.collectInvoice(actor, { invoiceId: invoicePackage.invoiceId!, cashboxId: 'cashbox-test-main', paymentMethodId: 'pm-cash', amountMinor: 20000, paidAtDate: '2026-12-10' })).toMatchObject({ invoiceId: invoicePackage.invoiceId, paidMinor: 20000, status: 'partially_paid' });
    expect(service.record(actor, { direction: 'in', cashboxId: 'cashbox-test-main', categoryId: 'inc-other', paymentMethodId: 'pm-cash', amountMinor: 3000, description: 'إيراد اختبار', businessDate: '2026-12-10' })).toMatchObject({ direction: 'in', balanceAfterMinor: 115000 });

    expect(service.closeDay(actor, { cashboxId: 'cashbox-test-main', businessDate: '2026-12-10', countedBalanceMinor: 114000, reason: 'فرق عد نقدي موثق' })).toMatchObject({ expectedBalanceMinor: 115000, countedBalanceMinor: 114000, varianceMinor: -1000 });
    expect(handle.db.orm.select().from(cashboxes).where(eq(cashboxes.id, 'cashbox-test-main')).get()?.currentBalanceMinor).toBe(114000);
    expect(() => service.closeDay(actor, { cashboxId: 'cashbox-test-main', businessDate: '2026-12-10', countedBalanceMinor: 114000 })).toThrowError(expect.objectContaining({ code: 'STATE_CONFLICT' }));
    expect(() => service.record(actor, { direction: 'out', cashboxId: 'cashbox-test-main', categoryId: 'exp-rent', paymentMethodId: 'pm-cash', amountMinor: 200000, description: 'مصروف أكبر من الرصيد', businessDate: '2026-12-10' })).toThrowError(expect.objectContaining({ code: 'STATE_CONFLICT' }));

    const overview = service.overview(actor, { fromDate: '2026-12-10', toDate: '2026-12-10' });
    expect(overview.summary).toMatchObject({ cashInMinor: 28000, cashOutMinor: 9000, netCashMovementMinor: 19000 });
    expect(overview.cashboxes.find((box) => box.id === 'cashbox-test-main')?.balanceMinor).toBe(114000);
    expect(overview.transactions.length).toBe(6);
    const audit = handle.db.orm.select().from(auditLogs).orderBy(asc(auditLogs.seq)).all();
    expect(verifyAuditChain(audit).valid).toBe(true);

    service.record(actor, { direction: 'in', cashboxId: 'cashbox-test-main', categoryId: 'inc-class', paymentMethodId: 'pm-cash', amountMinor: 2000, description: 'دخول منفرد', businessDate: '2026-12-10', sourceType: 'class' });
    expect(service.overview(actor, { fromDate: '2026-12-10', toDate: '2026-12-10' }).summary.walkInIncomeByCurrency).toEqual([{ currencyCode: 'EGP', amountMinor: 2000 }]);
    expect(() => service.record(actor, { direction: 'in', cashboxId: 'cashbox-test-main', categoryId: 'inc-other', paymentMethodId: 'pm-cash', amountMinor: 2000, description: 'دخول منفرد', businessDate: '2026-12-10', sourceType: 'class' })).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('keeps all five supported payment methods available in finance and payment selectors', () => {
    handle = createTestDatabase();
    const runtime = new ServiceRuntime(handle.db);
    handle.db.orm.update(paymentMethods).set({ isActive: false }).where(eq(paymentMethods.code, 'bank_transfer')).run();
    const expectedCodes = ['bank_transfer', 'card', 'cash', 'instapay', 'wallet'];
    const finance = new FinanceService(runtime).overview(actor, { fromDate: '2026-12-10', toDate: '2026-12-10' });
    const payments = new PaymentsService(runtime).overview(actor, { fromDate: '2026-12-10', toDate: '2026-12-10' });
    expect(finance.paymentMethods.map((method) => method.code).sort()).toEqual(expectedCodes);
    expect(payments.paymentMethods.map((method) => method.code).sort()).toEqual(expectedCodes);
  });
});
