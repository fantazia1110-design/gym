import { useCallback, useEffect, useState } from 'react';
import { Database, FileJson, FlaskConical, RotateCcw } from 'lucide-react';
import { StatusDot } from '@renderer/components/ui';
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

  const linkClass =
    'inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--gym-border-strong)] bg-[var(--gym-surface)] px-2.5 py-1 font-semibold transition-colors hover:border-[var(--gym-primary)] hover:bg-[var(--gym-primary-soft)]';

  return (
    <div className="no-print flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--gym-border)] bg-[rgb(var(--gym-surface-rgb)/0.92)] px-3 py-1.5 text-[11px] text-[var(--gym-text)] backdrop-blur">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[rgb(var(--gym-info-rgb)/0.4)] bg-[var(--gym-info-soft)] px-2.5 py-0.5 font-bold text-[var(--gym-info)]">
          <FlaskConical aria-hidden="true" className="size-3" />
          تجربة متصفح · Browser trial
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[var(--gym-text-muted)]">
          <StatusDot tone={error ? 'warning' : 'success'} pulse={!error} />
          {error ? (
            <span className="truncate">إعادة تشغيل الخدمات… / Restarting…</span>
          ) : (
            <>
              <span className="hidden truncate md:inline">
                {info?.setupCompleted ? (
                  <>
                    <bdi dir="ltr" className="font-mono">SQLite + Main</bdi>
                    {' فعليان · '}
                    <bdi dir="ltr" className="font-mono">{info.backupCount} backup(s)</bdi>
                    {' · معزولة في '}
                    <bdi dir="ltr" className="font-mono">.tmp/browser-preview</bdi>
                  </>
                ) : (
                  <>
                    <bdi dir="ltr" className="font-mono">SQLite + Argon2id</bdi>
                    {' فعليان · بيانات معزولة قابلة لإعادة الضبط'}
                  </>
                )}
              </span>
              <span className="text-[10px] font-semibold md:hidden">{info?.setupCompleted ? `${info.backupCount} نسخة` : 'بيانات معزولة'}</span>
            </>
          )}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {info?.latestVerified ? (
          <>
            <a href={previewDownloadUrl(info.latestVerified.id, 'sqlite')} className={linkClass}>
              <Database aria-hidden="true" className="size-3" />
              تنزيل النسخة .sqlite
            </a>
            <a href={previewDownloadUrl(info.latestVerified.id, 'manifest')} className={`${linkClass} hidden sm:inline-flex`}>
              <FileJson aria-hidden="true" className="size-3" />
              manifest
            </a>
          </>
        ) : null}
        <button
          type="button"
          disabled={resetting}
          onClick={() => void reset()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[rgb(var(--gym-danger-rgb)/0.45)] px-2.5 py-1 font-semibold text-[var(--gym-danger)] transition-colors hover:bg-[var(--gym-danger-soft)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RotateCcw aria-hidden="true" className={resetting ? 'size-3 animate-spin' : 'size-3'} />
          {resetting ? '…' : <><span className="sm:hidden">ضبط</span><span className="hidden sm:inline">إعادة ضبط التجربة / Reset</span></>}
        </button>
      </div>
    </div>
  );
}
