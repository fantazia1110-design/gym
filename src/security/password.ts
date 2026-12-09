import { type Options, hash, parseOptions, verify } from '@node-rs/argon2';
import { ARGON2_POLICY } from '../shared/constants';
import { AppError, type FieldIssue } from '../shared/errors';
import { normalizeSearchText, normalizeUsername } from '../domain/text/normalize';

// @node-rs/argon2 declares Algorithm/Version as ambient const enums (Argon2id = 2, V0x13 = 1),
// which TS isolatedModules forbids accessing by name; bind through the library's own Options types.
const ALG_ARGON2ID = 2 as NonNullable<Options['algorithm']>;
const VERSION_0X13 = 1 as NonNullable<Options['version']>;

const COMMON_BASE_WORDS = [
  'password', 'passw0rd', 'qwerty', 'admin', 'administrator', 'letmein', 'welcome', 'iloveyou',
  'owner', 'reception', 'manager', 'secret', 'changeme',
];

function deobfuscateCommon(value: string): string {
  return value
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/4/g, 'a')
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[$5]/g, 's')
    .replace(/7/g, 't');
}

export interface PasswordPolicyInput {
  minLength?: number;
  username?: string;
  displayName?: string;
  gymName?: string;
}

export function validatePasswordStrength(password: string, policy: PasswordPolicyInput = {}): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const min = Math.max(8, policy.minLength ?? 10);
  const add = (message: string) => issues.push({ path: 'password', message });
  if (password.length < min) add(`Password must be at least ${min} characters long.`);
  if (password.length > 128) add('Password must not exceed 128 characters.');
  const hasLower = /\p{Ll}/u.test(password);
  const hasUpper = /\p{Lu}/u.test(password);
  const hasArabic = /[\u0621-\u064A]/.test(password);
  const hasDigit = /[0-9\u0660-\u0669]/.test(password);
  const hasSymbol = /[^\p{L}\p{N}\s]/u.test(password);
  if (!hasLower) add('Include at least one lowercase letter.');
  if (!hasUpper && !hasArabic) add('Include at least one uppercase letter or Arabic letter.');
  if (!hasDigit) add('Include at least one digit.');
  if (!hasSymbol) add('Include at least one symbol (for example !, @, #, %).');
  if (/\s/.test(password)) add('Password must not contain whitespace.');

  const lower = password.toLowerCase();
  const deobfuscated = deobfuscateCommon(password);
  const rawLetters = lower.replace(/[^a-z]/g, '');
  const deobLetters = deobfuscated.replace(/[^a-z]/g, '');
  const suffixOnly = (candidate: string, word: string) =>
    candidate.startsWith(word) && /^[0-9!@#$%^&*._-]{0,8}$/.test(candidate.slice(word.length));
  if (
    ['12345678', '123456789', '1234567890', '12345678910', 'aa123456'].includes(lower.replace(/[^a-z0-9]/g, '')) ||
    ['password', 'p@ssw0rd', 'passw0rd', 'qwerty', 'letmein', 'iloveyou'].includes(lower.replace(/^[^a-z@]+|[^a-z0-9@]+$/g, '')) ||
    COMMON_BASE_WORDS.some(
      (w) =>
        rawLetters === w || rawLetters === `${w}gym` ||
        deobLetters === w || deobLetters === `${w}gym` ||
        suffixOnly(lower, w) || suffixOnly(deobfuscated, w),
    )
  ) {
    add('This password is built from a common word and predictable digits/symbols.');
  }
  if (/^(.)\1{5,}$/.test(password) || /(?:012345|123456|234567|345678|456789|abcdef|qwerty)/i.test(password)) {
    add('Avoid sequential or repeated character patterns.');
  }

  const contextual = [
    policy.username && normalizeUsername(policy.username),
    policy.displayName && normalizeSearchText(policy.displayName),
    policy.gymName && normalizeSearchText(policy.gymName),
  ];
  const normalizedPass = normalizeSearchText(password);
  for (const part of contextual) {
    if (part && part.length >= 3) {
      const tokens = part.split(/\s+/).filter((t) => t.length >= 4);
      if (normalizedPass.includes(part) || tokens.some((t) => normalizedPass.includes(t))) {
        add('Password must not contain your username, name, or gym name.');
        break;
      }
    }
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
