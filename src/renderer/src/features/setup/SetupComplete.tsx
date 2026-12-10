import { useEffect, useRef, useState } from 'react';
import { Check, Copy, FileCheck2, KeyRound, Printer, ShieldCheck, UserRound } from 'lucide-react';
import type { FirstRunResultDto } from '@shared/ipc/contracts';
import { Alert, Badge, BrandLockup, Button, Card, LanguageToggle, NextArrow } from '@renderer/components/ui';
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
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4 sm:px-6 sm:py-6">
        <div className="no-print flex items-center justify-between gap-3">
          <BrandLockup title={t('app.name')} subtitle={t('app.offlineReady')} size={40} />
          <LanguageToggle />
        </div>

        <section className="glass-panel relative overflow-hidden p-5 text-center sm:p-6 animate-pop-in">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[radial-gradient(ellipse_at_top,rgb(var(--gym-success-rgb)/0.16),transparent_70%)]"
          />
          <div className="relative mx-auto flex max-w-2xl flex-col items-center gap-2.5">
            <span className="animate-halo flex size-12 items-center justify-center rounded-2xl border border-[rgb(var(--gym-success-rgb)/0.4)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]">
              <ShieldCheck aria-hidden="true" className="size-6" />
            </span>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Badge tone="success" dot>SQLite · Argon2id · SHA-256</Badge>
              <Badge tone="info">Schema v{result.backup.dbSchemaVersion}</Badge>
            </div>
            <h1 className="text-xl font-bold sm:text-2xl">{t('setup.completeTitle')}</h1>
            <p className="text-sm leading-relaxed text-[var(--gym-text-muted)]">{t('setup.completeBody')}</p>
          </div>
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-[1.05fr_1fr]">
          {result.recoveryKey ? (
            <Card className="space-y-4 border-[rgb(var(--gym-warning-rgb)/0.45)] animate-rise stagger-1">
              <div className="space-y-2">
                <div className="kicker text-[var(--gym-warning)]">
                  <KeyRound aria-hidden="true" className="size-3.5" />
                  <span>{t('setup.completionStepSave')}</span>
                </div>
                <h2 className="text-lg font-bold text-[var(--gym-warning)]">{t('setup.recoveryTitle')}</h2>
                <p className="text-sm leading-relaxed text-[var(--gym-text-muted)]">{t('setup.recoveryBody')}</p>
              </div>

              <output
                aria-label={t('setup.recoveryTitle')}
                dir="ltr"
                className="key-vault block px-4 py-4 text-center font-mono text-base font-bold tracking-[0.12em] break-all select-all text-[var(--gym-text)] sm:text-lg"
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
            </Card>
          ) : (
            <Alert tone="info" className="lg:col-span-1">
              {locale === 'ar'
                ? 'سبق إصدار مفتاح الاسترداد في المحاولة الأولى ولم يُعَد إصداره. استخدم المفتاح الذي حفظته سابقًا.'
                : 'The recovery key was already issued on the first attempt and was not reissued. Use the key you saved previously.'}
            </Alert>
          )}

          <Card className="no-print space-y-3 animate-rise stagger-2">
            <div className="space-y-1">
              <div className="kicker">
                <FileCheck2 aria-hidden="true" className="size-3.5" />
                <span>{t('setup.completionStepBackup')}</span>
              </div>
              <h3 className="text-base font-bold">{t('setup.step4.title')}</h3>
            </div>

            <div className="flex flex-wrap gap-2">
              <Badge tone={result.backup.integrityOk ? 'success' : 'danger'} dot>
                integrity_check: {result.backup.integrityOk ? 'OK' : 'FAILED'}
              </Badge>
              <Badge tone={result.backup.foreignKeysOk ? 'success' : 'danger'} dot>
                foreign_key_check: {result.backup.foreignKeysOk ? 'OK' : 'FAILED'}
              </Badge>
              <Badge tone="neutral" className="tabular-nums">
                {(result.backup.sizeBytes / 1024).toFixed(1)} KiB · {result.backup.durationMs.toFixed(1)} ms
              </Badge>
            </div>

            <div className="soft-panel space-y-3 p-3.5 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-[var(--gym-text-muted)]">{t('setup.backupFile')}</div>
                <div dir="ltr" className="break-all text-start font-mono text-[var(--gym-text)]">{result.backup.filePath}</div>
              </div>
              <div className="space-y-1.5 border-t border-[var(--gym-border)] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--gym-text-muted)]">{t('setup.backupHash')}</span>
                  <Button type="button" variant="ghost" size="sm" className="min-h-7 px-2 text-[11px]" onClick={() => void copyHash()}>
                    {hashCopied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                    <span>{hashCopied ? t('home.hashCopied') : t('home.copyHash')}</span>
                  </Button>
                </div>
                <div dir="ltr" data-testid="backup-sha256" className="break-all text-start font-mono leading-relaxed text-[var(--gym-text)]">
                  {result.backup.sha256}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-[var(--gym-text-muted)]">
              <UserRound aria-hidden="true" className="size-3.5" />
              <span>{locale === 'ar' ? 'اسم المالك:' : 'Owner username:'}</span>
              <span dir="ltr" className="font-mono font-bold text-[var(--gym-text)]">{result.ownerUsername}</span>
            </div>
          </Card>
        </div>

        <div className="no-print surface-card sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div className="text-xs font-semibold text-[var(--gym-text-muted)]">{t('setup.completionStepEnter')}</div>
          <Button type="button" size="lg" onClick={onContinue}>
            <span>{t('setup.enterApp')}</span>
            <NextArrow className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
