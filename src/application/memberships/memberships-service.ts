import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Actor } from '../../security/rbac';
import { requirePermission, SYSTEM_ACTOR } from '../../security/rbac';
import { gymProfile, invoiceItems, invoices, membershipBarcodeEvents, membershipBarcodes, membershipEvents, membershipFreezes, membershipPlans, memberships, members } from '../../db/schema';
import type { MembershipDto, MembershipPlanDto } from '../../shared/ipc/contracts';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { calculateMembershipPricing, computeTermEnd, decideStartDate, deriveMembershipStatus, validateFreezeRequest, type PlanTermInput } from '../../domain/memberships/engine';
import { addDaysYmd, compareYmd, diffDaysYmd } from '../../domain/dates/gym-date';
import { expireDueMembershipFreezes } from './freeze-expiry';

export interface CreatePlanInput {
  code: string;
  name: string;
  nameEn: string | null;
  kind: PlanTermInput['kind'];
  durationDays: number | null;
  durationMonths: number | null;
  visitCount: number | null;
  priceMinor: number;
  taxRateBps: number;
  maxFreezeDays: number;
  maxFreezesPerTerm: number;
  minFreezeDays: number;
}

function planDto(row: typeof membershipPlans.$inferSelect): MembershipPlanDto {
  return {
    id: row.id, code: row.code, name: row.name, nameEn: row.nameEn, kind: row.kind,
    durationDays: row.durationDays, durationMonths: row.durationMonths, visitCount: row.visitCount,
    priceMinor: row.priceMinor, currencyCode: row.currencyCode, taxRateBps: row.taxRateBps,
    maxFreezeDays: row.maxFreezeDays, maxFreezesPerTerm: row.maxFreezesPerTerm,
    minFreezeDays: row.minFreezeDays, isActive: row.isActive,
  };
}

function freezeDaysInYear(startDate: string, endDate: string | null, year: string): number {
  if (!endDate) return 0;
  const from = compareYmd(startDate, `${year}-01-01`) < 0 ? `${year}-01-01` : startDate;
  const to = compareYmd(endDate, `${year}-12-31`) > 0 ? `${year}-12-31` : endDate;
  return compareYmd(from, to) > 0 ? 0 : diffDaysYmd(from, to) + 1;
}

function membershipDto(row: typeof memberships.$inferSelect, planName: string, memberName: string, today: string, barcode: { id: string; value: string } | null = null, hasActiveFreeze = false): MembershipDto {
  const status = deriveMembershipStatus({
    lifecycle: row.lifecycle, startDate: row.startDate, endDate: row.endDate,
    totalVisits: row.totalVisits, usedVisits: row.usedVisits,
  }, { todayYmd: today, expiringSoonDays: 7, hasActiveFreeze });
  return {
    id: row.id, membershipNo: row.membershipNo, memberId: row.memberId, memberName,
    planId: row.planId, planName, startDate: row.startDate, endDate: row.endDate,
    totalVisits: row.totalVisits, usedVisits: row.usedVisits, lifecycle: row.lifecycle,
    status, totalAmountMinor: row.totalAmountMinor, paidAmountMinor: row.paidAmountMinor,
    invoiceId: row.invoiceId, createdAt: row.createdAt,
    qrPayload: row.qrCode ? `gym-membership:v1:${row.qrCode}` : null,
    barcodeValue: barcode?.value ?? null,
    activeBarcodeId: barcode?.id ?? null,
  };
}

export class MembershipsService {
  constructor(private readonly runtime: ServiceRuntime) {}

  listPlans(actor: Actor): MembershipPlanDto[] {
    requirePermission(actor, 'plans:view');
    this.runtime.assertModuleEnabled('memberships');
    return this.runtime.db.orm.select().from(membershipPlans)
      .where(and(eq(membershipPlans.isActive, true), sql`${membershipPlans.archivedAt} is null`))
      .orderBy(asc(membershipPlans.sortOrder), asc(membershipPlans.name)).all().map(planDto);
  }

