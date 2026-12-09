import { Alert, Badge, Button, Card, Checkbox, Field, TextInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import type { SetupPreflightDto } from '@shared/ipc/contracts';
import type { WizardFormState } from '../wizard-form';

interface Props {
  form: WizardFormState;
  patch: (p: Partial<WizardFormState>) => void;
  errors: Record<string, string>;
  defaultBackupDir: string;
  preflight: SetupPreflightDto | null;
  preflightBusy: boolean;
  onRunPreflight: () => void;
}

export function StepDatabase({ form, patch, errors, defaultBackupDir, preflight, preflightBusy, onRunPreflight }: Props) {
  const { t, locale } = useI18n();
  return (
    <div className="space-y-5">
      <Field label={t('setup.backupDir')} htmlFor="backup-dir" error={errors['backupDirectory']}>
        <TextInput id="backup-dir" dir="ltr" placeholder={defaultBackupDir} value={form.backupDirectory} onChange={(e) => patch({ backupDirectory: e.target.value })} />
      </Field>

      <Checkbox
        id="local-db-confirm"
        label={t('setup.localDbConfirm')}
        checked={form.confirmedLocalOnlyDatabase}
        onChange={(e) => patch({ confirmedLocalOnlyDatabase: e.target.checked })}
      />
      {errors['confirmedLocalOnlyDatabase'] ? (
        <p role="alert" className="text-xs font-medium text-[var(--gym-danger)]">{t('setup.localDbConfirm')}</p>
      ) : null}

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold">{t('setup.step4.title')}</h3>
          <Button type="button" variant="secondary" size="sm" loading={preflightBusy} onClick={onRunPreflight}>
            {t('setup.preflightRun')}
          </Button>
        </div>
        {preflight ? (
          <div className="space-y-3">
            <Alert tone={preflight.integrity.integrityOk && preflight.integrity.foreignKeysOk && preflight.upToDate ? 'success' : 'danger'}>
              {t('setup.preflightOk')}
            </Alert>
            <div className="flex flex-wrap gap-2">
              <Badge tone="info">Schema v{preflight.currentVersion} / v{preflight.latestVersion}</Badge>
              <Badge tone="neutral">{preflight.appliedCount} {locale === 'ar' ? 'ترحيلات موثّقة' : 'verified migrations'}</Badge>
              <Badge tone={preflight.integrity.integrityOk ? 'success' : 'danger'}>
                integrity_check: {preflight.integrity.integrityOk ? 'OK' : 'FAILED'}
                {preflight.integrity.fullCheckMs !== undefined ? ` (${preflight.integrity.fullCheckMs.toFixed(2)} ms)` : ''}
              </Badge>
              <Badge tone={preflight.integrity.foreignKeysOk ? 'success' : 'danger'}>
                foreign_key_check: {preflight.integrity.foreignKeysOk ? 'OK' : 'FAILED'}
              </Badge>
              <Badge tone="neutral">{preflight.seed.roles} {locale === 'ar' ? 'أدوار' : 'roles'} · {preflight.seed.permissions} {locale === 'ar' ? 'صلاحية' : 'permissions'}</Badge>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[var(--gym-text-muted)]">{t('common.loading')}</p>
        )}
      </Card>
    </div>
  );
}
