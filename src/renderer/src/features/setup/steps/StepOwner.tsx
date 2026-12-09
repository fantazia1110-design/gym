import { useState } from 'react';
import { Alert, Button, Checkbox, Field, TextInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import type { WizardFormState } from '../wizard-form';

interface Props {
  form: WizardFormState;
  patch: (p: Partial<WizardFormState>) => void;
  errors: Record<string, string>;
  resuming: boolean;
}

export function StepOwner({ form, patch, errors, resuming }: Props) {
  const { t, locale } = useI18n();
  const [visible, setVisible] = useState(false);
  const checks = [
    { ok: form.password.length >= 10, ar: '10 أحرف على الأقل', en: 'At least 10 characters' },
    { ok: /\p{Ll}/u.test(form.password) && /\p{Lu}/u.test(form.password), ar: 'حروف كبيرة وصغيرة', en: 'Upper & lower case letters' },
    { ok: /\d/.test(form.password) && /[^\p{L}\p{N}\s]/u.test(form.password), ar: 'رقم ورمز خاص', en: 'Digit & symbol' },
    { ok: form.password.length > 0 && form.password === form.passwordConfirm, ar: 'تطابق التأكيد', en: 'Confirmation matches' },
  ];

  return (
    <div className="space-y-5">
      {resuming ? <Alert tone="warning" title={t('setup.resumeNotice')} /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t('setup.username')} htmlFor="owner-username" required error={errors['username']}>
          <TextInput
            id="owner-username"
            dir="ltr"
            autoComplete="username"
            value={form.username}
            disabled={resuming}
            onChange={(e) => patch({ username: e.target.value })}
            aria-invalid={Boolean(errors['username'])}
          />
        </Field>
        <Field label={t('setup.displayName')} htmlFor="owner-display" required error={errors['displayName']}>
          <TextInput id="owner-display" autoComplete="name" value={form.displayName} disabled={resuming} onChange={(e) => patch({ displayName: e.target.value })} aria-invalid={Boolean(errors['displayName'])} />
        </Field>
        <Field label={t('setup.phone')} htmlFor="owner-phone" error={errors['phone']}>
          <TextInput id="owner-phone" dir="ltr" inputMode="tel" value={form.ownerPhone} disabled={resuming} onChange={(e) => patch({ ownerPhone: e.target.value })} />
        </Field>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t('setup.password')} htmlFor="owner-password" required error={errors['password']}>
          <div className="flex gap-2">
            <TextInput
              id="owner-password"
              dir="ltr"
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => patch({ password: e.target.value })}
              aria-invalid={Boolean(errors['password'])}
            />
            <Button type="button" variant="outline" size="sm" className="self-center" aria-pressed={visible} onClick={() => setVisible((v) => !v)}>
              {visible ? t('setup.hidePassword') : t('setup.showPassword')}
            </Button>
          </div>
        </Field>
        <Field
          label={t('setup.passwordConfirm')}
          htmlFor="owner-password-confirm"
          required
          error={errors['passwordConfirm'] === 'PASSWORD_MISMATCH' ? t('setup.passwordMismatch') : errors['passwordConfirm']}
        >
          <TextInput
            id="owner-password-confirm"
            dir="ltr"
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            value={form.passwordConfirm}
            onChange={(e) => patch({ passwordConfirm: e.target.value })}
            aria-invalid={Boolean(errors['passwordConfirm'])}
          />
        </Field>
      </div>

      <ul className="grid gap-2 rounded-[var(--gym-radius-card)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3 text-xs sm:grid-cols-2" aria-label="Password checklist">
        {checks.map((c) => (
          <li key={c.en} className={c.ok ? 'font-semibold text-[var(--gym-success)]' : 'text-[var(--gym-text-muted)]'}>
            {c.ok ? '✓ ' : '○ '}{locale === 'ar' ? c.ar : c.en}
          </li>
        ))}
      </ul>

      <Alert tone="info" title={t('setup.recoveryTitle')}>
        <p>{t('setup.recoveryBody')}</p>
      </Alert>
      <Checkbox
        id="recovery-ack"
        label={t('setup.recoveryAck')}
        checked={form.recoveryKeySaved}
        onChange={(e) => patch({ recoveryKeySaved: e.target.checked })}
      />
      {errors['recoveryKeySaved'] ? <p role="alert" className="text-xs font-medium text-[var(--gym-danger)]">{t('setup.recoveryAck')}</p> : null}
    </div>
  );
}
