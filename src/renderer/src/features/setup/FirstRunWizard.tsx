import { useEffect, useMemo, useState } from 'react';
import type { ErrorPayload } from '@shared/errors';
import type { BootstrapInfoDto, FirstRunResultDto, SetupPreflightDto } from '@shared/ipc/contracts';
import { WIZARD_STEPS, firstRunPayloadSchema, type WizardStepNumber } from '@shared/setup/wizard';
import type { MessageKey } from '@shared/i18n/messages';
import { Alert, Button, Card, Spinner } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { BridgeCallError, callIpc, errorPayloadOf } from '@renderer/lib/bridge';
import { cn } from '@renderer/lib/cn';
import { useTheme } from '@renderer/theme/ThemeProvider';
import { SetupComplete } from './SetupComplete';
import { StepAppearance } from './steps/StepAppearance';
import { StepDatabase } from './steps/StepDatabase';
import { StepFinance } from './steps/StepFinance';
import { StepOwner } from './steps/StepOwner';
import { StepProfile } from './steps/StepProfile';
import {
  buildStepData,
  createInitialWizardForm,
  mapServerStepFields,
  stepForServerPath,
  type WizardFormState,
} from './wizard-form';

const STEP_TITLE_KEYS: Record<WizardStepNumber, MessageKey> = {
  1: 'setup.step1.title',
  2: 'setup.step2.title',
  3: 'setup.step3.title',
  4: 'setup.step4.title',
  5: 'setup.step5.title',
};
const STEP_DESC_KEYS: Record<WizardStepNumber, MessageKey> = {
  1: 'setup.step1.desc',
  2: 'setup.step2.desc',
  3: 'setup.step3.desc',
  4: 'setup.step4.desc',
  5: 'setup.step5.desc',
};

interface Props {
  info: BootstrapInfoDto;
  onCompleted: (result: FirstRunResultDto) => void;
}

