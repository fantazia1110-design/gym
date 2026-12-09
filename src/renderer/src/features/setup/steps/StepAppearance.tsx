import type { CSSProperties } from 'react';
import { getBuiltInTheme, type DensityKey } from '@shared/design-tokens';
import type { Locale } from '@shared/i18n/messages';
import type { ThemeOptionDto } from '@shared/ipc/contracts';
import { Field, SelectInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';
import { useTheme } from '@renderer/theme/ThemeProvider';

export function StepAppearance({ themes }: { themes: ThemeOptionDto[] }) {
  const { t, locale, setLocale } = useI18n();
  const { themeKey, density, setThemeKey, setDensity } = useTheme();

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label={t('setup.theme')}>
        {themes.map((opt) => {
          const def = getBuiltInTheme(opt.key);
          const selected = themeKey === opt.key;
          const style = {
            '--sw-bg': def.colors.bg,
            '--sw-surface': def.colors.surface,
            '--sw-primary': def.colors.primary,
            '--sw-text': def.colors.text,
            '--sw-border': def.colors.borderStrong,
          } as CSSProperties;
          return (
            <button
              key={opt.key}
              type="button"
              role="radio"
              aria-label={opt.nameAr === opt.name ? opt.name : `${opt.nameAr} — ${opt.name}`}
              aria-checked={selected}
              onClick={() => setThemeKey(opt.key)}
              style={style}
              className={cn(
                'cursor-pointer rounded-[var(--gym-radius-card)] border-2 p-3 text-start transition-[border-color,transform] duration-(--gym-duration-fast)',
                selected ? 'border-[var(--gym-primary)] bg-[var(--gym-primary-soft)]' : 'border-[var(--gym-border)] bg-[var(--gym-surface)] hover:border-[var(--gym-border-strong)]',
              )}
            >
              <div className="mb-3 flex h-16 items-end gap-1.5 rounded-[var(--gym-radius-input)] border border-[var(--sw-border)] bg-[var(--sw-bg)] p-2">
                <div className="h-full w-5 rounded-sm bg-[var(--sw-primary)]" />
                <div className="flex-1 space-y-1.5 rounded-sm border border-[var(--sw-border)] bg-[var(--sw-surface)] p-1.5">
                  <div className="h-2 w-3/4 rounded-full bg-[var(--sw-text)]" />
                  <div className="h-2 w-1/2 rounded-full bg-[var(--sw-primary)]" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold">{locale === 'ar' ? opt.nameAr : opt.name}</span>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--gym-text-muted)]">{opt.mode}</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t('setup.density')} htmlFor="wizard-density">
          <SelectInput id="wizard-density" value={density} onChange={(e) => setDensity(e.target.value as DensityKey)}>
            <option value="comfortable">{t('setup.density.comfortable')}</option>
            <option value="compact">{t('setup.density.compact')}</option>
            <option value="spacious">{t('setup.density.spacious')}</option>
          </SelectInput>
        </Field>
        <Field label={t('setup.uiLanguage')} htmlFor="wizard-locale">
          <SelectInput id="wizard-locale" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
            <option value="ar">العربية (RTL)</option>
            <option value="en">English (LTR)</option>
          </SelectInput>
        </Field>
      </div>
    </div>
  );
}
