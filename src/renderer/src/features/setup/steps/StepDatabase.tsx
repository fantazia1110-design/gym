import { CheckCircle2, FolderOpen, RefreshCw } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Disclosure,
  Field,
  FormSection,
  Spinner,
  TextInput,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import type { SetupPreflightDto } from '@shared/ipc/contracts';
import type { WizardFormState } from '../wizard-form';

interface Props {
  form: WizardFormState;
  patch: (p: Partial<WizardFormState>) => void;
  errors: Record<string, string>;
  resuming: boolean;
  resumePassword: string;
  onResumePasswordChange: (password: string) => void;
  defaultBackupDir: string;
  preflight: SetupPreflightDto | null;
  preflightBusy: boolean;
  backupPickerBusy: boolean;
  onChooseBackupDirectory: () => void;
  onRunPreflight: () => void;
}

export function StepDatabase({ form, patch, errors, resuming, resumePassword, onResumePasswordChange, defaultBackupDir, preflight, preflightBusy, backupPickerBusy, onChooseBackupDirectory, onRunPreflight }: Props) {
  const { t } = useI18n();
  const allOk = Boolean(preflight?.integrity.integrityOk && preflight.integrity.foreignKeysOk && preflight.upToDate);
  const customDir = form.backupDirectory.trim();

  return (
    <div className="space-y-5">
      <FormSection
        title={t('setup.dbChecksTitle')}
        description={t('setup.dbChecksDesc')}
        action={
          <Button type="button" variant="ghost" size="sm" loading={preflightBusy} onClick={onRunPreflight}>
            {!preflightBusy ? <RefreshCw aria-hidden="true" className="size-3.5" /> : null}
            <span>{t('setup.preflightRun')}</span>
          </Button>
        }
      >
        {preflight ? (
          <div className="space-y-3">
            {!allOk ? (
              <Alert tone="danger" title={t('setup.dbChecksTitle')}>{t('setup.dbChecksDesc')}</Alert>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--gym-success)]">
                <CheckCircle2 aria-hidden="true" className="size-4" />
                {t('setup.preflightOk')}
              </span>
            )}
            <Disclosure title={t('setup.dbTechnicalDetails')}>
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={allOk ? 'success' : 'warning'} dot>
                    <bdi dir="ltr" className="font-mono">Schema v{preflight.currentVersion} / v{preflight.latestVersion}</bdi>
                  </Badge>
                  <Badge tone={preflight.integrity.integrityOk ? 'success' : 'danger'} dot>
                    <bdi dir="ltr" className="font-mono">integrity_check: {preflight.integrity.integrityOk ? 'OK' : 'FAILED'}</bdi>
                  </Badge>
                  <Badge tone={preflight.integrity.foreignKeysOk ? 'success' : 'danger'} dot>
                    <bdi dir="ltr" className="font-mono">foreign_key_check: {preflight.integrity.foreignKeysOk ? 'OK' : 'FAILED'}</bdi>
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem] text-[var(--gym-text-muted)]">
                  <span className="tabular-nums">
                    {preflight.appliedCount} {t('setup.migrationsUnit')} · {preflight.seed.roles} {t('setup.rolesUnit')} · {preflight.seed.permissions} {t('setup.permissionsUnit')}
                  </span>
                  {preflight.integrity.fullCheckMs !== undefined ? (
                    <bdi dir="ltr" className="font-mono tabular-nums">
                      full {preflight.integrity.fullCheckMs.toFixed(2)} ms · quick {preflight.integrity.quickCheckMs.toFixed(2)} ms
                    </bdi>
                  ) : null}
                </div>
              </div>
            </Disclosure>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 text-sm text-[var(--gym-text-muted)]">
            <Spinner />
            <span>{t('common.loading')}</span>
          </div>
        )}
      </FormSection>

      {resuming ? (
        <Field label={t('setup.password')} htmlFor="resume-owner-password" required error={errors['ownerPassword']}>
          <TextInput
            id="resume-owner-password"
            dir="ltr"
            type="password"
            autoComplete="current-password"
            value={resumePassword}
            onChange={(event) => onResumePasswordChange(event.target.value)}
            aria-invalid={Boolean(errors['ownerPassword'])}
          />
        </Field>
      ) : null}

      <div className="space-y-3 border-t border-[var(--gym-border)] pt-4">
        <h3 className="text-[0.85rem] font-bold">{t('setup.backupDirSection')}</h3>
        <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.backupReason')}</p>
        <div className="space-y-1 text-xs leading-relaxed">
          <p className="text-[var(--gym-text-muted)]">
            {customDir ? t('setup.backupFile') : t('setup.defaultBackupUsed')}
          </p>
          <bdi dir="ltr" className="block font-mono text-[0.8125rem] break-all text-[var(--gym-text)]">
            {customDir || defaultBackupDir}
          </bdi>
        </div>

        <Disclosure
          title={t('setup.changeBackupDir')}
          summary={customDir ? t('setup.customBackupUsed') : undefined}
          defaultOpen={Boolean(customDir)}
          hasError={Boolean(errors['backupDirectory'])}
        >
          <Field
            label={t('setup.backupDir')}
            htmlFor="backup-dir"
            optionalBadge={t('common.optional')}
            error={errors['backupDirectory']}
            hint={t('setup.backupDirHint')}
          >
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <TextInput
                id="backup-dir"
                dir="ltr"
                className="font-mono"
                placeholder={defaultBackupDir}
                value={form.backupDirectory}
                onChange={(e) => patch({ backupDirectory: e.target.value })}
                aria-invalid={Boolean(errors['backupDirectory'])}
              />
              <Button type="button" variant="outline" loading={backupPickerBusy} onClick={onChooseBackupDirectory}>
                {!backupPickerBusy ? <FolderOpen aria-hidden="true" className="size-4" /> : null}
                <span>{t('setup.chooseBackupDir')}</span>
              </Button>
            </div>
          </Field>
        </Disclosure>

        <div className="space-y-2 pt-1">
          <Checkbox
            id="local-db-confirm"
            framed
            label={<span className="text-[0.82rem]">{t('setup.localDbConfirm')}</span>}
            checked={form.confirmedLocalOnlyDatabase}
            onChange={(e) => patch({ confirmedLocalOnlyDatabase: e.target.checked })}
            aria-invalid={Boolean(errors['confirmedLocalOnlyDatabase'])}
          />
          {errors['confirmedLocalOnlyDatabase'] ? (
            <p role="alert" className="text-xs font-semibold text-[var(--gym-danger)]">{t('setup.localDbConfirm')}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
