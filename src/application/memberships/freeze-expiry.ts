import { and, eq, isNull, lt, or } from 'drizzle-orm';
import type { ServiceRuntime } from '../context';
import type { Tx } from '../../db/client';
import { membershipEvents, membershipFreezes, memberships } from '../../db/schema';
import type { Actor } from '../../security/rbac';
import { addDaysYmd, compareYmd, diffDaysYmd } from '../../domain/dates/gym-date';
import { newId } from '../../shared/ids';

/** End elapsed freezes atomically. Called by the background scheduler and before membership/attendance reads. */
export function expireDueMembershipFreezes(runtime: ServiceRuntime, tx: Tx, actor: Actor, today: string): number {
  const active = tx.select().from(membershipFreezes).where(and(
    eq(membershipFreezes.status, 'active'),
    or(lt(membershipFreezes.endDate, today), isNull(membershipFreezes.endDate)),
  )).all();
  let expiredCount = 0;
  for (const freeze of active) {
    const scheduledEnd = freeze.endDate ?? addDaysYmd(freeze.startDate, freeze.requestedDays - 1);
    if (compareYmd(scheduledEnd, today) >= 0) continue;
    const membership = tx.select().from(memberships).where(eq(memberships.id, freeze.membershipId)).get();
    if (!membership) continue;
    const appliedDays = Math.max(0, Math.min(freeze.requestedDays, diffDaysYmd(freeze.startDate, scheduledEnd) + 1));
    const now = runtime.nowIso();
    const extendsTerm = membership.lifecycle === 'active' && appliedDays > 0;
    const endDate = extendsTerm ? addDaysYmd(membership.endDate, appliedDays) : membership.endDate;
    if (extendsTerm) {
      tx.update(memberships).set({ endDate, updatedBy: actor.userId, updatedAt: now }).where(eq(memberships.id, membership.id)).run();
    }
    tx.update(membershipFreezes).set({ status: 'ended', appliedDays: extendsTerm ? appliedDays : 0, endedAt: now })
      .where(and(eq(membershipFreezes.id, freeze.id), eq(membershipFreezes.status, 'active'))).run();
    tx.insert(membershipEvents).values({ id: newId(), membershipId: membership.id, memberId: membership.memberId, eventType: 'unfrozen',
      beforeJson: JSON.stringify({ lifecycle: membership.lifecycle, endDate: membership.endDate, freezeId: freeze.id }),
      afterJson: JSON.stringify({ lifecycle: membership.lifecycle, endDate, appliedDays: extendsTerm ? appliedDays : 0, scheduledEnd, automatic: true }),
      reason: 'Scheduled freeze period elapsed.', actorUserId: actor.userId, createdAt: now }).run();
    runtime.audit(tx, actor, { action: 'membership.freeze_expired', entityType: 'membership', entityId: membership.id,
      before: { endDate: membership.endDate, freezeId: freeze.id },
      after: { endDate, appliedDays: extendsTerm ? appliedDays : 0, scheduledEnd, automatic: true },
      reason: 'Scheduled freeze period elapsed.' });
    expiredCount += 1;
  }
  return expiredCount;
}
