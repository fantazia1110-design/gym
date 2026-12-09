import { useCallback, useEffect, useState } from 'react';
import { fetchPreviewInfo, previewDownloadUrl, resetPreviewData, type PreviewInfo } from './browser-preview';

/** Dev-only trial toolbar; never included in production bundles. */
export function PreviewBar() {
  const [info, setInfo] = useState<PreviewInfo | null>(null);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setInfo(await fetchPreviewInfo());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 4000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const reset = async () => {
    const ok = window.confirm(
      'إعادة ضبط بيانات التجربة المعزولة فقط؟ سيعود معالج أول تشغيل من الخطوة 1.\nReset isolated browser-trial data and restart the 5-step wizard?',
    );
    if (!ok) return;
    setResetting(true);
    try {
      await resetPreviewData();
      window.location.reload();
    } catch {
      setError(true);
      setResetting(false);
    }
  };

  return (
    <div className="flex h-10 items-center justify-between gap-2 border-b border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-3 text-[11px] text-[var(--gym-text)]">
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--gym-info-solid)] bg-[var(--gym-info-soft)] px-2 py-0.5 font-bold text-[var(--gym-info)]">
          تجربة متصفح · Browser trial
        </span>
        <span className="truncate text-[var(--gym-text-muted)]">
          {error
            ? 'خدمات المعاينة تُعيد التشغيل… / Preview services restarting…'
            : info?.setupCompleted
              ? `SQLite + Main فعليان · ${info.backupCount} backup(s) · بيانات معزولة (.tmp/browser-preview)`
              : 'SQLite + Argon2id + Backup فعلية · بيانات معزولة قابلة لإعادة الضبط'}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {info?.latestVerified ? (
          <>
            <a
              href={previewDownloadUrl(info.latestVerified.id, 'sqlite')}
              className="rounded-[var(--gym-radius-input)] border border-[var(--gym-border-strong)] px-2 py-1 font-semibold hover:bg-[var(--gym-surface)]"
            >
              تنزيل النسخة .sqlite
            </a>
            <a
              href={previewDownloadUrl(info.latestVerified.id, 'manifest')}
              className="hidden rounded-[var(--gym-radius-input)] border border-[var(--gym-border-strong)] px-2 py-1 font-semibold hover:bg-[var(--gym-surface)] sm:inline-block"
            >
              manifest
            </a>
          </>
        ) : null}
        <button
          type="button"
          disabled={resetting}
          onClick={() => void reset()}
          className="cursor-pointer rounded-[var(--gym-radius-input)] border border-[var(--gym-danger-solid)] px-2 py-1 font-semibold text-[var(--gym-danger)] hover:bg-[var(--gym-danger-soft)] disabled:opacity-60"
        >
          {resetting ? '…' : 'إعادة ضبط التجربة / Reset'}
        </button>
      </div>
    </div>
  );
}
