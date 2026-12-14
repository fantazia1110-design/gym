import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { DbOrTx, GymDatabase, Tx } from '../db/client';
import { businessRules, gymProfile, moduleControls } from '../db/schema';
import { DEFAULT_TIMEZONE } from '../shared/constants';
import { AppError } from '../shared/errors';
import { MODULE_MAP, type ModuleKey } from '../shared/modules';
import { BUSINESS_RULES, type BusinessRuleKey } from '../shared/settings/policies';
import { todayInTimezone } from '../domain/dates/gym-date';
import { writeAudit, type AuditEntryInput } from '../security/audit';
import { runIdempotent, type IdempotentExecution, type IdempotentOptions } from '../security/idempotency';
import type { Actor } from '../security/rbac';
import { nextNumber } from '../security/sequences';
import { SearchIndexer } from './search-indexer';

export interface RuntimeOptions {
  now?: () => Date;
}

export type RuleValue<K extends BusinessRuleKey> = z.infer<(typeof BUSINESS_RULES)[K]['schema']>;

export class ServiceRuntime {
  readonly search: SearchIndexer;
  private cachedTimezone: { value: string; atMs: number } | undefined;
  private readonly nowFn: () => Date;

  constructor(readonly db: GymDatabase, options: RuntimeOptions = {}) {
    this.nowFn = options.now ?? (() => new Date());
    this.search = new SearchIndexer(() => this.db.raw);
    db.onReopen(() => {
      this.cachedTimezone = undefined;
    });
  }

  nowDate(): Date {
    return this.nowFn();
  }

  nowIso(): string {
    return this.nowFn().toISOString();
  }

  timezone(db: DbOrTx = this.db.orm): string {
    if (this.cachedTimezone && Date.now() - this.cachedTimezone.atMs < 15_000) return this.cachedTimezone.value;
    const row = db.select({ tz: gymProfile.timezone }).from(gymProfile).where(eq(gymProfile.id, 'main')).get();
    const tz = row?.tz || DEFAULT_TIMEZONE;
    this.cachedTimezone = { value: tz, atMs: Date.now() };
    return tz;
  }

  invalidateTimezoneCache(): void {
    this.cachedTimezone = undefined;
  }

  today(db: DbOrTx = this.db.orm): string {
    return todayInTimezone(this.timezone(db), this.nowDate());
  }

  rule<K extends BusinessRuleKey>(key: K, db: DbOrTx = this.db.orm): RuleValue<K> {
    const def = BUSINESS_RULES[key];
    const row = db.select({ valueJson: businessRules.valueJson }).from(businessRules).where(eq(businessRules.key, key)).get();
    if (!row) return structuredClone(def.defaultValue) as RuleValue<K>;
    try {
      return def.schema.parse(JSON.parse(row.valueJson)) as RuleValue<K>;
    } catch (error) {
      throw new AppError('INTEGRITY_ERROR', `Stored business rule '${key}' is invalid; review it in Control Center.`, { cause: error });
    }
  }

  assertModuleEnabled(key: ModuleKey, db: DbOrTx = this.db.orm): void {
    const def = MODULE_MAP.get(key);
    if (!def || def.core) return;
    const row = db.select({ enabled: moduleControls.enabled }).from(moduleControls).where(eq(moduleControls.moduleKey, key)).get();
    if (row && !row.enabled) {
      throw new AppError('MODULE_DISABLED', `Module '${key}' is disabled by Control Center.`, { messageKey: 'errors.moduleDisabled' });
    }
  }

  audit(tx: Tx, actor: Actor, entry: Omit<AuditEntryInput, 'actor' | 'nowIso'> & { nowIso?: string }): string {
    return writeAudit(tx, { ...entry, actor, nowIso: entry.nowIso ?? this.nowIso() });
  }

  idempotent<TPayload, TResult>(
    tx: Tx,
    actor: Actor,
    options: Omit<IdempotentOptions<TPayload>, 'actorUserId' | 'nowIso'>,
    execute: (effectiveKey: string) => IdempotentExecution<TResult> | TResult,
  ): TResult {
    return runIdempotent(
      tx,
      { ...options, actorUserId: actor.userId, nowIso: this.nowIso() },
      execute,
    );
  }

  nextNumber(tx: Tx, name: string): string {
    return nextNumber(tx, name, this.nowIso());
  }
}

export { z };
