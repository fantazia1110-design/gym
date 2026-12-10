import { Database, FileCheck2, HardDrive, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { Alert, Badge, Button, Checkbox, Field, FormSection, Spinner, TextInput } from '@renderer/components/ui';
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
  const { t } = useI18n();
  const allOk = Boolean(preflight?.integrity.integrityOk && preflight.integrity.foreignKeysOk && preflight.upToDate);

  return (
    <div className="space-y-4">
      <FormSection title={t('setup.backupDirSection')}>
        <div className="space-y-3.5">
          <Field
            label={t('setup.backupDir')}
            htmlFor="backup-dir"
            optionalBadge={t('common.optional')}
            error={errors['backupDirectory']}
            hint={(<span className="block space-y-0.5"><span className="block">{t('setup.backupDirHint')}</span><span dir="ltr" className="block text-start font-mono break-all">{defaultBackupDir}</span></span>)}
          >
            <TextInput
              id="backup-dir"
              dir="ltr"
              className="font-mono"
              placeholder={defaultBackupDir}
              value={form.backupDirectory}
              onChange={(e) => patch({ backupDirectory: e.target.value })}
            />
          </Field>

          <div className="space-y-2">
            <Checkbox
              id="local-db-confirm"
              framed
              label={t('setup.localDbConfirm')}
              checked={form.confirmedLocalOnlyDatabase}
              onChange={(e) => patch({ confirmedLocalOnlyDatabase: e.target.checked })}
            />
            {errors['confirmedLocalOnlyDatabase'] ? (
              <p role="alert" className="text-xs font-semibold text-[var(--gym-danger)]">{t('setup.localDbConfirm')}</p>
            ) : null}
          </div>
        </div>
      </FormSection>

      <FormSection
        icon={Database}
        title={t('setup.dbChecksTitle')}
        description={t('setup.dbChecksDesc')}
        action={
          <Button type="button" variant="secondary" size="sm" loading={preflightBusy} onClick={onRunPreflight}>
            {!preflightBusy ? <RefreshCw aria-hidden="true" className="size-3.5" /> : null}
            <span>{t('setup.preflightRun')}</span>
          </Button>
        }
      >
        {preflight ? (
          <div className="space-y-3">
            <Alert tone={allOk ? 'success' : 'danger'}>{t('setup.preflightOk')}</Alert>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface)] p-3">
                <Database aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--gym-info)]" />
                <div className="min-w-0 space-y-1">
                  <Badge tone="info">Schema v{preflight.currentVersion} / v{preflight.latestVersion}</Badge>
                  <div className="text-xs text-[var(--gym-text-muted)] tabular-nums">
                    {preflight.appliedCount} {t('setup.migrationsUnit')}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface)] p-3">
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--gym-success)]" />
                <div className="min-w-0 space-y-1">
                  <Badge tone={preflight.integrity.integrityOk ? 'success' : 'danger'} dot>
                    integrity_check: {preflight.integrity.integrityOk ? 'OK' : 'FAILED'}
                  </Badge>
                  {preflight.integrity.fullCheckMs !== undefined ? (
                    <div dir="ltr" className="font-mono text-[11px] text-[var(--gym-text-muted)] tabular-nums">
                      full {preflight.integrity.fullCheckMs.toFixed(2)} ms · quick {preflight.integrity.quickCheckMs.toFixed(2)} ms
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface)] p-3">
                <FileCheck2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--gym-success)]" />
                <div className="min-w-0 space-y-1">
                  <Badge tone={preflight.integrity.foreignKeysOk ? 'success' : 'danger'} dot>
                    foreign_key_check: {preflight.integrity.foreignKeysOk ? 'OK' : 'FAILED'}
                  </Badge>
                  <div className="text-[11px] text-[var(--gym-text-muted)]">PRAGMA foreign_keys = ON · STRICT</div>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface)] p-3">
                <Users aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--gym-primary-text)]" />
                <div className="min-w-0 space-y-1">
                  <Badge tone="neutral" className="tabular-nums">
                    {preflight.seed.roles} {t('setup.rolesUnit')} · {preflight.seed.permissions} {t('setup.permissionsUnit')}
                  </Badge>
                  <div className="text-[11px] text-[var(--gym-text-muted)] tabular-nums">
                    {preflight.seed.modules} modules · {preflight.seed.businessRules} rules · {preflight.seed.themes} themes
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-[var(--gym-radius-input)] border border-dashed border-[var(--gym-border-strong)] p-4 text-sm text-[var(--gym-text-muted)]">
            <Spinner />
            <span>{t('common.loading')}</span>
            <HardDrive aria-hidden="true" className="ms-auto size-4 opacity-60" />
          </div>
        )}
      </FormSection>
    </div>
  );
}
