import { AppError } from '../../shared/errors';
import { sha256Hex } from '../../security/canonical-json';

export interface BackoffInput {
  attempt: number; // 1-based failed attempt count
  baseSeconds?: number;
  maxSeconds?: number;
  jitterRatio?: number;
  seed?: string;
}

export function computeRetryDelaySeconds(input: BackoffInput): number {
  const attempt = Math.max(1, Math.trunc(input.attempt));
  const base = Math.max(5, input.baseSeconds ?? 60);
  const cap = Math.max(base, input.maxSeconds ?? 3600);
  const exp = Math.min(cap, base * 2 ** Math.min(attempt - 1, 10));
  const jitterRatio = Math.min(0.5, Math.max(0, input.jitterRatio ?? 0.2));
  if (!input.seed || jitterRatio === 0) return Math.round(exp);
  const hash = sha256Hex(`${input.seed}:${attempt}`);
  const unit = parseInt(hash.slice(0, 8), 16) / 0xffffffff; // [0,1]
  const factor = 1 - jitterRatio + unit * jitterRatio * 2;
  return Math.max(5, Math.round(exp * factor));
}

export function isRetryableWhatsAppStatus(httpStatus: number | null, providerCode?: string | null): boolean {
  if (httpStatus === null) return true; // network/DNS/timeout
  if (httpStatus === 408 || httpStatus === 409 || httpStatus === 425 || httpStatus === 429) return true;
  if (httpStatus >= 500) return true;
  // Meta transient error codes (subcodes/codes commonly returned as strings).
  if (providerCode && ['1', '2', '4', '80007', '130429', '131048', '131056'].includes(providerCode)) return true;
  return false;
}

const PLACEHOLDER_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;
const ALLOWED_PLACEHOLDERS = new Set([
  'member_name', 'member_no', 'gym_name', 'gym_phone', 'end_date', 'start_date', 'plan_name',
  'amount', 'remaining', 'receipt_no', 'trainer_name', 'session_date', 'session_time', 'class_name', 'due_date', 'custom_text',
]);

export function validateMessageTemplate(template: string): string[] {
  const unknown: string[] = [];
  for (const m of template.matchAll(PLACEHOLDER_RE)) {
    const key = m[1]!.toLowerCase();
    if (!ALLOWED_PLACEHOLDERS.has(key)) unknown.push(key);
  }
  return [...new Set(unknown)];
}

export function renderMessageTemplate(template: string, vars: Record<string, string | number | null | undefined>): string {
  const unknown = validateMessageTemplate(template);
  if (unknown.length > 0) {
    throw new AppError('VALIDATION_ERROR', `Unknown template placeholder(s): ${unknown.join(', ')}`);
  }
  const rendered = template.replace(PLACEHOLDER_RE, (_all, rawKey: string) => {
    const key = rawKey.toLowerCase();
    const v = vars[key];
    return v === null || v === undefined ? '' : String(v).replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  });
  const out = rendered.replace(/[ \t]{2,}/g, ' ').trim();
  if (!out) throw new AppError('VALIDATION_ERROR', 'Rendered message body cannot be empty.');
  return out.slice(0, 4000);
}

export function buildMessageDedupeKey(parts: {
  channel: 'whatsapp';
  recipientPhoneE164: string;
  templateKey: string;
  referenceType?: string | null;
  referenceId?: string | null;
  windowKey?: string | null;
}): string {
  const raw = [
    parts.channel,
    parts.recipientPhoneE164,
    parts.templateKey,
    parts.referenceType ?? '-',
    parts.referenceId ?? '-',
    parts.windowKey ?? '-',
  ].join('|');
  return `wa-${sha256Hex(raw).slice(0, 40)}`;
}
