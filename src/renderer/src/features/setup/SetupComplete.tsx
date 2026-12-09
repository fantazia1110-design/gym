import { useState } from 'react';
import type { FirstRunResultDto } from '@shared/ipc/contracts';
import { Alert, Badge, Button, Card } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';

export function SetupComplete({ result, onContinue }: { result: FirstRunResultDto; onContinue: () => void }) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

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

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 py-8">
      <Alert tone="success" title={t('setup.completeTitle')}>
        {t('setup.completeBody')}
      </Alert>

      {result.recoveryKey ? (
        <Card className="space-y-4 border-2 border-[var(--gym-warning-solid)]">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--gym-warning)]">{t('setup.recoveryTitle')}</h2>
            <p className="text-sm text-[var(--gym-text-muted)]">{t('setup.recoveryBody')}</p>
          </div>
          <output
            aria-label={t('setup.recoveryTitle')}
            dir="ltr"
            className="block select-all rounded-[var(--gym-radius-input)] border border-[var(--gym-border-strong)] bg-[var(--gym-surface-alt)] px-4 py-3 text-center font-mono text-base font-bold tracking-wider break-all text-[var(--gym-text)]"
          >
            {result.recoveryKey}
          </output>
          <div className="no-print flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => void copyKey()}>
              {copied ? t('setup.copied') : t('setup.copyRecovery')}
            </Button>
            <Button type="button" variant="outline" onClick={() => window.print()}>
              {t('setup.printRecovery')}
            </Button>
          </div>
          {copyError ? (
            <p role="alert" className="no-print text-xs text-[var(--gym-warning)]">
              {locale === 'ar' ? 'تعذّر النسخ التلقائي؛ حدّد المفتاح أعلاه وانسخه يدويًا.' : 'Clipboard unavailable; select and copy the key above manually.'}
            </p>
          ) : null}
        </Card>
      ) : (
        <Alert tone="info">
          {locale === 'ar'
            ? 'سبق إصدار مفتاح الاسترداد في المحاولة الأولى ولم يُعَد إصداره. استخدم المفتاح الذي حفظته سابقًا.'
            : 'The recovery key was already issued on the first attempt and was not reissued. Use the key you saved previously.'}
        </Alert>
      )}

      <Card className="no-print space-y-3">
        <h3 className="text-sm font-bold">{t('setup.step4.title')}</h3>
        <div className="flex flex-wrap gap-2">
          <Badge tone={result.backup.integrityOk ? 'success' : 'danger'}>integrity_check: {result.backup.integrityOk ? 'OK' : 'FAILED'}</Badge>
          <Badge tone={result.backup.foreignKeysOk ? 'success' : 'danger'}>foreign_key_check: {result.backup.foreignKeysOk ? 'OK' : 'FAILED'}</Badge>
          <Badge tone="info">Schema v{result.backup.dbSchemaVersion}</Badge>
          <Badge tone="neutral" className="tabular-nums">{(result.backup.sizeBytes / 1024).toFixed(1)} KiB · {result.backup.durationMs.toFixed(1)} ms</Badge>
        </div>
        <div className="space-y-1 text-xs">
          <div className="font-semibold text-[var(--gym-text-muted)]">{t('setup.backupFile')}</div>
          <div dir="ltr" className="break-all font-mono text-[var(--gym-text)]">{result.backup.filePath}</div>
          <div className="pt-2 font-semibold text-[var(--gym-text-muted)]">{t('setup.backupHash')}</div>
          <div dir="ltr" data-testid="backup-sha256" className="break-all font-mono text-[var(--gym-text)]">{result.backup.sha256}</div>
        </div>
        <div className="text-xs text-[var(--gym-text-muted)]">
          {locale === 'ar' ? 'اسم المالك: ' : 'Owner username: '}<span dir="ltr" className="font-mono font-semibold">{result.ownerUsername}</span>
        </div>
      </Card>

      <div className="no-print flex justify-end">
        <Button type="button" size="lg" onClick={onContinue}>{t('setup.enterApp')}</Button>
      </div>
    </div>
  );
}
