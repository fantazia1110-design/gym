import type { CSSProperties } from 'react';
import { CheckCircle2, Languages, Moon, Rows3, Sparkles, Sun } from 'lucide-react';
import { getBuiltInTheme, type DensityKey } from '@shared/design-tokens';
import type { Locale } from '@shared/i18n/messages';
import type { ThemeOptionDto } from '@shared/ipc/contracts';
import { Field, FormSection, SelectInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';
import { useTheme } from '@renderer/theme/ThemeProvider';

const MINI_BARS = [42, 68, 52, 86, 64] as const;

export function StepAppearance({ themes }: { themes: ThemeOptionDto[] }) {
  const { t, locale, setLocale } = useI18n();
  const { themeKey, density, setThemeKey, setDensity } = useTheme();

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5 rounded-[var(--gym-radius-input)] border border-[rgb(var(--gym-primary-rgb)/0.28)] bg-[var(--gym-primary-soft)] px-3.5 py-2.5 text-xs font-semibold">
        <Sparkles aria-hidden="true" className="size-4 shrink-0 text-[var(--gym-primary-text)]" />
        <span>{t('setup.appearanceLiveHint')}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label={t('setup.theme')}>
        {themes.map((opt) => {
          const def = getBuiltInTheme(opt.key);
          const selected = themeKey === opt.key;
          const style = {
            '--sw-bg': def.colors.bg,
            '--sw-surface': def.colors.surface,
            '--sw-surface-alt': def.colors.surfaceAlt,
            '--sw-primary': def.colors.primary,
            '--sw-primary-fg': def.colors.primaryForeground,
            '--sw-accent': def.colors.accent,
            '--sw-text': def.colors.text,
            '--sw-muted': def.colors.textMuted,
            '--sw-border': def.colors.border,
            '--sw-sidebar': def.colors.sidebarBg,
          } as CSSProperties;
          const ModeIcon = opt.mode === 'dark' ? Moon : Sun;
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
                'card-interactive group cursor-pointer overflow-hidden rounded-[var(--gym-radius-card)] border-2 p-2 text-start',
                selected
                  ? 'border-[var(--gym-primary)] bg-[var(--gym-primary-soft)] shadow-[0_12px_28px_-16px_rgb(var(--gym-primary-rgb)/0.75)]'
                  : 'border-[var(--gym-border)] bg-[var(--gym-surface)] hover:border-[var(--gym-border-strong)]',
              )}
            >
              {/* Miniature real app-shell preview rendered from the preset's own token colors. */}
              <div aria-hidden="true" className="flex h-20 overflow-hidden rounded-[calc(var(--gym-radius-card)-6px)] border border-[var(--sw-border)] bg-[var(--sw-bg)]">
                <div className="flex w-9 flex-col items-center gap-1.5 border-e border-[var(--sw-border)] bg-[var(--sw-sidebar)] p-1.5">
                  <span className="mb-1 size-4 rounded-[5px] bg-[var(--sw-primary)]" />
                  <span className="h-1.5 w-full rounded-full bg-[var(--sw-primary)]" />
                  <span className="h-1.5 w-4/5 rounded-full bg-[var(--sw-muted)] opacity-40" />
                  <span className="h-1.5 w-4/5 rounded-full bg-[var(--sw-muted)] opacity-40" />
                  <span className="h-1.5 w-4/5 rounded-full bg-[var(--sw-muted)] opacity-40" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="space-y-1">
                      <div className="h-1.5 w-12 rounded-full bg-[var(--sw-text)]" />
                      <div className="h-1 w-8 rounded-full bg-[var(--sw-muted)] opacity-60" />
                    </div>
                    <span className="h-3.5 w-8 rounded-full bg-[var(--sw-primary)]" />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="rounded-[5px] border border-[var(--sw-border)] bg-[var(--sw-surface)] p-1.5">
                      <div className="h-1 w-6 rounded-full bg-[var(--sw-muted)] opacity-60" />
                      <div className="mt-1 h-2 w-9 rounded-full bg-[var(--sw-primary)]" />
                    </div>
                    <div className="rounded-[5px] border border-[var(--sw-border)] bg-[var(--sw-surface)] p-1.5">
                      <div className="h-1 w-6 rounded-full bg-[var(--sw-muted)] opacity-60" />
                      <div className="mt-1 h-2 w-9 rounded-full bg-[var(--sw-accent)]" />
                    </div>
                  </div>
                  <div className="flex min-h-4 flex-1 items-end gap-1 rounded-[5px] border border-[var(--sw-border)] bg-[var(--sw-surface)] px-1.5 pt-1 pb-1">
                    {MINI_BARS.map((h, i) => (
                      <span
                        key={i}
                        style={{ height: `${h}%` }}
                        className={cn('flex-1 rounded-t-[2px]', i === 3 ? 'bg-[var(--sw-accent)]' : 'bg-[var(--sw-primary)]', i !== 3 && 'opacity-75')}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 px-1 pt-2 pb-0.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">{locale === 'ar' ? opt.nameAr : opt.name}</div>
                  <div dir="ltr" className="truncate text-start font-mono text-[10px] text-[var(--gym-text-muted)]">{opt.name}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--gym-border)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--gym-text-muted)]">
                    <ModeIcon className="size-3" />
                    {t(opt.mode === 'dark' ? 'theme.mode.dark' : 'theme.mode.light')}
                  </span>
                  {selected ? <CheckCircle2 className="size-4 text-[var(--gym-primary-text)]" /> : null}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <FormSection icon={Rows3} title={t('setup.densityLanguageSection')}>
        <div className="grid gap-3.5 md:grid-cols-2">
          <Field label={t('setup.density')} htmlFor="wizard-density" labelAside={<Rows3 aria-hidden="true" className="size-3.5 text-[var(--gym-text-muted)]" />}>
            <SelectInput id="wizard-density" value={density} onChange={(e) => setDensity(e.target.value as DensityKey)}>
              <option value="comfortable">{t('setup.density.comfortable')}</option>
              <option value="compact">{t('setup.density.compact')}</option>
              <option value="spacious">{t('setup.density.spacious')}</option>
            </SelectInput>
          </Field>
          <Field label={t('setup.uiLanguage')} htmlFor="wizard-locale" labelAside={<Languages aria-hidden="true" className="size-3.5 text-[var(--gym-text-muted)]" />}>
            <SelectInput id="wizard-locale" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </SelectInput>
          </Field>
        </div>
      </FormSection>
    </div>
  );
}
