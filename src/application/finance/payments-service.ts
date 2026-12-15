import { and, asc, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission } from '../../security/rbac';
import { cashboxes, invoices, members, paymentMethods, payments } from '../../db/schema';
import { AppError } from '../../shared/errors';
import type { PaymentsOverviewDto } from '../../shared/ipc/contracts';

function ymd(value: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(value); }

export class PaymentsService {
  constructor(private readonly runtime: ServiceRuntime) {}

  overview(actor: Actor, input: { query?: string; fromDate: string; toDate: string }): PaymentsOverviewDto {
    requirePermission(actor, 'finance:view'); this.runtime.assertModuleEnabled('finance');
    if (!ymd(input.fromDate) || !ymd(input.toDate) || input.fromDate > input.toDate) throw new AppError('VALIDATION_ERROR', 'Invalid payment date range.');
    const db = this.runtime.db.orm;
    const invoiceFilters = [eq(invoices.direction, 'receivable'), inArray(invoices.status, ['posted', 'partially_paid'])];
    const query = input.query?.trim();
    if (query) invoiceFilters.push(or(like(members.fullName, `%${query}%`), like(members.phone, `%${query}%`), like(members.memberNo, `%${query}%`), like(invoices.invoiceNo, `%${query}%`))!);
    const outstanding = db.select({ invoice: invoices, memberName: members.fullName, memberNo: members.memberNo })
      .from(invoices).leftJoin(members, eq(invoices.memberId, members.id)).where(and(...invoiceFilters))
      .orderBy(desc(invoices.issueDate), desc(invoices.createdAt)).limit(200).all()
      .map(({ invoice, memberName, memberNo }) => ({ id: invoice.id, invoiceNo: invoice.invoiceNo, kind: invoice.kind,
        memberId: invoice.memberId, memberName: memberName ?? '—', memberNo: memberNo ?? '—', issueDate: invoice.issueDate,
        currencyCode: invoice.currencyCode, totalMinor: invoice.totalMinor, paidMinor: invoice.paidMinor,
        outstandingMinor: invoice.totalMinor - invoice.paidMinor, status: invoice.status as 'posted' | 'partially_paid' }));
    const recent = db.select({ payment: payments, memberName: members.fullName, invoiceNo: invoices.invoiceNo, methodName: paymentMethods.name, cashboxName: cashboxes.name })
      .from(payments).leftJoin(members, eq(payments.memberId, members.id)).leftJoin(invoices, eq(payments.invoiceId, invoices.id))
      .innerJoin(paymentMethods, eq(payments.paymentMethodId, paymentMethods.id)).innerJoin(cashboxes, eq(payments.cashboxId, cashboxes.id))
      .where(and(eq(payments.direction, 'in'), eq(payments.status, 'posted'), sql`${payments.businessDate} between ${input.fromDate} and ${input.toDate}`))
      .orderBy(desc(payments.paidAt)).limit(100).all()
      .map(({ payment, memberName, invoiceNo, methodName, cashboxName }) => ({ id: payment.id, receiptNo: payment.receiptNo,
        memberName: memberName ?? '—', invoiceNo: invoiceNo ?? '—', amountMinor: payment.amountMinor, currencyCode: payment.currencyCode,
        paidAt: payment.paidAt, businessDate: payment.businessDate, methodName, cashboxName, reference: payment.reference }));
    const totals = db.select({ received: sql<number>`coalesce(sum(${payments.amountMinor}), 0)`, count: sql<number>`count(*)` })
      .from(payments).where(and(eq(payments.direction, 'in'), eq(payments.status, 'posted'), sql`${payments.businessDate} between ${input.fromDate} and ${input.toDate}`)).get();
    const dueTotal = outstanding.reduce((sum, invoice) => sum + invoice.outstandingMinor, 0);
    const boxes = db.select().from(cashboxes).where(and(eq(cashboxes.isActive, true), sql`${cashboxes.archivedAt} is null`)).orderBy(asc(cashboxes.name)).all();
    const methods = db.select().from(paymentMethods).where(eq(paymentMethods.isActive, true)).orderBy(asc(paymentMethods.sortOrder)).all();
    return { range: { fromDate: input.fromDate, toDate: input.toDate }, summary: { receivedMinor: totals?.received ?? 0,
      paymentCount: totals?.count ?? 0, outstandingMinor: dueTotal, openInvoiceCount: outstanding.length },
      outstandingInvoices: outstanding,
      recentPayments: recent,
      cashboxes: boxes.map((box) => ({ id: box.id, name: box.name, nameEn: box.nameEn, currencyCode: box.currencyCode, isDefault: box.isDefault })),
      paymentMethods: methods.map((method) => ({ id: method.id, code: method.code, name: method.name, nameEn: method.nameEn, requiresReference: method.requiresReference })) };
  }
}
