import { DatabaseBackup, LogIn, UserRoundPlus } from 'lucide-react';
import { Alert, BrandLockup, Button, Card, LanguageToggle } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { useState } from 'react';

export function LocalAccountWelcome({ onCreateAccount }: { onCreateAccount: () => void }) {
  const { t } = useI18n();
  const [checkingOldAccount, setCheckingOldAccount] = useState(false);

  return (
    <div className="app-canvas flex min-h-full items-center justify-center px-4 py-8">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <header className="flex items-center justify-between gap-3">
          <BrandLockup title={t('app.name')} size={38} />
          <LanguageToggle />
        </header>

        <Card className="space-y-5 p-5 sm:p-7">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--gym-primary-text)]">GYMORA</p>
            <h1 className="text-2xl font-extrabold tracking-tight">{t('setup.accountChoiceTitle')}</h1>
            <p className="max-w-xl text-sm leading-relaxed text-[var(--gym-text-muted)]">{t('setup.accountChoiceBody')}</p>
          </div>

          {checkingOldAccount ? (
            <Alert tone="warning" title={t('setup.accountExistingNotFound')}>
              {t('setup.accountExistingNotFoundHint')}
            </Alert>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              className="surface-card flex min-h-36 flex-col items-start gap-3 p-4 text-start transition hover:border-[var(--gym-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gym-primary)]"
              onClick={() => setCheckingOldAccount(true)}
            >
              <span className="icon-tile size-10 text-[var(--gym-primary-text)]"><LogIn aria-hidden="true" className="size-5" /></span>
              <span className="space-y-1">
                <span className="block text-sm font-bold">{t('setup.accountExisting')}</span>
                <span className="block text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.accountExistingShort')}</span>
              </span>
            </button>

            <button
              type="button"
              className="surface-card flex min-h-36 flex-col items-start gap-3 border-[rgb(var(--gym-primary-rgb)/0.4)] p-4 text-start transition hover:border-[var(--gym-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gym-primary)]"
              onClick={onCreateAccount}
            >
              <span className="icon-tile size-10 bg-[var(--gym-primary)] text-[var(--gym-primary-foreground)]"><UserRoundPlus aria-hidden="true" className="size-5" /></span>
              <span className="space-y-1">
                <span className="block text-sm font-bold">{t('setup.accountNew')}</span>
                <span className="block text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.accountNewShort')}</span>
              </span>
            </button>
          </div>

          {checkingOldAccount ? (
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--gym-border)] pt-3">
              <Button type="button" variant="outline" onClick={() => setCheckingOldAccount(false)}>
                <span>{t('setup.accountBack')}</span>
              </Button>
              <Button type="button" onClick={onCreateAccount}>
                <DatabaseBackup aria-hidden="true" className="size-4" />
                <span>{t('setup.accountContinueNew')}</span>
              </Button>
            </div>
          ) : null}
        </Card>

        <p className="text-center text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.accountLocalNote')}</p>
      </div>
    </div>
  );
}
