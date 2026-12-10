import { CheckCircle2, Circle } from 'lucide-react';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';

export interface PasswordRuleState {
  key: 'length' | 'case' | 'digitSymbol' | 'match';
  ok: boolean;
  ar: string;
  en: string;
}

/** Client-side UX hint only; Main/Zod/AuthService remain the sole acceptance authority. */
export function evaluatePasswordRules(password: string, confirm?: string): PasswordRuleState[] {
  const rules: PasswordRuleState[] = [
    { key: 'length', ok: password.length >= 10, ar: '10 أحرف على الأقل', en: 'At least 10 characters' },
    {
      key: 'case',
      ok: /\p{Ll}/u.test(password) && /\p{Lu}/u.test(password),
      ar: 'حروف كبيرة وصغيرة',
      en: 'Upper & lower case letters',
    },
    {
      key: 'digitSymbol',
      ok: /\d/.test(password) && /[^\p{L}\p{N}\s]/u.test(password),
      ar: 'رقم ورمز خاص',
      en: 'Digit & symbol',
    },
  ];
  if (confirm !== undefined) {
    rules.push({
      key: 'match',
      ok: password.length > 0 && password === confirm,
      ar: 'تطابق التأكيد',
      en: 'Confirmation matches',
    });
  }
  return rules;
}

const SEGMENT_FILLS = [
  'bg-[var(--gym-surface-alt)]',
  'bg-[var(--gym-danger-solid)]',
  'bg-[var(--gym-warning-solid)]',
  'bg-[var(--gym-info-solid)]',
  'bg-[var(--gym-success-solid)]',
] as const;

export function PasswordStrengthBar({ password, confirm }: { password: string; confirm?: string }) {
  const { locale } = useI18n();
  const rules = evaluatePasswordRules(password, confirm);
  const structural = rules.filter((r) => r.key !== 'match');
  const score = password.length === 0 ? 0 : structural.filter((r) => r.ok).length + (password.length >= 14 && structural.every((r) => r.ok) ? 1 : 0);
  const label =
    score === 0
      ? locale === 'ar' ? 'مؤشر مبدئي — الفحص النهائي في النظام' : 'Preliminary hint — verified by Main'
      : score === 1
        ? locale === 'ar' ? 'ضعيفة' : 'Weak'
        : score === 2
          ? locale === 'ar' ? 'متوسطة' : 'Fair'
          : score === 3
            ? locale === 'ar' ? 'جيدة' : 'Good'
            : locale === 'ar' ? 'قوية البنية' : 'Strong structure';

  return (
    <div className="space-y-1.5" aria-hidden="true">
      <div className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((seg) => (
          <span
            key={seg}
            className={cn(
              'h-1.5 rounded-full transition-colors duration-(--gym-duration-fast)',
              seg <= score ? SEGMENT_FILLS[score] : 'bg-[var(--gym-border)]',
            )}
          />
        ))}
      </div>
      <div className="text-[11px] font-medium text-[var(--gym-text-muted)]">{label}</div>
    </div>
  );
}

export function PasswordChecklist({
  password,
  confirm,
  className,
}: {
  password: string;
  confirm?: string;
  className?: string;
}) {
  const { locale } = useI18n();
  const rules = evaluatePasswordRules(password, confirm);
  return (
    <ul className={cn('grid gap-2 sm:grid-cols-2 lg:grid-cols-4', className)} aria-label="Password checklist">
      {rules.map((r) => (
        <li
          key={r.key}
          className={cn(
            'flex items-center gap-2 rounded-[var(--gym-radius-input)] border px-2.5 py-1.5 text-xs transition-colors',
            r.ok
              ? 'border-[rgb(var(--gym-success-rgb)/0.3)] bg-[var(--gym-success-soft)] font-semibold text-[var(--gym-success)]'
              : 'border-[var(--gym-border)] bg-[var(--gym-surface)] text-[var(--gym-text-muted)]',
          )}
        >
          {r.ok ? <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" /> : <Circle aria-hidden="true" className="size-3.5 shrink-0" />}
          <span>{locale === 'ar' ? r.ar : r.en}</span>
        </li>
      ))}
    </ul>
  );
}
