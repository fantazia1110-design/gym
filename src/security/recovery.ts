import crypto from 'node:crypto';
import { LIMITS } from '../shared/constants';
import { hashPassword, verifyPassword } from './password';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford Base32 (no I, L, O, U)

export function generateRecoveryKey(): string {
  const bytes = crypto.randomBytes(LIMITS.recoveryKeyBytes);
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  const chars: string[] = [];
  // 128 bits -> 26 Base32 chars (130 bits, top 2 bits zeroed for canonical form).
  for (let i = 0; i < 26; i += 1) {
    chars.unshift(ALPHABET[Number(bits & 31n)]!);
    bits >>= 5n;
  }
  chars[0] = ALPHABET[Number(ALPHABET.indexOf(chars[0]!) & 3)]!;
  const raw = chars.join('');
  return `${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}-${raw.slice(20)}`;
}

export function normalizeRecoveryKey(input: string): string {
  const cleaned = input
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (cleaned.length !== 26 || !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(cleaned)) return '';
  return `${cleaned.slice(0, 5)}-${cleaned.slice(5, 10)}-${cleaned.slice(10, 15)}-${cleaned.slice(15, 20)}-${cleaned.slice(20)}`;
}

export async function hashRecoveryKey(key: string): Promise<string> {
  const norm = normalizeRecoveryKey(key);
  if (!norm) throw new Error('Invalid recovery key format');
  return hashPassword(`gym-owner-recovery:v1:${norm}`);
}

export async function verifyRecoveryKey(encodedHash: string | null | undefined, candidate: string): Promise<boolean> {
  if (!encodedHash) return false;
  const norm = normalizeRecoveryKey(candidate);
  if (!norm) return false;
  return verifyPassword(encodedHash, `gym-owner-recovery:v1:${norm}`);
}
