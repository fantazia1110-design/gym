import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  Alert,
  Button,
  Checkbox,
  Field,
  FormSection,
  PasswordChecklist,
  PasswordStrengthBar,
  TextInput,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import type { WizardFormState } from '../wizard-form';

interface Props {
  form: WizardFormState;
  patch: (p: Partial<WizardFormState>) => void;
  errors: Record<string, string>;
  resuming: boolean;
}

export function StepOwner({ form, patch, errors, resuming }: Props) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-5">
      {resuming ? <Alert tone="warning" title={t('setup.resumeNotice')} /> : null}

      <FormSection title={t('setup.ownerIdentitySection')} description={t('setup.ownerIdentityDesc')}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label={t('setup.username')} htmlFor="owner-username" required error={errors['username']}>
            <TextInput
              id="owner-username"
              dir="ltr"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="gym.owner"
              value={form.username}
              disabled={resuming}
              onChange={(e) => patch({ username: e.target.value })}
              aria-invalid={Boolean(errors['username'])}
            />
          </Field>
          <Field label={t('setup.displayName')} htmlFor="owner-display" required error={errors['displayName']}>
            <TextInput
              id="owner-display"
              autoComplete="name"
              value={form.displayName}
              disabled={resuming}
              onChange={(e) => patch({ displayName: e.target.value })}
              aria-invalid={Boolean(errors['displayName'])}
            />
          </Field>
          <Field label={t('setup.ownerPhone')} htmlFor="owner-phone" optionalBadge={t('common.optional')} error={errors['phone']}>
            <TextInput
              id="owner-phone"
              dir="ltr"
              inputMode="tel"
              value={form.ownerPhone}
              disabled={resuming}
              onChange={(e) => patch({ ownerPhone: e.target.value })}
              aria-invalid={Boolean(errors['phone'])}
            />
          </Field>
        </div>
      </FormSection>

      <FormSection
        title={t('setup.ownerPasswordSection')}
        description={t('setup.passwordHintMain')}
        className="border-t border-[var(--gym-border)] pt-4"
      >
        <div className="space-y-3">
          <div className="grid gap-3.5 sm:grid-cols-2">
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
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-stretch px-3"
                  aria-pressed={visible}
                  onClick={() => setVisible((v) => !v)}
                >
                  {visible ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
                  <span>{visible ? t('setup.hidePassword') : t('setup.showPassword')}</span>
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

          <PasswordStrengthBar password={form.password} confirm={form.passwordConfirm} />
          <PasswordChecklist password={form.password} confirm={form.passwordConfirm} />
        </div>
      </FormSection>

      <div className="space-y-2.5 border-t border-[var(--gym-border)] pt-4">
        <h3 className="text-[0.85rem] font-bold">{t('setup.recoveryTitle')}</h3>
        <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.recoveryBody')}</p>
        <Checkbox
          id="recovery-ack"
          framed
          label={<span className="text-[0.82rem]">{t('setup.recoveryAck')}</span>}
          checked={form.recoveryKeySaved}
          onChange={(e) => patch({ recoveryKeySaved: e.target.checked })}
          aria-invalid={Boolean(errors['recoveryKeySaved'])}
        />
        {errors['recoveryKeySaved'] ? (
          <p role="alert" className="text-xs font-semibold text-[var(--gym-danger)]">{t('setup.recoveryAck')}</p>
        ) : null}
      </div>
    </div>
  );
}
