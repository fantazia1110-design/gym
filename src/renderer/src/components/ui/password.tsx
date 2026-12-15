import { CheckCircle2, Circle } from 'lucide-react';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';

export interface PasswordRuleState {
  key: 'length' | 'match';
  ok: boolean;
  ar: string;
  en: string;
}

/** A short, user-friendly checklist. Security validation in Main remains authoritative. */
export function evaluatePasswordRules(password: string, confirm?: string): PasswordRuleState[] {
  const rules: PasswordRuleState[] = [
    { key: 'length', ok: password.length >= 8, ar: '8 أحرف على الأقل', en: 'At least 8 characters' },
  ];
  if (confirm !== undefined) {
    rules.push({
      key: 'match',
      ok: password.length > 0 && password === confirm,
      ar: 'تأكيد كلمة المرور مطابق',
      en: 'Confirmation matches',
    });
  }
  return rules;
}

export function PasswordStrengthBar({ password }: { password: string; confirm?: string }) {
  const { t } = useI18n();
  const longEnough = password.length >= 8;
  return (
    <p className={cn('text-[0.8125rem] font-medium', longEnough ? 'text-[var(--gym-success)]' : 'text-[var(--gym-text-muted)]')} aria-live="polite">
      {t('setup.passwordSimpleHint')}
    </p>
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
    <ul className={cn('grid gap-2 sm:grid-cols-2', className)} aria-label={locale === 'ar' ? 'شروط كلمة المرور' : 'Password requirements'}>
      {rules.map((rule) => (
        <li
          key={rule.key}
          className={cn(
            'flex items-center gap-1.5 rounded-md px-2 py-1 text-[0.8125rem] transition-colors',
            rule.ok ? 'bg-[var(--gym-success-soft)] font-semibold text-[var(--gym-success)]' : 'text-[var(--gym-text-muted)]',
          )}
        >
          {rule.ok ? <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" /> : <Circle aria-hidden="true" className="size-3.5 shrink-0" />}
          <span>{locale === 'ar' ? rule.ar : rule.en}</span>
        </li>
      ))}
    </ul>
  );
}