  createPlan(actor: Actor, input: CreatePlanInput): MembershipPlanDto {
    requirePermission(actor, 'plans:create');
    this.runtime.assertModuleEnabled('memberships');
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!/^[A-Z0-9_-]{2,24}$/.test(code) || name.length < 2 || name.length > 100) {
      throw new AppError('VALIDATION_ERROR', 'Enter a valid plan code and name.');
    }
    const term: PlanTermInput = { kind: input.kind, durationDays: input.durationDays, durationMonths: input.durationMonths, visitCount: input.visitCount };
    // Validate duration using the same term engine used for every sale.
    computeTermEnd('2026-01-01', term);
    if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor < 0 || !Number.isInteger(input.taxRateBps) || input.taxRateBps < 0 || input.taxRateBps > 10_000) {
      throw new AppError('VALIDATION_ERROR', 'Plan price or tax rate is outside supported limits.');
    }
    const id = newId();
    const now = this.runtime.nowIso();
    try {
      const currencyCode = this.runtime.db.orm.select({ code: gymProfile.defaultCurrencyCode }).from(gymProfile).where(eq(gymProfile.id, 'main')).get()?.code ?? 'EGP';
      this.runtime.db.orm.insert(membershipPlans).values({
        id, code, name, nameEn: input.nameEn?.trim() || null, kind: input.kind,
        durationDays: input.durationDays, durationMonths: input.durationMonths, visitCount: input.visitCount,
        priceMinor: input.priceMinor, currencyCode, taxRateBps: input.taxRateBps,
        maxFreezeDays: input.maxFreezeDays, maxFreezesPerTerm: input.maxFreezesPerTerm,
        minFreezeDays: input.minFreezeDays, isActive: true, sortOrder: 0,
        createdBy: actor.userId, updatedBy: actor.userId, createdAt: now, updatedAt: now,
      }).run();
    } catch (error) {
      throw new AppError('STATE_CONFLICT', 'Plan code already exists or plan fields violate database rules.', { cause: error });
    }
    const row = this.runtime.db.orm.select().from(membershipPlans).where(eq(membershipPlans.id, id)).get();
    if (!row) throw new AppError('INTEGRITY_ERROR', 'Plan could not be read after saving.');
    return planDto(row);
  }

  list(actor: Actor, options: { query?: string; status?: string; limit?: number; offset?: number }): { rows: MembershipDto[]; total: number; limit: number; offset: number } {
    requirePermission(actor, 'memberships:view');
    this.runtime.assertModuleEnabled('memberships');
    const limit = Math.max(1, Math.min(100, options.limit ?? 50));
    const offset = Math.max(0, options.offset ?? 0);
    const filters = [];
    if (options.query?.trim()) {
      const pattern = `%${options.query.trim().replace(/[\\%_]/g, '\\$&')}%`;
      filters.push(sql`(${membershipPlans.name} like ${pattern} escape '\\' or ${members.fullName} like ${pattern} escape '\\' or ${memberships.membershipNo} like ${pattern} escape '\\')`);
    }
    const where = filters.length ? and(...filters) : undefined;
    const today = this.runtime.db.tx((tx) => {
      const current = this.runtime.today(tx);
      expireDueMembershipFreezes(this.runtime, tx, SYSTEM_ACTOR, current);
      return current;
    });
    const orm = this.runtime.db.orm;
    const joinedRows = orm.select({ membership: memberships, planName: membershipPlans.name, memberName: members.fullName })
      .from(memberships).innerJoin(membershipPlans, eq(memberships.planId, membershipPlans.id))
      .innerJoin(members, eq(memberships.memberId, members.id)).where(where)
      .orderBy(desc(memberships.createdAt)).all();
    const barcodeByMembership = new Map<string, { id: string; value: string }>();
    if (joinedRows.length) {
      const activeBarcodes = orm.select({ id: membershipBarcodes.id, membershipId: membershipBarcodes.membershipId, barcodeValue: membershipBarcodes.barcodeValue })
        .from(membershipBarcodes).where(and(inArray(membershipBarcodes.membershipId, joinedRows.map((row) => row.membership.id)), eq(membershipBarcodes.status, 'active'))).all();
      activeBarcodes.forEach((row) => barcodeByMembership.set(row.membershipId, { id: row.id, value: row.barcodeValue }));
    }
    const activeFreezeIds = joinedRows.length ? new Set(orm.select({ membershipId: membershipFreezes.membershipId }).from(membershipFreezes)
      .where(and(inArray(membershipFreezes.membershipId, joinedRows.map((row) => row.membership.id)), eq(membershipFreezes.status, 'active'))).all().map((row) => row.membershipId)) : new Set<string>();
    const matching = joinedRows.map((r) => membershipDto(r.membership, r.planName, r.memberName, today, barcodeByMembership.get(r.membership.id) ?? null, activeFreezeIds.has(r.membership.id)))
      .filter((row) => !options.status || options.status === 'all' || row.status === options.status);
    const total = matching.length;
    const result = matching.slice(offset, offset + limit);
    return { rows: result, total, limit, offset };
  }

  create(actor: Actor, input: { memberId: string; planId: string; startDate?: string | null; discountMinor?: number; discountReason?: string | null; changeTiming?: 'immediate' | 'after_current' }): MembershipDto {
    requirePermission(actor, 'memberships:create');
    this.runtime.assertModuleEnabled('memberships');
    const result = this.runtime.db.tx((tx) => {
      const member = tx.select().from(members).where(eq(members.id, input.memberId)).get();
      const plan = tx.select().from(membershipPlans).where(and(eq(membershipPlans.id, input.planId), eq(membershipPlans.isActive, true), sql`${membershipPlans.archivedAt} is null`)).get();
      if (!member || member.archivedAt) throw new AppError('NOT_FOUND', 'Active member record was not found.');
      if (!plan) throw new AppError('NOT_FOUND', 'Active membership plan was not found.');
      const existingRows = tx.select({ membership: memberships, plan: membershipPlans })
        .from(memberships).innerJoin(membershipPlans, eq(memberships.planId, membershipPlans.id))
        .where(eq(memberships.memberId, member.id)).all();
      const existing = existingRows.map(({ membership: row, plan: priorPlan }) => ({
        id: row.id, startDate: row.startDate, endDate: row.endDate, lifecycle: row.lifecycle,
        totalVisits: row.totalVisits, usedVisits: row.usedVisits,
        timeBound: priorPlan.durationDays != null || priorPlan.durationMonths != null,
      }));
      const today = this.runtime.today(tx);
      const liveMemberships = existing.filter((row) => row.lifecycle === 'active'
        && (row.totalVisits == null || row.usedVisits < row.totalVisits)
        && (row.timeBound === false || compareYmd(row.endDate, today) >= 0));
      let requestedStartYmd = input.startDate;
      if (input.changeTiming === 'immediate' && liveMemberships.length) {
        for (const prior of liveMemberships) {
          const oldEndDate = prior.endDate;
          tx.update(memberships).set({ lifecycle: 'cancelled', updatedBy: actor.userId, updatedAt: this.runtime.nowIso() }).where(eq(memberships.id, prior.id)).run();
          prior.lifecycle = 'cancelled';
          tx.insert(membershipEvents).values({ id: newId(), membershipId: prior.id, memberId: member.id, eventType: 'cancelled',
            beforeJson: JSON.stringify({ lifecycle: 'active', endDate: oldEndDate }), afterJson: JSON.stringify({ lifecycle: 'cancelled', endDate: oldEndDate, changeTiming: 'immediate' }),
            reason: 'Replaced immediately by a new membership; prior invoice and payments remain unchanged.', actorUserId: actor.userId, createdAt: this.runtime.nowIso() }).run();
        }
      } else if (input.changeTiming === 'after_current' && liveMemberships.length) {
        const openEnded = liveMemberships.some((row) => row.timeBound === false);
        if (openEnded) throw new AppError('STATE_CONFLICT', 'An active visits-only membership has no end date; use immediate change or finish its visits first.');
        const latestEnd = liveMemberships.map((row) => row.endDate).sort(compareYmd).at(-1)!;
        const queuedStart = addDaysYmd(latestEnd, 1);
        requestedStartYmd = requestedStartYmd && compareYmd(requestedStartYmd, queuedStart) > 0 ? requestedStartYmd : queuedStart;
      }
      const policy = this.runtime.rule('membership.general', tx);
      const term = decideStartDate({
        todayYmd: today, requestedStartYmd, operation: 'new',
        plan: { kind: plan.kind, durationDays: plan.durationDays, durationMonths: plan.durationMonths, visitCount: plan.visitCount },
        policy, existing,
      });
      const discountMinor = input.discountMinor ?? 0;
      if (discountMinor > 0) {
        const discountPolicy = this.runtime.rule('membership.discount', tx);
        if (discountMinor > discountPolicy.maxAmountMinor || discountMinor > plan.priceMinor || !input.discountReason?.trim()) {
          throw new AppError('BUSINESS_RULE_VIOLATION', 'Discount exceeds policy or requires a documented reason.');
        }
        const allowedBps = Math.min(discountPolicy.maxPercentBps, plan.maxDiscountBps);
        if (discountMinor * 10_000 > plan.priceMinor * allowedBps) {
          throw new AppError('BUSINESS_RULE_VIOLATION', 'Discount exceeds the percentage limit for this plan or membership policy.');
        }
        const needsApproval = discountMinor * 10_000 > plan.priceMinor * discountPolicy.requiresApprovalAboveBps
          || discountMinor > discountPolicy.requiresApprovalAboveMinor;
        if (needsApproval && !actor.permissions.has('memberships:approve') && actor.roleKey !== 'system') {
          throw new AppError('APPROVAL_REQUIRED', 'This discount requires a user with membership approval permission.');
        }
      }
      const prices = calculateMembershipPricing({ listPriceMinor: plan.priceMinor, discountMinor, taxRateBps: plan.taxRateBps });
      const id = newId();
      const qrCode = null;
      const barcodeId = null;
      const barcodeValue = null;
      const now = this.runtime.nowIso();
      const membershipNo = this.runtime.nextNumber(tx, 'membership_no');
      const invoiceId = newId();
      const invoiceNo = this.runtime.nextNumber(tx, 'invoice_no');
      tx.insert(memberships).values({
        id, membershipNo, memberId: member.id, planId: plan.id,
        parentMembershipId: term.queuedAfterMembershipId ?? null, operation: 'new',
        startDate: term.startDate, endDate: term.endDate, baseEndDate: term.endDate,
        totalVisits: plan.visitCount, usedVisits: 0, frozenDaysUsed: 0, freezeCount: 0,
        listPriceMinor: prices.listPriceMinor, discountMinor: prices.discountMinor,
        discountReason: input.discountReason?.trim() || null, creditMinor: 0, feeMinor: 0,
        netAmountMinor: prices.netAmountMinor, taxMinor: prices.taxMinor, totalAmountMinor: prices.totalAmountMinor,
        paidAmountMinor: 0, refundedMinor: 0, currencyCode: plan.currencyCode, lifecycle: 'active',
        invoiceId, qrCode, notes: null, createdBy: actor.userId, updatedBy: actor.userId, createdAt: now, updatedAt: now,
      }).run();
      tx.insert(invoices).values({
        id: invoiceId, invoiceNo, kind: 'membership', direction: 'receivable', memberId: member.id,
        referenceType: 'membership', referenceId: id, issueDate: this.runtime.today(tx), dueDate: null,
        currencyCode: plan.currencyCode, subtotalMinor: prices.listPriceMinor, discountMinor: prices.discountMinor,
        taxMinor: prices.taxMinor, totalMinor: prices.totalAmountMinor, paidMinor: 0, status: 'posted',
        notes: `Membership ${membershipNo}`, createdBy: actor.userId, createdAt: now, updatedAt: now,
      }).run();
      tx.insert(invoiceItems).values({
        id: newId(), invoiceId, lineNo: 1, description: `${plan.name} (${membershipNo})`, descriptionEn: plan.nameEn,
        itemType: 'membership_plan', itemId: plan.id, quantityMilli: 1000, unitPriceMinor: plan.priceMinor,
        discountMinor: prices.discountMinor, taxRateBps: plan.taxRateBps, taxMinor: prices.taxMinor,
        lineTotalMinor: prices.totalAmountMinor, costMinor: 0,
      }).run();
      tx.insert(membershipEvents).values({
        id: newId(), membershipId: id, memberId: member.id, eventType: 'created',
        afterJson: JSON.stringify({ membershipNo, planId: plan.id, startDate: term.startDate, endDate: term.endDate, invoiceId }),
        amountMinor: prices.totalAmountMinor, actorUserId: actor.userId, createdAt: now,
      }).run();
      this.runtime.audit(tx, actor, { action: 'membership.created', entityType: 'membership', entityId: id, after: { membershipNo, memberId: member.id, planId: plan.id, startDate: term.startDate, endDate: term.endDate, totalAmountMinor: prices.totalAmountMinor, invoiceId } });
      return { id, membershipNo, memberId: member.id, memberName: member.fullName, planId: plan.id, planName: plan.name, startDate: term.startDate, endDate: term.endDate, totalVisits: plan.visitCount, usedVisits: 0, lifecycle: 'active' as const, totalAmountMinor: prices.totalAmountMinor, paidAmountMinor: 0, invoiceId, createdAt: now, qrPayload: qrCode ? `gym-membership:v1:${qrCode}` : null, barcodeValue, activeBarcodeId: barcodeId, today: this.runtime.today(tx) };
    });
    return { ...result, status: deriveMembershipStatus({ lifecycle: result.lifecycle, startDate: result.startDate, endDate: result.endDate, totalVisits: result.totalVisits, usedVisits: result.usedVisits }, { todayYmd: result.today, expiringSoonDays: 7 }) };
  }

  freeze(actor: Actor, id: string, requestedDays: number, reason: string): { membershipId: string; membershipNo: string; status: 'frozen'; endDate: string } {
    requirePermission(actor, 'memberships:update');
    this.runtime.assertModuleEnabled('memberships');
    const why = reason.trim();
    if (why.length < 3 || why.length > 300) throw new AppError('VALIDATION_ERROR', 'Provide a freeze reason between 3 and 300 characters.');
    return this.runtime.db.tx((tx) => {
      const row = tx.select().from(memberships).where(eq(memberships.id, id)).get();
      if (!row) throw new AppError('NOT_FOUND', 'Membership was not found.');
      const plan = tx.select().from(membershipPlans).where(eq(membershipPlans.id, row.planId)).get();
      if (!plan) throw new AppError('INTEGRITY_ERROR', 'Membership plan was not found.');
      if (row.lifecycle !== 'active') throw new AppError('STATE_CONFLICT', 'Only active memberships can be frozen.');
      if (tx.select({ id: membershipFreezes.id }).from(membershipFreezes).where(and(eq(membershipFreezes.membershipId, id), eq(membershipFreezes.status, 'active'))).get()) {
        throw new AppError('STATE_CONFLICT', 'Membership already has an active freeze.');
      }
      const today = this.runtime.today(tx);
      const priorFreezes = tx.select().from(membershipFreezes).where(and(eq(membershipFreezes.membershipId, id), eq(membershipFreezes.status, 'ended'))).all();
      const policy = this.runtime.rule('membership.freeze', tx);
      if (!policy.allowWhileOverdue && row.invoiceId) {
        const invoice = tx.select({ totalMinor: invoices.totalMinor, paidMinor: invoices.paidMinor }).from(invoices).where(eq(invoices.id, row.invoiceId)).get();
        if (invoice && invoice.paidMinor < invoice.totalMinor) throw new AppError('BUSINESS_RULE_VIOLATION', 'Overdue membership invoices must be settled before this membership can be frozen.');
      }
      const decision = validateFreezeRequest({ requestedDays, membershipStartYmd: row.startDate, membershipEndYmd: row.endDate,
        todayYmd: today, frozenDaysUsedThisTerm: priorFreezes.reduce((sum, item) => sum + item.appliedDays, 0),
        freezesUsedThisTerm: priorFreezes.length, frozenDaysThisCalendarYear: priorFreezes.reduce((sum, item) => sum + freezeDaysInYear(item.startDate, item.endDate, today.slice(0, 4)), 0),
        planMaxFreezeDays: plan.maxFreezeDays, planMaxFreezesPerTerm: plan.maxFreezesPerTerm, planMinFreezeDays: plan.minFreezeDays,
        policy, actorCanApprove: actor.permissions.has('memberships:approve') });
      const now = this.runtime.nowIso();
      const freezeId = newId();
      tx.insert(membershipFreezes).values({ id: freezeId, membershipId: id, memberId: row.memberId, startDate: today,
        endDate: addDaysYmd(today, decision.days - 1), requestedDays, appliedDays: 0, reason: why, status: 'active',
        approvedBy: requestedDays > policy.requiresApprovalAboveDays && actor.permissions.has('memberships:approve') ? actor.userId : null, createdBy: actor.userId, createdAt: now }).run();
      tx.insert(membershipEvents).values({ id: newId(), membershipId: id, memberId: row.memberId, eventType: 'frozen',
        beforeJson: JSON.stringify({ lifecycle: row.lifecycle, endDate: row.endDate }),
        afterJson: JSON.stringify({ lifecycle: row.lifecycle, membershipEndDate: row.endDate, freezeId, startDate: today, freezeEndDate: addDaysYmd(today, decision.days - 1), requestedDays }),
        reason: why, actorUserId: actor.userId, createdAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'membership.frozen', entityType: 'membership', entityId: id,
        before: { lifecycle: row.lifecycle, endDate: row.endDate }, after: { freezeId, startDate: today, endDate: addDaysYmd(today, decision.days - 1), requestedDays }, reason: why });
      return { membershipId: id, membershipNo: row.membershipNo, status: 'frozen', endDate: addDaysYmd(today, decision.days - 1) };
    });
  }

  unfreeze(actor: Actor, id: string, reason: string): { membershipId: string; membershipNo: string; status: 'active'; appliedDays: number; endDate: string } {
    requirePermission(actor, 'memberships:update');
    this.runtime.assertModuleEnabled('memberships');
    const why = reason.trim();
    if (why.length < 3 || why.length > 300) throw new AppError('VALIDATION_ERROR', 'Provide a reactivation reason between 3 and 300 characters.');
    return this.runtime.db.tx((tx) => {
      const row = tx.select().from(memberships).where(eq(memberships.id, id)).get();
      if (!row) throw new AppError('NOT_FOUND', 'Membership was not found.');
      const freeze = tx.select().from(membershipFreezes).where(and(eq(membershipFreezes.membershipId, id), eq(membershipFreezes.status, 'active'))).get();
      if (!freeze) throw new AppError('STATE_CONFLICT', 'Membership does not have an active freeze.');
      if (row.lifecycle !== 'active') throw new AppError('STATE_CONFLICT', 'Only active memberships can be reactivated from a freeze.');
      const today = this.runtime.today(tx);
      const elapsedDays = compareYmd(today, freeze.startDate) >= 0 ? diffDaysYmd(freeze.startDate, today) + 1 : 0;
      const scheduledDays = freeze.endDate ? diffDaysYmd(freeze.startDate, freeze.endDate) + 1 : freeze.requestedDays;
      const appliedDays = Math.max(1, Math.min(freeze.requestedDays, scheduledDays, elapsedDays));
      const endDate = addDaysYmd(row.endDate, appliedDays);
      const now = this.runtime.nowIso();
      tx.update(memberships).set({ endDate, updatedBy: actor.userId, updatedAt: now }).where(eq(memberships.id, id)).run();
      tx.update(membershipFreezes).set({ status: 'ended', endDate: today, appliedDays, endedAt: now }).where(eq(membershipFreezes.id, freeze.id)).run();
      tx.insert(membershipEvents).values({ id: newId(), membershipId: id, memberId: row.memberId, eventType: 'unfrozen',
        beforeJson: JSON.stringify({ endDate: row.endDate, freezeEndDate: freeze.endDate }),
        afterJson: JSON.stringify({ endDate, appliedDays, freezeId: freeze.id }), reason: why, actorUserId: actor.userId, createdAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'membership.unfrozen', entityType: 'membership', entityId: id,
        before: { endDate: row.endDate, freezeId: freeze.id }, after: { endDate, appliedDays }, reason: why });
      return { membershipId: id, membershipNo: row.membershipNo, status: 'active', appliedDays, endDate };
    });
  }

  cancel(actor: Actor, id: string, reason: string): { membershipId: string; membershipNo: string; status: 'cancelled' } {
    requirePermission(actor, 'memberships:update');
    this.runtime.assertModuleEnabled('memberships');
    const why = reason.trim();
    if (why.length < 3 || why.length > 300) throw new AppError('VALIDATION_ERROR', 'Provide a cancellation reason between 3 and 300 characters.');
    return this.runtime.db.tx((tx) => {
      const row = tx.select().from(memberships).where(eq(memberships.id, id)).get();
      if (!row) throw new AppError('NOT_FOUND', 'Membership was not found.');
      if (row.lifecycle !== 'active' && row.lifecycle !== 'suspended') {
        throw new AppError('STATE_CONFLICT', 'Only an active or suspended membership can be cancelled.');
      }
      const now = this.runtime.nowIso();
      const activeFreeze = tx.select().from(membershipFreezes).where(and(eq(membershipFreezes.membershipId, id), eq(membershipFreezes.status, 'active'))).get();
      if (activeFreeze) tx.update(membershipFreezes).set({ status: 'cancelled', endDate: this.runtime.today(tx), appliedDays: 0, endedAt: now }).where(eq(membershipFreezes.id, activeFreeze.id)).run();
      tx.update(memberships).set({ lifecycle: 'cancelled', cancelledAt: now, cancelledBy: actor.userId,
        cancellationReason: why, updatedBy: actor.userId, updatedAt: now }).where(eq(memberships.id, id)).run();
      tx.insert(membershipEvents).values({ id: newId(), membershipId: id, memberId: row.memberId, eventType: 'cancelled',
        beforeJson: JSON.stringify({ lifecycle: row.lifecycle, endDate: row.endDate, activeFreezeId: activeFreeze?.id ?? null }),
        afterJson: JSON.stringify({ lifecycle: 'cancelled', endDate: row.endDate, freezeCancelled: Boolean(activeFreeze) }),
        reason: why, actorUserId: actor.userId, createdAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'membership.cancelled', entityType: 'membership', entityId: id,
        before: { lifecycle: row.lifecycle, membershipNo: row.membershipNo },
        after: { lifecycle: 'cancelled', membershipNo: row.membershipNo }, reason: why });
      return { membershipId: id, membershipNo: row.membershipNo, status: 'cancelled' as const };
    });
  }

  reissueQr(actor: Actor, _id: string): { membershipId: string; membershipNo: string; qrPayload: string } {
    requirePermission(actor, 'memberships:update'); this.runtime.assertModuleEnabled('memberships');
    throw new AppError('BUSINESS_RULE_VIOLATION', 'QR generation is disabled; use the customer-supplied barcode instead.');
  }

  reissueBarcode(actor: Actor, _id: string): { membershipId: string; membershipNo: string; barcodeId: string; barcodeValue: string } {
    requirePermission(actor, 'memberships:update'); this.runtime.assertModuleEnabled('memberships');
    throw new AppError('BUSINESS_RULE_VIOLATION', 'Barcode generation is disabled; scan the barcode supplied by the customer.');
  }

  cancelBarcode(actor: Actor, id: string, reason: string): { barcodeId: string; status: 'cancelled' } {
    requirePermission(actor, 'memberships:update'); this.runtime.assertModuleEnabled('memberships');
    const why = reason.trim();
    if (why.length < 3 || why.length > 300) throw new AppError('VALIDATION_ERROR', 'Provide a cancellation reason between 3 and 300 characters.');
    return this.runtime.db.tx((tx) => {
      const row = tx.select().from(membershipBarcodes).where(and(eq(membershipBarcodes.id, id), eq(membershipBarcodes.status, 'active'))).get();
      if (!row) throw new AppError('STATE_CONFLICT', 'Only an active barcode can be cancelled.');
      const now = this.runtime.nowIso();
      tx.update(membershipBarcodes).set({ status: 'cancelled', cancelledAt: now, cancelledBy: actor.userId, cancellationReason: why }).where(eq(membershipBarcodes.id, id)).run();
      tx.insert(membershipBarcodeEvents).values({ id: newId(), barcodeId: id, membershipId: row.membershipId, eventType: 'cancelled', detail: why, actorUserId: actor.userId, createdAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'membership.barcode_cancelled', entityType: 'membership', entityId: row.membershipId,
        before: { barcodeId: id, status: 'active' }, after: { barcodeId: id, status: 'cancelled' }, reason: why });
      return { barcodeId: id, status: 'cancelled' as const };
    });
  }

  recordBarcodePrinted(actor: Actor, id: string): { barcodeId: string; printedAt: string } {
    requirePermission(actor, 'memberships:update'); this.runtime.assertModuleEnabled('memberships');
    return this.runtime.db.tx((tx) => {
      const row = tx.select().from(membershipBarcodes).where(eq(membershipBarcodes.id, id)).get();
      if (!row) throw new AppError('NOT_FOUND', 'Barcode record was not found.');
      const now = this.runtime.nowIso();
      tx.update(membershipBarcodes).set({ lastPrintedAt: now, lastPrintedBy: actor.userId }).where(eq(membershipBarcodes.id, id)).run();
      tx.insert(membershipBarcodeEvents).values({ id: newId(), barcodeId: id, membershipId: row.membershipId, eventType: 'printed', detail: 'Membership card printed or reprinted', actorUserId: actor.userId, createdAt: now }).run();
      this.runtime.audit(tx, actor, { action: 'membership.barcode_printed', entityType: 'membership', entityId: row.membershipId, after: { barcodeId: id, barcodeValue: row.barcodeValue } });
      return { barcodeId: id, printedAt: now };
    });
  }

  barcodeHistory(actor: Actor, id: string): Array<{ id: string; barcodeValue: string; status: 'active' | 'cancelled' | 'replaced'; issuedAt: string; cancelledAt: string | null; cancellationReason: string | null; events: Array<{ eventType: string; detail: string | null; createdAt: string }> }> {
    requirePermission(actor, 'memberships:view'); this.runtime.assertModuleEnabled('memberships');
    const membership = this.runtime.db.orm.select({ id: memberships.id }).from(memberships).where(eq(memberships.id, id)).get();
    if (!membership) throw new AppError('NOT_FOUND', 'Membership was not found.');
    const rows = this.runtime.db.orm.select().from(membershipBarcodes).where(eq(membershipBarcodes.membershipId, id)).orderBy(desc(membershipBarcodes.issuedAt)).all();
    return rows.map((row) => ({ id: row.id, barcodeValue: row.barcodeValue, status: row.status, issuedAt: row.issuedAt,
      cancelledAt: row.cancelledAt, cancellationReason: row.cancellationReason,
      events: this.runtime.db.orm.select({ eventType: membershipBarcodeEvents.eventType, detail: membershipBarcodeEvents.detail, createdAt: membershipBarcodeEvents.createdAt })
        .from(membershipBarcodeEvents).where(eq(membershipBarcodeEvents.barcodeId, row.id)).orderBy(desc(membershipBarcodeEvents.createdAt)).all() }));
  }
}