export function FirstRunWizard({ info, onCompleted }: Props) {
  const { t, locale, setLocale } = useI18n();
  const { themeKey, density } = useTheme();
  const [step, setStep] = useState<WizardStepNumber>(1);
  const [form, setForm] = useState<WizardFormState>(() => createInitialWizardForm(info));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState<ErrorPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [preflight, setPreflight] = useState<SetupPreflightDto | null>(null);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [completed, setCompleted] = useState<FirstRunResultDto | null>(null);

  const resuming = info.setup.pendingFirstBackup;
  const patch = (p: Partial<WizardFormState>) => setForm((prev) => ({ ...prev, ...p }));
  const appearance = useMemo(() => ({ themeKey, locale, density }), [themeKey, locale, density]);

  const runPreflight = async (): Promise<SetupPreflightDto | null> => {
    setPreflightBusy(true);
    setGlobalError(null);
    try {
      const pf = await callIpc('setup.preflight', {});
      setPreflight(pf);
      return pf;
    } catch (error) {
      setGlobalError(errorPayloadOf(error));
      return null;
    } finally {
      setPreflightBusy(false);
    }
  };

  useEffect(() => {
    if (step === 4 && !preflight && !preflightBusy) void runPreflight();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  if (completed) return <SetupComplete result={completed} onContinue={() => onCompleted(completed)} />;

  const validateCurrentStep = async (target: WizardStepNumber): Promise<boolean> => {
    const built = buildStepData(target, form, info, appearance);
    if (Object.keys(built.errors).length > 0) {
      setErrors(built.errors);
      setGlobalError({ code: 'VALIDATION_ERROR', message: t('setup.validationFailed') });
      return false;
    }
    const res = await callIpc('setup.validateStep', { step: target, data: built.data });
    if (!res.valid) {
      setErrors(mapServerStepFields(target, res.fields));
      setGlobalError({ code: 'VALIDATION_ERROR', message: t('setup.validationFailed'), fields: res.fields });
      return false;
    }
    setErrors({});
    return true;
  };

  const handleNext = async () => {
    setBusy(true);
    setGlobalError(null);
    try {
      if (!(await validateCurrentStep(step))) return;
      if (step === 4 && !(await runPreflight())) return;
      if (step < 5) setStep((step + 1) as WizardStepNumber);
    } catch (error) {
      setGlobalError(errorPayloadOf(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    setBusy(true);
    setGlobalError(null);
    try {
      for (const s of [1, 2, 3, 4, 5] as const) {
        if (!(await validateCurrentStep(s))) {
          setStep(s);
          return;
        }
      }
      if (!form.recoveryKeySaved) {
        setStep(2);
        setErrors({ recoveryKeySaved: 'Required' });
        return;
      }
      if (!form.confirmedLocalOnlyDatabase) {
        setStep(4);
        setErrors({ confirmedLocalOnlyDatabase: 'Required' });
        return;
      }
      const s1 = buildStepData(1, form, info, appearance).data;
      const s2 = buildStepData(2, form, info, appearance).data;
      const s3 = buildStepData(3, form, info, appearance).data;
      const s4 = buildStepData(4, form, info, appearance).data;
      const parsedInput = firstRunPayloadSchema.parse({
        profile: s1,
        owner: s2,
        finance: s3,
        database: s4,
        appearance,
      });
      const result = await callIpc('setup.complete', parsedInput);
      setCompleted(result);
    } catch (error) {
      const payload = errorPayloadOf(error);
      if (error instanceof BridgeCallError && payload.fields && payload.fields.length > 0) {
        const ownerStep = payload.fields.map((f) => stepForServerPath(f.path)).find((s): s is WizardStepNumber => s !== null);
        if (ownerStep) {
          setStep(ownerStep);
          setErrors(mapServerStepFields(ownerStep, payload.fields));
        }
      } else if (payload.code === 'WEAK_PASSWORD') {
        setStep(2);
        setErrors(mapServerStepFields(2, payload.fields));
      } else if (payload.code === 'INVALID_CREDENTIALS') {
        setStep(2);
        setErrors({ password: payload.message });
      } else if (payload.code === 'BACKUP_FAILED' || payload.code === 'BACKUP_VERIFICATION_FAILED') {
        setStep(4);
      }
      setGlobalError(payload);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--gym-primary)]">
            <span>{t('app.name')}</span>
            <span aria-hidden="true">·</span>
            <span>{t('app.offlineReady')}</span>
          </div>
          <h1 className="text-2xl font-bold text-[var(--gym-text)]">{t('setup.title')}</h1>
          <p className="max-w-2xl text-sm text-[var(--gym-text-muted)]">{t('setup.subtitle')}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}>
          {t('common.language')}
        </Button>
      </header>

      <ol aria-label={t('setup.title')} className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {WIZARD_STEPS.map((s) => {
          const active = s.step === step;
          const done = s.step < step;
          return (
            <li key={s.key}>
              <button
                type="button"
                disabled={s.step > step || busy}
                onClick={() => {
                  if (s.step <= step) {
                    setErrors({});
                    setGlobalError(null);
                    setStep(s.step);
                  }
                }}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'w-full rounded-[var(--gym-radius-input)] border px-2 py-2 text-start transition-colors',
                  active
                    ? 'border-[var(--gym-primary)] bg-[var(--gym-primary-soft)] text-[var(--gym-text)]'
                    : done
                      ? 'cursor-pointer border-[var(--gym-border-strong)] bg-[var(--gym-surface)] text-[var(--gym-text)] hover:border-[var(--gym-primary)]'
                      : 'cursor-default border-[var(--gym-border)] bg-[var(--gym-surface-alt)] text-[var(--gym-text-muted)]',
                )}
              >
                <span className="block text-[11px] font-bold tabular-nums opacity-85">
                  {t('common.stepOf', { current: s.step, total: 5 })}
                </span>
                <span className="mt-0.5 hidden truncate text-xs font-semibold sm:block">{t(STEP_TITLE_KEYS[s.step])}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {resuming && step !== 2 ? <Alert tone="warning" title={t('setup.resumeNotice')} /> : null}
      {globalError ? (
        <Alert tone="danger" title={globalError.code}>
          <div>{globalError.message}</div>
        </Alert>
      ) : null}

      <Card className="flex-1 space-y-5 overflow-y-auto">
        <div className="space-y-1 border-b border-[var(--gym-border)] pb-4">
          <h2 className="text-xl font-bold">{t(STEP_TITLE_KEYS[step])}</h2>
          <p className="text-sm text-[var(--gym-text-muted)]">{t(STEP_DESC_KEYS[step])}</p>
        </div>

        {step === 1 ? <StepProfile form={form} patch={patch} errors={errors} info={info} /> : null}
        {step === 2 ? <StepOwner form={form} patch={patch} errors={errors} resuming={resuming} /> : null}
        {step === 3 ? <StepFinance form={form} patch={patch} errors={errors} info={info} /> : null}
        {step === 4 ? (
          <StepDatabase
            form={form}
            patch={patch}
            errors={errors}
            defaultBackupDir={info.defaultBackupDir}
            preflight={preflight}
            preflightBusy={preflightBusy}
            onRunPreflight={() => void runPreflight()}
          />
        ) : null}
        {step === 5 ? <StepAppearance themes={info.catalogs.themes} /> : null}
      </Card>

      <footer className="flex items-center justify-between gap-3 pb-2">
        <Button
          type="button"
          variant="outline"
          disabled={step === 1 || busy}
          onClick={() => {
            setErrors({});
            setGlobalError(null);
            if (step > 1) setStep((step - 1) as WizardStepNumber);
          }}
        >
          {t('common.back')}
        </Button>
        <div className="flex items-center gap-3">
          {busy || preflightBusy ? <Spinner /> : null}
          {step < 5 ? (
            <Button type="button" loading={busy || preflightBusy} onClick={() => void handleNext()}>
              {t('common.next')}
            </Button>
          ) : (
            <Button type="button" size="lg" loading={busy} onClick={() => void handleSubmit()}>
              {t('common.finish')}
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
