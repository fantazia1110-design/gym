import { useEffect, useMemo, useState } from 'react';
import { Building2, Check, HardDrive, ShieldCheck, Sparkles } from 'lucide-react';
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
    <div className="app-canvas min-h-full">
      <div className="mx-auto grid w-full max-w-[1400px] gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[18.5rem_minmax(0,1fr)] lg:gap-8 lg:py-8">
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-8 lg:self-start">
          <BrandLockup title={t('app.name')} subtitle={t('setup.railTagline')} size={44} />

          <div className="soft-panel hidden items-center gap-3 p-3.5 lg:flex">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface)] text-[var(--gym-primary-text)]">
              <Building2 aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold">{clubPreview || t('setup.clubFallback')}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--gym-text-muted)]">
                <StatusDot tone="success" pulse />
                <span dir="ltr" className="font-mono">{form.defaultCurrencyCode}</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="truncate font-mono">{form.timezone}</span>
              </div>
            </div>
          </div>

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
                      if (s.step <= step) {
                        setErrors({});
                        setGlobalError(null);
                        setStep(s.step);
                      }
                    }}
                    aria-current={active ? 'step' : undefined}
                    className={cn(
                      'group flex w-full flex-col items-center gap-1.5 rounded-[var(--gym-radius-input)] border px-1.5 py-2 text-center',
                      'transition-[border-color,background-color,color,box-shadow] duration-(--gym-duration-fast)',
                      'lg:flex-row lg:gap-3 lg:px-3 lg:py-2.5 lg:text-start',
                      active
                        ? 'border-[rgb(var(--gym-primary-rgb)/0.5)] bg-[var(--gym-primary-soft)] text-[var(--gym-text)] shadow-[0_8px_20px_-14px_rgb(var(--gym-primary-rgb)/0.7)]'
                        : done
                          ? 'cursor-pointer border-transparent text-[var(--gym-text)] hover:border-[var(--gym-border)] hover:bg-[var(--gym-surface-alt)]'
                          : 'cursor-default border-transparent text-[var(--gym-text-muted)]',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums transition-colors',
                        active
                          ? 'border-[var(--gym-primary)] bg-[var(--gym-primary)] text-[var(--gym-primary-foreground)] shadow-[0_4px_12px_-4px_rgb(var(--gym-primary-rgb)/0.7)]'
                          : done
                            ? 'border-[rgb(var(--gym-success-rgb)/0.45)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]'
                            : 'border-[var(--gym-border)] bg-[var(--gym-surface-alt)] text-[var(--gym-text-muted)]',
                      )}
                    >
                      {done ? <Check aria-hidden="true" className="size-4" /> : <StepIcon aria-hidden="true" className="size-4" />}
                    </span>
                    <span className="hidden min-w-0 flex-1 lg:block">
                      <span className="block text-[10px] font-semibold tabular-nums text-[var(--gym-text-muted)]">
                        {t('common.stepOf', { current: s.step, total: 5 })}
                      </span>
                      <span className={cn('mt-0.5 block truncate text-[0.82rem]', active ? 'font-bold' : 'font-semibold')}>
                        {t(STEP_TITLE_KEYS[s.step])}
                      </span>
                    </span>
                    <span className={cn('text-[10px] font-bold tabular-nums lg:hidden', active && 'text-[var(--gym-primary-text)]')}>
                      {s.step}
                    </span>
                  </button>
                  {idx < WIZARD_STEPS.length - 1 ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'my-1 ms-[1.45rem] hidden h-3.5 w-px lg:block',
                        s.step < step ? 'bg-[var(--gym-success-solid)]' : 'bg-[var(--gym-border)]',
                      )}
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>

          <div className="mt-auto hidden space-y-3 rounded-[var(--gym-radius-card)] border border-[var(--gym-border)] bg-[rgb(var(--gym-surface-rgb)/0.7)] p-4 lg:block">
            <div className="flex items-center gap-2 text-xs font-bold">
              <HardDrive aria-hidden="true" className="size-4 text-[var(--gym-primary-text)]" />
              <span>{t('app.offlineReady')}</span>
            </div>
            <div className="progress-track" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--gym-text-muted)]">
              <span>{t('setup.title')}</span>
              <span className="font-mono font-bold tabular-nums text-[var(--gym-text)]">{progressPct}%</span>
            </div>
          </div>
        </aside>

        <main className="flex min-w-0 flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="hidden space-y-0.5 lg:block">
              <div className="kicker">
                <Sparkles aria-hidden="true" className="size-3.5" />
                <span>{t('setup.title')}</span>
              </div>
              <h1 className="text-base leading-relaxed font-semibold text-[var(--gym-text-muted)]">{t('setup.subtitle')}</h1>
            </div>
            <div className="flex items-center gap-2 max-lg:w-full max-lg:justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gym-text-muted)] lg:hidden">
                <StatusDot tone="success" pulse />
                <span>{t('common.stepOf', { current: step, total: 5 })}</span>
              </span>
              <LanguageToggle />
            </div>
          </div>

          {resuming && step !== 2 ? <Alert tone="warning" title={t('setup.resumeNotice')} /> : null}
          {globalError ? (
            <Alert tone="danger" title={globalError.code}>
              <div>{globalError.message}</div>
            </Alert>
          ) : null}

          <div className="glass-panel flex min-w-0 flex-1 flex-col overflow-hidden animate-pop-in">
            <div className="relative border-b border-[var(--gym-border)] bg-[linear-gradient(120deg,rgb(var(--gym-primary-rgb)/0.08),transparent_65%)] px-5 pt-5 pb-4 sm:px-7">
              <div className="flex items-start gap-3.5">
                <IconTile icon={ActiveStepIcon} size="lg" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold tabular-nums text-[var(--gym-text-muted)]">
                      {t('common.stepOf', { current: step, total: 5 })}
                    </span>
                    <span className="font-mono text-[11px] font-bold tabular-nums text-[var(--gym-text-muted)] lg:hidden">{progressPct}%</span>
                  </div>
                  <h2 className="text-xl font-bold sm:text-2xl">{t(STEP_TITLE_KEYS[step])}</h2>
                  <p className="max-w-3xl text-sm leading-relaxed text-[var(--gym-text-muted)]">{t(STEP_DESC_KEYS[step])}</p>
                </div>
              </div>
              <div className="progress-track mt-4 lg:hidden" aria-hidden="true">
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

            <footer className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gym-border)] bg-[rgb(var(--gym-surface-rgb)/0.88)] px-5 py-4 backdrop-blur sm:px-7">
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
                  <Button type="button" size="lg" loading={busy || preflightBusy} onClick={() => void handleNext()}>
                    <span>{t('common.next')}</span>
                    <NextArrow className="size-4" />
                  </Button>
                ) : (
                  <Button type="button" size="lg" loading={busy} onClick={() => void handleSubmit()}>
                    <ShieldCheck aria-hidden="true" className="size-4" />
                    <span>{t('common.finish')}</span>
                  </Button>
                )}
              </div>
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}
