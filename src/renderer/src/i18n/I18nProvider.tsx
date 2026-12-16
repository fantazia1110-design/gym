import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { type Locale, type MessageKey, translate } from '@shared/i18n/messages';

interface I18nContextValue {
  locale: Locale;
  dir: 'rtl' | 'ltr';
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ initialLocale = 'ar', children }: { initialLocale?: Locale; children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const dir: 'rtl' | 'ltr' = locale === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => {
      if (!vars) return translate(locale, key);
      const style = document.documentElement.dataset['digitStyle'];
      const numberingSystem = style === 'arabic' ? 'arab' : 'latn';
      const numberLocale = `${locale === 'ar' ? 'ar-EG' : 'en-US'}-u-nu-${numberingSystem}`;
      const localizedVars = Object.fromEntries(Object.entries(vars).map(([name, value]) => [
        name,
        typeof value === 'number'
          ? new Intl.NumberFormat(numberLocale, { useGrouping: false, maximumFractionDigits: 20 }).format(value)
          : value,
      ]));
      return translate(locale, key, localizedVars);
    },
    [locale],
  );
  const value = useMemo(() => ({ locale, dir, setLocale, t }), [locale, dir, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
