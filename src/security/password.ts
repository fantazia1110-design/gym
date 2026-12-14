import { type Options, hash, parseOptions, verify } from '@node-rs/argon2';
import { ARGON2_POLICY } from '../shared/constants';
import { AppError, type FieldIssue } from '../shared/errors';

// @node-rs/argon2 declares Algorithm/Version as ambient const enums (Argon2id = 2, V0x13 = 1),
// which TS isolatedModules forbids accessing by name; bind through the library's own Options types.
const ALG_ARGON2ID = 2 as NonNullable<Options['algorithm']>;
const VERSION_0X13 = 1 as NonNullable<Options['version']>;

export interface PasswordPolicyInput {
  minLength?: number;
  username?: string;
  displayName?: string;
  gymName?: string;
}

export function validatePasswordStrength(password: string, policy: PasswordPolicyInput = {}): FieldIssue[] {
  const issues: FieldIssue[] = [];
  // Keep password setup simple: one length rule, no forced character classes or symbols.
  const min = Math.max(8, policy.minLength ?? 8);
  if (password.length < min) {
    issues.push({ path: 'password', message: `Password must be at least ${min} characters long.` });
  }
  if (password.length > 128) {
    issues.push({ path: 'password', message: 'Password must not exceed 128 characters.' });
  }
  return issues;
}

export function assertStrongPassword(password: string, policy: PasswordPolicyInput = {}): void {
  const fields = validatePasswordStrength(password, policy);
  if (fields.length > 0) {
    throw new AppError('WEAK_PASSWORD', fields[0]!.message, { messageKey: 'errors.weakPassword', fields });
  }
}

function currentArgonOptions(): Options {
  return {
    algorithm: ALG_ARGON2ID,
    version: VERSION_0X13,
    memoryCost: ARGON2_POLICY.memoryCost,
    timeCost: ARGON2_POLICY.timeCost,
    parallelism: ARGON2_POLICY.parallelism,
    outputLen: ARGON2_POLICY.outputLen,
  };
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, currentArgonOptions());
}

export async function verifyPassword(encodedHash: string, password: string): Promise<boolean> {
  if (!encodedHash.startsWith('$argon2')) return false;
  try {
    return await verify(encodedHash, password);
  } catch {
    return false;
  }
}

export function passwordNeedsRehash(encodedHash: string): boolean {
  if (!encodedHash.startsWith('$argon2id$')) return true;
  try {
    const parsed = parseOptions(encodedHash);
    return (
      parsed.algorithm !== ALG_ARGON2ID ||
      parsed.version !== VERSION_0X13 ||
      parsed.memoryCost < ARGON2_POLICY.memoryCost ||
      parsed.timeCost < ARGON2_POLICY.timeCost ||
      parsed.parallelism !== ARGON2_POLICY.parallelism ||
      parsed.outputLen < ARGON2_POLICY.outputLen ||
      parsed.saltLen < 16
    );
  } catch {
    return true;
  }
}
