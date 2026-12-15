import { BrandMark } from './brand';
import { EditMenu } from './EditMenu';
import { useI18n } from '@renderer/i18n/I18nProvider';

export function WindowHeader() {
  const { t, locale } = useI18n();
  const hasNativeWindowControls = window.gym?.platform === 'win32';

  return (
    <header
      dir="ltr"
      aria-label={locale === 'ar' ? 'شريط نافذة التطبيق' : 'Application window header'}
      className="app-window-titlebar sticky top-0 z-[1500] flex h-9 shrink-0 items-center border-b border-[var(--gym-border)] bg-[var(--gym-topbar-bg)] px-2.5 text-[var(--gym-text)]"
    >
      <div className="app-window-no-drag relative z-10 flex min-w-0 items-center gap-2">
        <BrandMark size={21} />
        <span className="max-w-[min(42vw,24rem)] truncate text-xs font-bold">{t('app.name')}</span>
        <EditMenu locale={locale} />
      </div>
      {hasNativeWindowControls ? <div className="ms-auto h-full w-36 shrink-0" aria-hidden="true" /> : null}
    </header>
  );
}
