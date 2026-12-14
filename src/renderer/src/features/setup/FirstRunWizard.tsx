import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import type { ErrorPayload } from '@shared/errors';
import type { BootstrapInfoDto, FirstRunResultDto, SetupPreflightDto } from '@shared/ipc/contracts';
import { WIZARD_STEPS, firstRunPayloadSchema, type WizardStepNumber } from '@shared/setup/wizard';
import type { MessageKey } from '@shared/i18n/messages';
import {
  Alert,
  BackArrow,
  BrandLockup,
  Button,
  LanguageToggle,
  NextArrow,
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
const STEP_SHORT_KEYS: Record<WizardStepNumber, MessageKey> = {
  1: 'setup.step1.short',
  2: 'setup.step2.short',
  3: 'setup.step3.short',
  4: 'setup.step4.short',
  5: 'setup.step5.short',
};

interface Props {
  info: BootstrapInfoDto;
  onCompleted: (result: FirstRunResultDto) => void;
}

export function FirstRunWizard({ info, onCompleted }: Props) {
  const { t, locale } = useI18n();
  const { themeKey, density } = useTheme();
  const rootRef = useRef<HTMLDivElement>(null);
  const revealAfterStepRef = useRef(false);
  const [step, setStep] = useState<WizardStepNumber>(() => info.setup.pendingFirstBackup ? 4 : info.setup.nextStep === 'complete' ? 1 : info.setup.nextStep);
  const [form, setForm] = useState<WizardFormState>(() => createInitialWizardForm(info));
  const [resumePassword, setResumePassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState<ErrorPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [preflight, setPreflight] = useState<SetupPreflightDto | null>(null);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [backupPickerBusy, setBackupPickerBusy] = useState(false);
  const [completed, setCompleted] = useState<FirstRunResultDto | null>(null);

  const resuming = info.setup.pendingFirstBackup;
  // Bootstrap can update while this wizard stays mounted (for example after setup was committed
  // but its first backup failed). Resume mode must show step 4 even if local step state is stale.
  const visibleStep: WizardStepNumber = resuming ? 4 : step;
  const patch = (p: Partial<WizardFormState>) => setForm((prev) => ({ ...prev, ...p }));
  const patchResumePassword = (password: string) => {
    setResumePassword(password);
    if (errors.ownerPassword) {
      setErrors((current) => {
        const next = { ...current };
        delete next.ownerPassword;
        return next;
      });
      setGlobalError(null);
    }
  };
  const appearance = useMemo(() => ({ themeKey, locale, density }), [themeKey, locale, density]);
  const progressPct = Math.round((visibleStep / WIZARD_STEPS.length) * 100);

  const friendlyFieldError = (field: string, message: string): string => {
    if (message === 'PASSWORD_MISMATCH') return t('setup.passwordMismatch');
    if (field === 'username') return /start with a letter|3\.\.32 chars/i.test(message) ? t('setup.usernameRule') : t('setup.usernameInvalid');
    if (field === 'password') {
      const min = message.match(/(?:>=|at least)\s*(\d+)\s*characters?/i);
      if (min) return t('setup.passwordMin', { count: min[1]! });
      if (/exceed|at most|<=/i.test(message)) return t('setup.maxChars', { count: '128' });
      return t('setup.fieldInvalid');
    }
    if (field === 'recoveryKeySaved') return t('setup.recoveryAckError');
    if (field === 'email' && /email/i.test(message)) return t('setup.emailInvalid');
    const min = message.match(/(?:>=|at least)\s*(\d+)\s*characters?/i);
    if (min) return t('setup.minChars', { count: min[1]! });
    const max = message.match(/(?:<=|at most)\s*(\d+)\s*characters?/i);
    if (max) return t('setup.maxChars', { count: max[1]! });
    return locale === 'ar' ? t('setup.fieldInvalid') : message;
  };

  const friendlyServerFields = (target: WizardStepNumber, fields: Parameters<typeof mapServerStepFields>[1]) => {
    const mapped = mapServerStepFields(target, fields);
    return Object.fromEntries(Object.entries(mapped).map(([field, message]) => [field, friendlyFieldError(field, message)]));
  };
  const clubPreview = locale === 'ar' ? form.name.trim() || form.nameEn.trim() : form.nameEn.trim() || form.name.trim();

  // The scroll container is App's [data-app-scroll], not window: always open each step at its header,
  // unless we just jumped back to an earlier step to reveal a validation issue.
  useEffect(() => {
    if (revealAfterStepRef.current) {
      revealAfterStepRef.current = false;
      revealValidationIssue(rootRef);
    } else {
      resetAppScroll(rootRef.current);
    }
  }, [step]);

  const goToStep = (target: WizardStepNumber) => {
    setErrors({});
    setGlobalError(null);
    setStep(target);
  };

  const jumpToIssue = (target: WizardStepNumber, fieldErrors: Record<string, string>, payload: ErrorPayload) => {
    setErrors(fieldErrors);
    setGlobalError(payload);
    if (target !== step) {
      revealAfterStepRef.current = true;
      setStep(target);
    } else {
      revealValidationIssue(rootRef);
    }
  };

  const chooseBackupDirectory = async () => {
    setBackupPickerBusy(true);
    setGlobalError(null);
    try {
      const directory = await callIpc('setup.chooseBackupDirectory', {});
      if (directory) patch({ backupDirectory: directory });
    } catch (error) {
      setGlobalError(errorPayloadOf(error));
    } finally {
      setBackupPickerBusy(false);
    }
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
    if (visibleStep === 4 && !preflight && !preflightBusy) void runPreflight();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleStep]);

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
      setErrors(friendlyServerFields(target, res.fields));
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
      if (resuming) {
        const database = buildStepData(4, form, info, appearance);
        if (Object.keys(database.errors).length > 0) {
          setErrors(database.errors);
          setGlobalError({ code: 'VALIDATION_ERROR', message: t('setup.validationFailed') });
          return;
        }
        if (!resumePassword.trim()) {
          setErrors({ ownerPassword: t('setup.resumePasswordRequired') });
          setGlobalError({ code: 'VALIDATION_ERROR', message: t('setup.validationFailed') });
          return;
        }
        const validation = await callIpc('setup.validateStep', { step: 4, data: database.data });
        if (!validation.valid) {
          setErrors(friendlyServerFields(4, validation.fields));
          setGlobalError({ code: 'VALIDATION_ERROR', message: t('setup.validationFailed'), fields: validation.fields });
          return;
        }
        if (!(await runPreflight())) return;
        const result = await callIpc('setup.resumeFirstBackup', {
          password: resumePassword,
          ...(form.backupDirectory.trim() ? { backupDirectory: form.backupDirectory.trim() } : {}),
          confirmedLocalOnlyDatabase: true,
        });
        resetAppScroll(rootRef.current);
        setCompleted(result);
        return;
      }

      for (const s of [1, 2, 3, 4, 5] as const) {
        const built = buildStepData(s, form, info, appearance);
        if (Object.keys(built.errors).length > 0) {
          jumpToIssue(s, built.errors, { code: 'VALIDATION_ERROR', message: t('setup.validationFailed') });
          return;
        }
        const res = await callIpc('setup.validateStep', { step: s, data: built.data });
        if (!res.valid) {
          jumpToIssue(
            s,
            friendlyServerFields(s, res.fields),
            { code: 'VALIDATION_ERROR', message: t('setup.validationFailed'), fields: res.fields },
          );
          return;
        }
      }
      setErrors({});
      if (!form.recoveryKeySaved) {
        jumpToIssue(2, { recoveryKeySaved: 'Required' }, { code: 'VALIDATION_ERROR', message: t('setup.validationFailed') });
        return;
      }
      if (!form.confirmedLocalOnlyDatabase) {
        jumpToIssue(
          4,
          { confirmedLocalOnlyDatabase: 'Required' },
          { code: 'VALIDATION_ERROR', message: t('setup.validationFailed') },
        );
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
      let targetStep: WizardStepNumber | null = null;
      let fieldErrors: Record<string, string> = {};
      if (error instanceof BridgeCallError && payload.fields && payload.fields.length > 0) {
        targetStep = payload.fields.map((f) => stepForServerPath(f.path)).find((s): s is WizardStepNumber => s !== null) ?? null;
        if (targetStep) fieldErrors = friendlyServerFields(targetStep, payload.fields);
      } else if (payload.code === 'WEAK_PASSWORD') {
        targetStep = 2;
        fieldErrors = payload.fields && payload.fields.length > 0
          ? friendlyServerFields(2, payload.fields)
          : { password: t('setup.passwordWeak') };
      } else if (payload.code === 'INVALID_CREDENTIALS') {
        targetStep = resuming ? 4 : 2;
        fieldErrors = resuming
          ? { ownerPassword: t('setup.resumePasswordMismatch') }
          : { password: payload.message };
      } else if (payload.code === 'BACKUP_FAILED' || payload.code === 'BACKUP_VERIFICATION_FAILED') {
        targetStep = 4;
      }
      if (targetStep) {
        const shownPayload: ErrorPayload = resuming && payload.code === 'INVALID_CREDENTIALS'
          ? { code: 'VALIDATION_ERROR', message: t('setup.validationFailed') }
          : payload;
        jumpToIssue(targetStep, fieldErrors, shownPayload);
      } else {
        setGlobalError(payload);
        revealValidationIssue(rootRef);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={rootRef} className="app-canvas min-h-full">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3.5 px-4 py-4 sm:px-6 sm:py-6">
        <header className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLockup title={t('app.name')} size={34} />
            {clubPreview ? (
              <span className="hidden max-w-44 whitespace-normal break-words border-s border-[var(--gym-border)] ps-3 text-xs font-semibold text-[var(--gym-text-muted)] sm:block">
                {clubPreview}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5">
            <LanguageToggle />
          </div>
        </header>

        {/* Single horizontal stepper (one accessible list across mobile & desktop). */}
        <div className="surface-card px-3 py-3 sm:px-4">
          <div className="flex items-center justify-between gap-2 text-[0.8125rem] font-semibold text-[var(--gym-text-muted)]">
            <span className="tabular-nums">{t('common.stepOf', { current: visibleStep, total: WIZARD_STEPS.length })}</span>
            <span dir="ltr" className="font-mono tabular-nums">{progressPct}%</span>
          </div>
          <ol aria-label={t('setup.title')} className="mt-2.5 grid grid-cols-5 gap-1 sm:gap-1.5">
            {WIZARD_STEPS.map((s) => {
              const active = s.step === visibleStep;
              const done = s.step < visibleStep;
              return (
                <li key={s.key} className="min-w-0">
                  <button
                    type="button"
                    disabled={resuming || s.step > visibleStep || busy}
                    onClick={() => {
                      if (!resuming && s.step <= visibleStep) goToStep(s.step);
                    }}
                    aria-current={active ? 'step' : undefined}
                    aria-label={t(STEP_TITLE_KEYS[s.step])}
                    title={t(STEP_TITLE_KEYS[s.step])}
                    className={cn(
                      'flex w-full min-w-0 flex-col items-center gap-1.5 rounded-lg px-1 py-1.5 text-center transition-colors',
                      active
                        ? 'text-[var(--gym-text)]'
                        : done
                          ? 'cursor-pointer text-[var(--gym-text-muted)] hover:bg-[var(--gym-surface-alt)] hover:text-[var(--gym-text)]'
                          : 'cursor-default text-[var(--gym-text-muted)] opacity-70',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums transition-colors',
                        active
                          ? 'border-[var(--gym-primary)] bg-[var(--gym-primary)] text-[var(--gym-primary-foreground)]'
                          : done
                            ? 'border-[rgb(var(--gym-success-rgb)/0.45)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]'
                            : 'border-[var(--gym-border)] bg-[var(--gym-surface-alt)]',
                      )}
                    >
                      {done ? <Check aria-hidden="true" className="size-3.5" /> : s.step}
                    </span>
                    <span className={cn('w-full whitespace-normal break-words text-[0.8125rem]', active ? 'font-bold' : 'font-medium')}>
                      {t(STEP_SHORT_KEYS[s.step])}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div
            className="progress-track mt-2"
            role="progressbar"
            aria-label={t('setup.progressLabel')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
          >
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <main className="flex min-w-0 flex-col gap-3">
          {!resuming && !info.setup.hasOwner ? (
            <Alert tone="info" title={t('setup.newLocalAccountTitle')}>
              {t('setup.newLocalAccountBody')}
            </Alert>
          ) : null}
          {resuming ? <Alert tone="warning" title={t('setup.resumeNotice')} /> : null}
          {globalError ? (
            <Alert tone="danger" title={globalError.code === 'VALIDATION_ERROR' ? t('setup.validationTitle') : globalError.code}>
              <div>{globalError.code === 'VALIDATION_ERROR' ? t('setup.validationFailed') : globalError.message}</div>
            </Alert>
          ) : null}

          <div className="surface-card overflow-hidden">
            <div className="border-b border-[var(--gym-border)] px-4 py-3.5 sm:px-6">
              <h2 className="text-lg font-bold">{t(STEP_TITLE_KEYS[visibleStep])}</h2>
              <p className="mt-1 text-[0.82rem] leading-relaxed text-[var(--gym-text-muted)]">{t(STEP_DESC_KEYS[visibleStep])}</p>
            </div>

            <div className="density-pad">
              <div key={visibleStep} data-wizard-step={visibleStep}>
                {visibleStep === 1 ? <StepProfile form={form} patch={patch} errors={errors} info={info} /> : null}
                {visibleStep === 2 ? <StepOwner form={form} patch={patch} errors={errors} resuming={resuming} /> : null}
                {visibleStep === 3 ? <StepFinance form={form} patch={patch} errors={errors} info={info} /> : null}
                {visibleStep === 4 ? (
                  <StepDatabase
                    form={form}
                    resuming={resuming}
                    resumePassword={resumePassword}
                    onResumePasswordChange={patchResumePassword}
                    patch={patch}
                    errors={errors}
                    defaultBackupDir={info.defaultBackupDir}
                    preflight={preflight}
                    preflightBusy={preflightBusy}
                    backupPickerBusy={backupPickerBusy}
                    onChooseBackupDirectory={() => void chooseBackupDirectory()}
                    onRunPreflight={() => void runPreflight()}
                  />
                ) : null}
                {visibleStep === 5 ? <StepAppearance themes={info.catalogs.themes} /> : null}
              </div>
            </div>
          </div>

          {/* Sibling of the overflow-hidden card so sticky positioning tracks [data-app-scroll]. */}
          <footer className="no-print surface-card sticky bottom-2 z-20 flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 sm:bottom-3 sm:px-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={resuming || visibleStep === 1 || busy}
              onClick={() => {
                if (visibleStep > 1) goToStep((visibleStep - 1) as WizardStepNumber);
              }}
            >
              <BackArrow className="size-4" />
              <span>{t('common.back')}</span>
            </Button>

            <div className="flex items-center gap-3">
              {busy || preflightBusy ? (
                <span className="text-xs font-medium text-[var(--gym-text-muted)]">
                  {visibleStep === 5 && busy ? t('common.saving') : t('common.loading')}
                </span>
              ) : null}
              {visibleStep < 5 && !resuming ? (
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
