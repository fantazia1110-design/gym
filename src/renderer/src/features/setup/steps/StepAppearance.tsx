import type { CSSProperties } from 'react';
import { CheckCircle2, Contrast, Moon, Sun } from 'lucide-react';
import { getBuiltInTheme, type DensityKey } from '@shared/design-tokens';
import type { Locale } from '@shared/i18n/messages';
import type { ThemeOptionDto } from '@shared/ipc/contracts';
import { Checkbox, Field, FormSection, SelectInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';
import { useTheme } from '@renderer/theme/ThemeProvider';

export function StepAppearance({ themes }: { themes: ThemeOptionDto[] }) {
  const { t, locale, setLocale } = useI18n();
  const { themeKey, density, setThemeKey, setDensity, mouseEffectsEnabled, setMouseEffectsEnabled } = useTheme();

  return (
    <div className="space-y-5">
      <FormSection title={t('setup.densityLanguageSection')}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label={t('setup.uiLanguage')} htmlFor="wizard-locale">
            <SelectInput id="wizard-locale" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </SelectInput>
          </Field>
          <Field label={t('setup.density')} htmlFor="wizard-density">
            <SelectInput id="wizard-density" value={density} onChange={(e) => setDensity(e.target.value as DensityKey)}>
              <option value="comfortable">{t('setup.density.comfortable')}</option>
              <option value="compact">{t('setup.density.compact')}</option>
              <option value="spacious">{t('setup.density.spacious')}</option>
            </SelectInput>
          </Field>
        </div>
      </FormSection>

      <div className="space-y-3 border-t border-[var(--gym-border)] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[0.85rem] font-bold">{t('setup.theme')}</h3>
          <span className="text-[0.8125rem] text-[var(--gym-text-muted)]">{t('setup.appearanceLiveHint')}</span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label={t('setup.theme')}>
          {themes.map((opt) => {
            const def = getBuiltInTheme(opt.key);
            const selected = themeKey === opt.key;
            const style = {
              '--sw-bg': def.colors.bg,
              '--sw-surface': def.colors.surface,
              '--sw-primary': def.colors.primary,
              '--sw-accent': def.colors.accent,
              '--sw-border': def.colors.border,
            } as CSSProperties;
            const ModeIcon = opt.key === 'high-contrast' ? Contrast : opt.mode === 'dark' ? Moon : Sun;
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
                  'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-[calc(var(--gym-radius-card)-6px)] border p-2 text-start transition-[border-color,background-color]',
                  selected
                    ? 'border-[var(--gym-primary)] bg-[var(--gym-primary-soft)]'
                    : 'border-[var(--gym-border)] bg-[var(--gym-surface)] hover:border-[var(--gym-border-strong)]',
                )}
              >
                {/* Compact real-token swatch: canvas + surface + primary + accent. */}
                <span
                  aria-hidden="true"
                  className="flex size-9 shrink-0 flex-wrap overflow-hidden rounded-md border border-[var(--sw-border)] bg-[var(--sw-bg)] p-1 gap-1"
                >
                  <span className="h-3.5 w-full rounded-[3px] border border-[var(--sw-border)] bg-[var(--sw-surface)]" />
                  <span className="h-3 w-[calc(55%-2px)] rounded-[3px] bg-[var(--sw-primary)]" />
                  <span className="h-3 flex-1 rounded-[3px] bg-[var(--sw-accent)]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block whitespace-normal break-words text-[0.82rem] font-semibold">{locale === 'ar' ? opt.nameAr : opt.name}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-[0.8125rem] text-[var(--gym-text-muted)]">
                    <ModeIcon aria-hidden="true" className="size-3 shrink-0" />
                    <span>{t(opt.mode === 'dark' ? 'theme.mode.dark' : 'theme.mode.light')}</span>
                  </span>
                </span>
                {selected ? <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-[var(--gym-primary-text)]" /> : null}
              </button>
            );
          })}
        </div>

        <Checkbox
          framed
          checked={mouseEffectsEnabled}
          label={t('home.mouseEffects')}
          description={t('home.mouseEffectsHint')}
          onChange={(event) => setMouseEffectsEnabled(event.currentTarget.checked)}
        />
      </div>
    </div>
  );
}
