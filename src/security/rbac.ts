import { AppError } from '../shared/errors';
import { PERMISSION_SET } from '../shared/permissions';

export type ActorSource = 'ui' | 'import' | 'system' | 'backup' | 'restore' | 'recovery' | 'scheduler' | 'test';

export interface Actor {
  userId: string | null;
  username: string;
  displayName: string;
  roleId: string | null;
  roleKey: string | null;
  permissions: ReadonlySet<string>;
  sessionId: string | null;
  source: ActorSource;
}

export const SYSTEM_ACTOR: Actor = {
  userId: null,
  username: 'system',
  displayName: 'System',
  roleId: null,
  roleKey: 'system',
  permissions: PERMISSION_SET,
  sessionId: null,
  source: 'system',
};

export function computeEffectivePermissions(
  rolePermissions: Iterable<string>,
  overrides: ReadonlyArray<{ permissionKey: string; effect: 'allow' | 'deny' }>,
): Set<string> {
  const result = new Set<string>();
  for (const key of rolePermissions) if (PERMISSION_SET.has(key)) result.add(key);
  for (const o of overrides) {
    if (o.effect === 'allow') result.add(o.permissionKey);
  }
  // Explicit deny always wins over role grants and individual allows.
  for (const o of overrides) {
    if (o.effect === 'deny') result.delete(o.permissionKey);
  }
  return result;
}

export function hasPermission(actor: Actor | null | undefined, permission: string): boolean {
  if (!actor) return false;
  if (actor.roleKey === 'owner' && actor.userId) return true;
  return actor.permissions.has(permission);
}

export function requireActor(actor: Actor | null | undefined): Actor {
  if (actor?.roleKey === 'system' && actor.source !== 'ui') return actor;
  if (!actor || !actor.userId) {
    throw new AppError('UNAUTHENTICATED', 'Sign in is required to perform this action.', { messageKey: 'errors.unauthenticated' });
  }
  return actor;
}

export function requirePermission(actor: Actor | null | undefined, permission: string | readonly string[]): Actor {
  const a = requireActor(actor);
  if (a.roleKey === 'system') return a;
  const required = Array.isArray(permission) ? permission : [permission];
  const missing = required.filter((p) => !hasPermission(a, p));
  if (missing.length > 0) {
    throw new AppError('FORBIDDEN', `Permission denied: ${missing.join(', ')}`, { messageKey: 'errors.forbidden' });
  }
  return a;
}

export function requireAnyPermission(actor: Actor | null | undefined, permissions: readonly string[]): Actor {
  const a = requireActor(actor);
  if (a.roleKey === 'system' || permissions.some((p) => hasPermission(a, p))) return a;
  throw new AppError('FORBIDDEN', `Permission denied: requires one of ${permissions.join(', ')}`, { messageKey: 'errors.forbidden' });
}

export function filterPermitted<T extends { requiredPermission?: string | null }>(actor: Actor, items: readonly T[]): T[] {
  return items.filter((item) => !item.requiredPermission || hasPermission(actor, item.requiredPermission));
}
