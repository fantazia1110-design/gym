import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, HardDrive, ShieldCheck } from 'lucide-react';
import type { ErrorPayload } from '@shared/errors';
import type { BootstrapInfoDto, FirstRunResultDto, SetupPreflightDto } from '@shared/ipc/contracts';
import { WIZARD_STEPS, firstRunPayloadSchema, type WizardStepNumber } from '@shared/setup/wizard';
import type { MessageKey } from '@shared/i18n/messages';
import {
  Alert,
  BackArrow,
  BrandLockup,
  Button,
  IconTile,
  LanguageToggle,
  NextArrow,
  STEP_ICONS,
  StatusDot,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { BridgeCallError, callIpc, errorPayloadOf } from '@renderer/lib/bridge';
import { cn } from '@renderer/lib/cn';
import { resetAppScroll, revealValidationIssue } from '@renderer/lib/scroll-reset';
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
  const { t, locale } = useI18n();
  const { themeKey, density } = useTheme();
  const rootRef = useRef<HTMLDivElement>(null);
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
  const ActiveStepIcon = STEP_ICONS[step];
  const progressPct = Math.round((step / WIZARD_STEPS.length) * 100);
  const clubPreview = locale === 'ar' ? form.name.trim() || form.nameEn.trim() : form.nameEn.trim() || form.name.trim();

  // The scroll container is App's [data-app-scroll], not window: always open each step at its header.
  useEffect(() => {
    resetAppScroll(rootRef.current);
  }, [step]);

  const goToStep = (target: WizardStepNumber) => {
    setErrors({});
    setGlobalError(null);
    setStep(target);
  };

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
      if (!(await validateCurrentStep(step))) {
        revealValidationIssue(rootRef);
        return;
      }
      if (step === 4 && !(await runPreflight())) {
        revealValidationIssue(rootRef);
        return;
      }
      if (step < 5) goToStep((step + 1) as WizardStepNumber);
    } catch (error) {
      setGlobalError(errorPayloadOf(error));
      revealValidationIssue(rootRef);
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
          revealValidationIssue(rootRef);
          return;
        }
      }
      if (!form.recoveryKeySaved) {
        setStep(2);
        setErrors({ recoveryKeySaved: 'Required' });
        revealValidationIssue(rootRef);
        return;
      }
      if (!form.confirmedLocalOnlyDatabase) {
        setStep(4);
        setErrors({ confirmedLocalOnlyDatabase: 'Required' });
        revealValidationIssue(rootRef);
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
      resetAppScroll(rootRef.current);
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
      revealValidationIssue(rootRef);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={rootRef} className="app-canvas min-h-full">
      <div className="mx-auto grid w-full max-w-[1360px] gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-6 lg:py-6">
        <aside className="flex min-w-0 flex-col gap-3.5 lg:sticky lg:top-6 lg:self-start">
          <BrandLockup title={t('app.name')} size={38} />

          <ol aria-label={t('setup.title')} className="grid grid-cols-5 gap-1.5 lg:flex lg:flex-col lg:gap-0">
            {WIZARD_STEPS.map((s, idx) => {
              const active = s.step === step;
              const done = s.step < step;
              const StepIcon = STEP_ICONS[s.step];
              return (
                <li key={s.key} className="flex min-w-0 flex-col">
                  <button
                    type="button"
                    disabled={s.step > step || busy}
                    onClick={() => {
                      if (s.step <= step) goToStep(s.step);
                    }}
                    aria-current={active ? 'step' : undefined}
                    title={t(STEP_TITLE_KEYS[s.step])}
                    className={cn(
                      'group flex w-full flex-col items-center gap-1 rounded-[var(--gym-radius-input)] border px-1.5 py-1.5 text-center',
                      'transition-[border-color,background-color,color,box-shadow] duration-(--gym-duration-fast)',
                      'lg:flex-row lg:gap-2.5 lg:px-2.5 lg:py-2 lg:text-start',
                      active
                        ? 'border-[rgb(var(--gym-primary-rgb)/0.5)] bg-[var(--gym-primary-soft)] text-[var(--gym-text)]'
                        : done
                          ? 'cursor-pointer border-transparent text-[var(--gym-text)] hover:border-[var(--gym-border)] hover:bg-[var(--gym-surface-alt)]'
                          : 'cursor-default border-transparent text-[var(--gym-text-muted)]',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums transition-colors',
                        active
                          ? 'border-[var(--gym-primary)] bg-[var(--gym-primary)] text-[var(--gym-primary-foreground)] shadow-[0_4px_12px_-4px_rgb(var(--gym-primary-rgb)/0.7)]'
                          : done
                            ? 'border-[rgb(var(--gym-success-rgb)/0.45)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]'
                            : 'border-[var(--gym-border)] bg-[var(--gym-surface-alt)] text-[var(--gym-text-muted)]',
                      )}
                    >
                      {done ? <Check aria-hidden="true" className="size-3.5" /> : <StepIcon aria-hidden="true" className="size-3.5" />}
                    </span>
                    <span className={cn('hidden min-w-0 flex-1 truncate text-[0.82rem] lg:block', active ? 'font-bold' : 'font-semibold')}>
                      {t(STEP_TITLE_KEYS[s.step])}
                    </span>
                    <span className={cn('text-[10px] font-bold tabular-nums lg:hidden', active && 'text-[var(--gym-primary-text)]')}>
                      {s.step}
                    </span>
                  </button>
                  {idx < WIZARD_STEPS.length - 1 ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'my-0.5 ms-[1.3rem] hidden h-2.5 w-px lg:block',
                        s.step < step ? 'bg-[var(--gym-success-solid)]' : 'bg-[var(--gym-border)]',
                      )}
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>

          <div className="hidden space-y-3 rounded-[var(--gym-radius-card)] border border-[var(--gym-border)] bg-[rgb(var(--gym-surface-rgb)/0.72)] p-3.5 lg:block">
            <div className="min-w-0">
              <div className="truncate text-xs font-bold">{clubPreview || t('setup.clubFallback')}</div>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--gym-text-muted)]">
                <span dir="ltr" className="font-mono font-semibold">{form.defaultCurrencyCode}</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="truncate font-mono">{form.timezone}</span>
              </div>
            </div>
            <div className="space-y-1.5 border-t border-[var(--gym-border)] pt-3">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[var(--gym-text-muted)]">{t('setup.progressLabel')}</span>
                <span className="font-mono font-bold tabular-nums text-[var(--gym-text)]">
                  {step}/5 · {progressPct}%
                </span>
              </div>
              <div
                className="progress-track"
                role="progressbar"
                aria-label={t('setup.progressLabel')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPct}
              >
                <div className="progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
            <div className="flex items-center gap-2 border-t border-[var(--gym-border)] pt-2.5 text-[11px] font-semibold text-[var(--gym-text-muted)]">
              <HardDrive aria-hidden="true" className="size-3.5 shrink-0 text-[var(--gym-success)]" />
              <span>{t('setup.localOnlyShort')}</span>
            </div>
          </div>
        </aside>

        <main className="flex min-w-0 flex-col gap-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[var(--gym-text-muted)]">
              <StatusDot tone="success" pulse />
              <span className="truncate">{t('setup.title')}</span>
              <span className="shrink-0 tabular-nums lg:hidden">· {t('common.stepOf', { current: step, total: 5 })}</span>
            </div>
            <LanguageToggle />
          </div>

          {resuming && step !== 2 ? <Alert tone="warning" title={t('setup.resumeNotice')} /> : null}
          {globalError ? (
            <Alert tone="danger" title={globalError.code}>
              <div>{globalError.message}</div>
            </Alert>
          ) : null}

          <div className="glass-panel flex min-w-0 flex-1 flex-col overflow-hidden animate-pop-in">
            <div className="border-b border-[var(--gym-border)] bg-[linear-gradient(120deg,rgb(var(--gym-primary-rgb)/0.08),transparent_65%)] px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="flex items-center gap-3">
                <IconTile icon={ActiveStepIcon} size="md" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2 text-[11px] font-bold tabular-nums text-[var(--gym-text-muted)]">
                    <span>{t('common.stepOf', { current: step, total: 5 })}</span>
                    <span aria-hidden="true" className="lg:hidden">·</span>
                    <span className="font-mono lg:hidden">{progressPct}%</span>
                  </div>
                  <h2 className="text-lg font-bold sm:text-xl">{t(STEP_TITLE_KEYS[step])}</h2>
                  <p className="text-[0.82rem] leading-relaxed text-[var(--gym-text-muted)]">{t(STEP_DESC_KEYS[step])}</p>
                </div>
              </div>
              <div className="progress-track mt-3 lg:hidden" aria-hidden="true">
                <div className="progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>

            <div className="density-pad flex-1">
              <div key={step} className="animate-rise">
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
              </div>
            </div>
          </div>

          {/* Sibling of the overflow-hidden panel so sticky positioning tracks [data-app-scroll]. */}
          <footer className="no-print surface-card sticky bottom-2 z-20 flex flex-wrap items-center justify-between gap-3 border-[var(--gym-border-strong)] bg-[var(--gym-surface)] px-4 py-2.5 sm:bottom-3 sm:px-5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={step === 1 || busy}
              onClick={() => {
                if (step > 1) goToStep((step - 1) as WizardStepNumber);
              }}
            >
              <BackArrow className="size-4" />
              <span>{t('common.back')}</span>
            </Button>

            <div className="flex items-center gap-3">
              {busy || preflightBusy ? (
                <span className="text-xs font-medium text-[var(--gym-text-muted)]">
                  {step === 5 && busy ? t('common.saving') : t('common.loading')}
                </span>
              ) : null}
              {step < 5 ? (
                <Button type="button" loading={busy || preflightBusy} onClick={() => void handleNext()}>
                  <span>{t('common.next')}</span>
                  <NextArrow className="size-4" />
                </Button>
              ) : (
                <Button type="button" loading={busy} onClick={() => void handleSubmit()}>
                  <ShieldCheck aria-hidden="true" className="size-4" />
                  <span>{t('common.finish')}</span>
                </Button>
              )}
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
