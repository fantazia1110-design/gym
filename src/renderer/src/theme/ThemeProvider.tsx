import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  applyThemeToElement,
  getBuiltInTheme,
  getDefaultTheme,
  type DensityKey,
  type ThemeDefinition,
} from '@shared/design-tokens';

interface ThemeContextValue {
  theme: ThemeDefinition;
  themeKey: string;
  density: DensityKey;
  setThemeKey: (key: string) => void;
  setDensity: (density: DensityKey) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function systemPrefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

export function ThemeProvider({
  initialThemeKey,
  initialDensity = 'comfortable',
  children,
}: {
  initialThemeKey?: string;
  initialDensity?: DensityKey;
  children: ReactNode;
}) {
  const [themeKey, setThemeKeyState] = useState(initialThemeKey ?? getDefaultTheme('dark').key);
  const [density, setDensity] = useState<DensityKey>(initialDensity);
  const [reduced, setReduced] = useState(systemPrefersReducedMotion);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const theme = useMemo(() => {
    let base: ThemeDefinition;
    try {
      base = getBuiltInTheme(themeKey);
    } catch {
      base = getDefaultTheme('dark');
    }
    return { ...base, appearance: { ...base.appearance, density } };
  }, [themeKey, density]);

  useEffect(() => {
    applyThemeToElement(document.documentElement, theme, reduced);
  }, [theme, reduced]);

  const setThemeKey = useCallback((key: string) => setThemeKeyState(key), []);
  const value = useMemo(() => ({ theme, themeKey: theme.key, density, setThemeKey, setDensity }), [theme, density, setThemeKey]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
