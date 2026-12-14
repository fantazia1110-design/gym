import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { businessRuleHistory, businessRules } from '../db/schema';
import { AppError, type FieldIssue } from '../shared/errors';
import { newId } from '../shared/ids';
import { BUSINESS_RULES, BUSINESS_RULE_LIST, type BusinessRuleKey } from '../shared/settings/policies';
import { canonicalJson } from '../security/canonical-json';
import { requirePermission, type Actor } from '../security/rbac';
import { ServiceRuntime, type RuleValue } from './context';

export interface BusinessRuleView<K extends BusinessRuleKey = BusinessRuleKey> {
  key: K;
  module: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  requiredPermission: string;
  defaultValue: RuleValue<K>;
  currentValue: RuleValue<K>;
  isDefault: boolean;
  version: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface RuleMutationOptions {
  reason: string;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export interface RuleMutationResult<K extends BusinessRuleKey> {
  view: BusinessRuleView<K>;
  changed: boolean;
}

export class BusinessRulesService {
  constructor(private readonly runtime: ServiceRuntime) {}

  private get db() {
    return this.runtime.db;
  }

  list(actor: Actor): BusinessRuleView[] {
    requirePermission(actor, 'control:view');
    return BUSINESS_RULE_LIST.map((def) => this.view(def.key as BusinessRuleKey));
  }

  get<K extends BusinessRuleKey>(actor: Actor, key: K): BusinessRuleView<K> {
    requirePermission(actor, 'control:view');
    return this.view(key);
  }

  history(actor: Actor, key: BusinessRuleKey) {
    requirePermission(actor, 'control:view');
    this.definition(key);
    return this.db.orm
      .select()
      .from(businessRuleHistory)
      .where(eq(businessRuleHistory.ruleKey, key))
      .orderBy(desc(businessRuleHistory.version))
      .all()
      .map((r) => ({
        ...r,
        before: r.beforeJson ? (JSON.parse(r.beforeJson) as unknown) : null,
        after: JSON.parse(r.afterJson) as unknown,
      }));
  }

  update<K extends BusinessRuleKey>(
    actor: Actor,
    key: K,
    patch: Partial<RuleValue<K>>,
    options: RuleMutationOptions,
  ): RuleMutationResult<K> {
    const def = this.definition(key);
    requirePermission(actor, def.requiredPermission);
    const reason = assertReason(options.reason);

    return this.db.tx((tx) =>
      this.runtime.idempotent(
        tx,
        actor,
        { operation: 'business_rules.update', key: options.idempotencyKey, entityType: 'business_rule', payload: { key, patch, reason, expectedVersion: options.expectedVersion } },
        () => this.applyValue(tx, actor, key, patch, reason, options.expectedVersion),
      ),
    );
  }

  reset<K extends BusinessRuleKey>(
    actor: Actor,
    key: K,
    options: RuleMutationOptions,
  ): RuleMutationResult<K> {
    const def = this.definition(key);
    requirePermission(actor, def.requiredPermission);
    const reason = assertReason(options.reason);
    const target = structuredClone(def.defaultValue) as RuleValue<K>;
    return this.db.tx((tx) =>
      this.runtime.idempotent(
        tx,
        actor,
        { operation: 'business_rules.reset', key: options.idempotencyKey, entityType: 'business_rule', payload: { key, reason, expectedVersion: options.expectedVersion } },
        () => this.applyValue(tx, actor, key, target, reason, options.expectedVersion),
      ),
    );
  }

  /** Composable variant for callers already inside GymDatabase.tx (e.g. first-run bootstrap). */
  applyValueInTx<K extends BusinessRuleKey>(
    tx: Parameters<Parameters<ServiceRuntime['db']['tx']>[0]>[0],
    actor: Actor,
    key: K,
    patch: Partial<RuleValue<K>>,
    options: RuleMutationOptions,
  ) {
    const def = this.definition(key);
    requirePermission(actor, def.requiredPermission);
    const reason = assertReason(options.reason);
    return this.applyValue(tx, actor, key, patch, reason, options.expectedVersion).value;
  }

  private applyValue<K extends BusinessRuleKey>(
    tx: Parameters<Parameters<ServiceRuntime['db']['tx']>[0]>[0],
    actor: Actor,
    key: K,
    patch: Partial<RuleValue<K>>,
    reason: string,
    expectedVersion?: number,
  ) {
    const def = this.definition(key);
    const before = this.view(key, tx);
    if (expectedVersion !== undefined && before.version !== expectedVersion) {
      throw new AppError(
        'STATE_CONFLICT',
        `Rule '${key}' was modified (expected v${expectedVersion}, current v${before.version}). Reload before saving.`,
        { messageKey: 'errors.versionConflict' },
      );
    }
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new AppError('VALIDATION_ERROR', 'Rule value must be an object.');
    }
    const allowedKeys = new Set(Object.keys((def.schema as z.ZodObject<z.ZodRawShape>).shape));
    const unknown = Object.keys(patch as Record<string, unknown>).filter((k) => !allowedKeys.has(k));
    if (unknown.length > 0) {
      throw new AppError('VALIDATION_ERROR', `Unknown field(s) for rule '${key}': ${unknown.join(', ')}`, {
        fields: unknown.map((k) => ({ path: k, message: 'Unknown rule field' })),
      });
    }
    const merged = { ...(before.currentValue as Record<string, unknown>), ...(patch as Record<string, unknown>) };
    const parsed = def.schema.safeParse(merged);
    if (!parsed.success) {
      const fields: FieldIssue[] = parsed.error.issues.map((i: z.ZodIssue) => ({
        path: i.path.map(String).join('.'),
        message: i.message,
        code: i.code,
      }));
      throw new AppError('VALIDATION_ERROR', `Invalid value for '${key}': ${fields[0]?.message ?? 'validation failed'}`, { fields });
    }
    const next = parsed.data as RuleValue<K>;
    validateCrossField(key, next);

    const beforeJson = canonicalJson(before.currentValue);
    const afterJson = canonicalJson(next);
    if (beforeJson === afterJson) {
      return { value: { view: before, changed: false }, entityId: key };
    }
    const version = before.version + 1;
    const now = this.runtime.nowIso();
    tx.update(businessRules)
      .set({ valueJson: JSON.stringify(next), version, updatedBy: actor.userId, updatedAt: now })
      .where(eq(businessRules.key, key))
      .run();
    tx.insert(businessRuleHistory)
      .values({
        id: newId(),
        ruleKey: key,
        version,
        beforeJson,
        afterJson,
        reason,
        changedBy: actor.userId,
        createdAt: now,
      })
      .run();
    this.runtime.audit(tx, actor, {
      action: 'business_rules.update',
      entityType: 'business_rule',
      entityId: key,
      summaryAr: `تعديل قاعدة ${def.nameAr} إلى الإصدار ${version}`,
      summaryEn: `Updated rule ${def.nameEn} to v${version}`,
      before: { version: before.version, value: before.currentValue },
      after: { version, value: next },
      reason,
    });
    return { value: { view: this.view(key, tx), changed: true }, entityId: key };
  }

  private definition<K extends BusinessRuleKey>(key: K) {
    const def = BUSINESS_RULES[key];
    if (!def) throw new AppError('NOT_FOUND', `Unknown business rule: ${String(key)}`);
    return def;
  }

  private view<K extends BusinessRuleKey>(
    key: K,
    db: Pick<ServiceRuntime['db'], 'orm'> | Parameters<Parameters<ServiceRuntime['db']['tx']>[0]>[0] = this.db,
  ): BusinessRuleView<K> {
    const def = this.definition(key);
    const orm = 'orm' in db ? db.orm : db;
    const row = orm.select().from(businessRules).where(eq(businessRules.key, key)).get();
    const currentValue = this.runtime.rule(key, orm);
    const defaultValue = structuredClone(def.defaultValue) as RuleValue<K>;
    return {
      key,
      module: def.module,
      nameAr: def.nameAr,
      nameEn: def.nameEn,
      descriptionAr: def.descriptionAr,
      descriptionEn: def.descriptionEn,
      requiredPermission: def.requiredPermission,
      defaultValue,
      currentValue,
      isDefault: canonicalJson(currentValue) === canonicalJson(defaultValue),
      version: row?.version ?? 1,
      updatedBy: row?.updatedBy ?? null,
      updatedAt: row?.updatedAt ?? '',
    };
  }
}

function assertReason(reason: string): string {
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  if (trimmed.length < 5 || trimmed.length > 500) {
    throw new AppError('VALIDATION_ERROR', 'A documented reason between 5 and 500 characters is required to change a business rule.', {
      messageKey: 'errors.reasonRequired',
      fields: [{ path: 'reason', message: 'Reason must be 5..500 characters' }],
    });
  }
  return trimmed;
}

function validateCrossField(key: BusinessRuleKey, value: unknown): void {
  if (key === 'membership.freeze') {
    const v = value as RuleValue<'membership.freeze'>;
    const fields: FieldIssue[] = [];
    if (v.minDays > v.maxDaysPerFreeze) {
      fields.push({ path: 'maxDaysPerFreeze', message: 'Maximum days per freeze must be at least the minimum freeze duration.' });
    }
    if (v.maxDaysPerFreeze > v.maxDaysPerYear) {
      fields.push({ path: 'maxDaysPerYear', message: 'Yearly freeze cap must be at least the per-freeze maximum.' });
    }
    if (fields.length > 0) {
      throw new AppError('VALIDATION_ERROR', fields[0]!.message, { fields });
    }
  }
}

/** Ensures newest-first history matches ascending version order when auditing. */
export function sortHistoryAscending<T extends { version: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.version - b.version);
}
