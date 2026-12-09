import type { ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Database,
  Globe,
  Palette,
  ShieldCheck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { WizardStepNumber } from '@shared/setup/wizard';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';
import { Button } from './button';

/**
 * Token-driven product mark: primary -> primary-active tile keeps audited primaryForeground contrast,
 * with a non-textual accent pulse detail. No hard-coded colors.
 */
export function BrandMark({ className, size = 40 }: { className?: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] text-[var(--gym-primary-foreground)]',
        'bg-[linear-gradient(140deg,var(--gym-primary),var(--gym-primary-active))]',
        'shadow-[0_8px_20px_-8px_rgb(var(--gym-primary-rgb)/0.65),inset_0_1px_0_rgb(255_255_255/0.25)]',
        'ring-1 ring-[rgb(var(--gym-primary-rgb)/0.35)]',
        className,
      )}
    >
      <svg viewBox="0 0 40 40" width={size * 0.64} height={size * 0.64} fill="none" className="relative">
        <rect x="5" y="13.5" width="4" height="13" rx="1.6" fill="currentColor" opacity="0.78" />
        <rect x="31" y="13.5" width="4" height="13" rx="1.6" fill="currentColor" opacity="0.78" />
        <rect x="10.5" y="10" width="4.2" height="20" rx="1.8" fill="currentColor" />
        <rect x="25.3" y="10" width="4.2" height="20" rx="1.8" fill="currentColor" />
        <rect x="14.7" y="17.8" width="10.6" height="4.4" rx="1.6" fill="currentColor" />
      </svg>
    </span>
  );
}

export function BrandLockup({
  title,
  subtitle,
  size = 40,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  size?: number;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <BrandMark size={size} />
      <div className="min-w-0">
        <div className="truncate text-sm leading-tight font-bold text-[var(--gym-text)]">{title}</div>
        {subtitle ? <div className="mt-1 truncate text-xs text-[var(--gym-text-muted)]">{subtitle}</div> : null}
      </div>
    </div>
  );
}

export function LanguageToggle({ className }: { className?: string }) {
  const { t, locale, setLocale } = useI18n();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn('rounded-full', className)}
      onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
    >
      <Globe className="size-3.5" aria-hidden="true" />
      <span>{t('common.language')}</span>
    </Button>
  );
}

export function NextArrow({ className }: { className?: string }) {
  return <ArrowRight aria-hidden="true" className={cn('icon-token rtl-flip', className)} />;
}

export function BackArrow({ className }: { className?: string }) {
  return <ArrowLeft aria-hidden="true" className={cn('icon-token rtl-flip', className)} />;
}

export const STEP_ICONS: Record<WizardStepNumber, LucideIcon> = {
  1: Building2,
  2: ShieldCheck,
  3: Wallet,
  4: Database,
  5: Palette,
};
