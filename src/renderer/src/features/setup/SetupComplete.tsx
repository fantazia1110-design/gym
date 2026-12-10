import { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, KeyRound, Printer, UserRound } from 'lucide-react';
import type { FirstRunResultDto } from '@shared/ipc/contracts';
import { Alert, Badge, BrandLockup, Button, LanguageToggle, NextArrow } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { resetAppScroll } from '@renderer/lib/scroll-reset';

export function SetupComplete({ result, onContinue }: { result: FirstRunResultDto; onContinue: () => void }) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [hashCopied, setHashCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    resetAppScroll(rootRef.current);
  }, []);

  const copyKey = async () => {
    if (!result.recoveryKey) return;
    try {
      if (!navigator.clipboard) throw new Error('clipboard-unavailable');
      await navigator.clipboard.writeText(result.recoveryKey);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
    }
  };

  const copyHash = async () => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(result.backup.sha256);
      setHashCopied(true);
    } catch {
      setHashCopied(false);
    }
  };

  return (
    <div ref={rootRef} className="app-canvas min-h-full">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3.5 px-4 py-4 sm:px-6 sm:py-6">
        <div className="no-print flex items-center justify-between gap-3">
          <BrandLockup title={t('app.name')} subtitle={t('app.offlineReady')} size={34} />
          <LanguageToggle />
        </div>

        <div className="surface-card p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--gym-success-soft)] text-[var(--gym-success)]">
              <CheckCircle2 aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0 space-y-1">
              <h1 className="text-xl font-bold">{t('setup.completeTitle')}</h1>
              <p className="text-sm leading-relaxed text-[var(--gym-text-muted)]">{t('setup.completeBody')}</p>
            </div>
          </div>

          {result.recoveryKey ? (
            <section className="space-y-3.5 border-t border-[var(--gym-border)] pt-5">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--gym-warning)]">
                  <KeyRound aria-hidden="true" className="size-3.5" />
                  <span>{t('setup.completionStepSave')}</span>
                </div>
                <h2 className="text-base font-bold">{t('setup.recoveryTitle')}</h2>
                <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.recoveryBody')}</p>
              </div>

              <output
                aria-label={t('setup.recoveryTitle')}
                dir="ltr"
                className="key-vault block px-4 py-3.5 text-center font-mono text-base font-bold tracking-[0.1em] break-all select-all text-[var(--gym-text)] sm:text-lg"
              >
                {result.recoveryKey}
              </output>

              <div className="no-print flex flex-wrap gap-2">
                <Button type="button" variant="primary" onClick={() => void copyKey()}>
                  {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
                  <span>{copied ? t('setup.copied') : t('setup.copyRecovery')}</span>
                </Button>
                <Button type="button" variant="outline" onClick={() => window.print()}>
                  <Printer aria-hidden="true" className="size-4" />
                  <span>{t('setup.printRecovery')}</span>
                </Button>
              </div>
              {copyError ? (
                <p role="alert" className="no-print text-xs font-medium text-[var(--gym-warning)]">
                  {locale === 'ar' ? 'تعذّر النسخ التلقائي؛ حدّد المفتاح أعلاه وانسخه يدويًا.' : 'Clipboard unavailable; select and copy the key above manually.'}
                </p>
              ) : null}
            </section>
          ) : (
            <Alert tone="info" className="border-t-0">
              {locale === 'ar'
                ? 'سبق إصدار مفتاح الاسترداد في المحاولة الأولى ولم يُعَد إصداره. استخدم المفتاح الذي حفظته سابقًا.'
                : 'The recovery key was already issued on the first attempt and was not reissued. Use the key you saved previously.'}
            </Alert>
          )}

          <section className="no-print space-y-3 border-t border-[var(--gym-border)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{t('setup.step4.title')}</h3>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone={result.backup.integrityOk ? 'success' : 'danger'} dot>
                  <bdi dir="ltr" className="font-mono">integrity_check: {result.backup.integrityOk ? 'OK' : 'FAILED'}</bdi>
                </Badge>
                <Badge tone={result.backup.foreignKeysOk ? 'success' : 'danger'} dot>
                  <bdi dir="ltr" className="font-mono">foreign_key_check: {result.backup.foreignKeysOk ? 'OK' : 'FAILED'}</bdi>
                </Badge>
              </div>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <dt className="shrink-0 text-[var(--gym-text-muted)]">{t('setup.backupFile')}</dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <bdi dir="ltr">{result.backup.fileName}</bdi>
                  <span aria-hidden="true" className="text-[var(--gym-border-strong)]">·</span>
                  <bdi dir="ltr" className="tabular-nums text-[var(--gym-text-muted)]">
                    {(result.backup.sizeBytes / 1024).toFixed(1)} KiB · {result.backup.durationMs.toFixed(1)} ms · v{result.backup.dbSchemaVersion}
                  </bdi>
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="sr-only">{t('setup.backupDir')}</dt>
                <dd dir="ltr" className="font-mono text-[11px] leading-relaxed text-start text-[var(--gym-text-muted)] [overflow-wrap:anywhere]">
                  {result.backup.filePath}
                </dd>
              </div>
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <dt className="font-semibold text-[var(--gym-text-muted)]">{t('setup.backupHash')}</dt>
                  <dd>
                    <Button type="button" variant="ghost" size="sm" className="min-h-7 px-2 text-[11px]" onClick={() => void copyHash()}>
                      {hashCopied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                      <span>{hashCopied ? t('home.hashCopied') : t('home.copyHash')}</span>
                    </Button>
                  </dd>
                </div>
                <div dir="ltr" data-testid="backup-sha256" className="break-all text-start font-mono text-[11px] leading-relaxed [overflow-wrap:anywhere]">
                  {result.backup.sha256}
                </div>
              </div>
            </dl>

            <div className="flex items-center gap-2 border-t border-[var(--gym-border)] pt-3 text-xs text-[var(--gym-text-muted)]">
              <UserRound aria-hidden="true" className="size-3.5" />
              <span>{locale === 'ar' ? 'اسم المالك:' : 'Owner username:'}</span>
              <bdi dir="ltr" className="font-mono font-bold text-[var(--gym-text)]">{result.ownerUsername}</bdi>
            </div>
          </section>
        </div>

        <div className="no-print surface-card sticky bottom-2 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:bottom-3">
          <div className="text-xs font-medium text-[var(--gym-text-muted)]">{t('setup.completionStepEnter')}</div>
          <Button type="button" onClick={onContinue}>
            <span>{t('setup.enterApp')}</span>
            <NextArrow className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
