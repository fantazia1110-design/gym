import { useI18n } from '@renderer/i18n/I18nProvider';

export function UpdateErrorNotice() {
  const { t } = useI18n();
  return (
    <p role="alert" className="rounded-lg border border-[var(--gym-border)] p-3 text-sm text-[var(--gym-text-muted)]">
      {t('home.updateErrorMessage')}
    </p>
  );
}
