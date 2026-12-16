import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  applyThemeToElement,
  getBuiltInTheme,
  getDefaultTheme,
  type DensityKey,
  type ThemeDefinition,
} from '@shared/design-tokens';

export type TypographySettings = {
  arabicFont: 'cairo' | 'tajawal' | 'almarai' | 'noto-sans-arabic' | 'system';
  englishFont: 'inter' | 'roboto' | 'manrope' | 'lato' | 'cairo' | 'system';
  numericFont: 'inter' | 'roboto' | 'manrope' | 'roboto-mono' | 'ibm-plex-mono' | 'system';
  digitStyle: 'arabic' | 'english';
  fontSizeLargePx: number;
  fontSizeSmallPx: number;
  lineHeight: 'compact' | 'comfortable' | 'relaxed';
  tableStyle: 'plain' | 'striped' | 'grid';
  tableAlign: 'start' | 'center';
};

const DEFAULT_TYPOGRAPHY: TypographySettings = {
  arabicFont: 'cairo',
  englishFont: 'inter',
  numericFont: 'inter',
  digitStyle: 'english',
  fontSizeLargePx: 16,
  fontSizeSmallPx: 13,
  lineHeight: 'comfortable',
  tableStyle: 'striped',
  tableAlign: 'center',
};
const TYPOGRAPHY_STORAGE_KEY = 'gym.ui-typography.v2';
const MOUSE_EFFECTS_STORAGE_KEY = 'gym.ui-mouse-effects.v1';
type TypographyKey = keyof TypographySettings;

function readMouseEffectsEnabled(): boolean {
  try {
    const stored = localStorage.getItem(MOUSE_EFFECTS_STORAGE_KEY);
    return stored === null || stored !== 'false';
  } catch {
    return true;
  }
}

function readTypography(): TypographySettings {
  try {
    const raw = localStorage.getItem(TYPOGRAPHY_STORAGE_KEY);
    if (!raw) return DEFAULT_TYPOGRAPHY;
    const value = JSON.parse(raw) as Partial<TypographySettings> & { fontSizePx?: number };
    return {
      arabicFont: value.arabicFont === 'tajawal' || value.arabicFont === 'almarai' || value.arabicFont === 'noto-sans-arabic' || value.arabicFont === 'system' ? value.arabicFont : 'cairo',
      englishFont: value.englishFont === 'roboto' || value.englishFont === 'manrope' || value.englishFont === 'lato' || value.englishFont === 'cairo' || value.englishFont === 'system' ? value.englishFont : 'inter',
      numericFont: value.numericFont === 'roboto' || value.numericFont === 'manrope' || value.numericFont === 'roboto-mono' || value.numericFont === 'ibm-plex-mono' || value.numericFont === 'system' ? value.numericFont : 'inter',
      // Migrate the former locale-following option to English digits as the new default.
      digitStyle: value.digitStyle === 'arabic' ? 'arabic' : 'english',
      fontSizeLargePx: typeof value.fontSizeLargePx === 'number' && Number.isInteger(value.fontSizeLargePx)
        ? Math.max(16, Math.min(24, value.fontSizeLargePx))
        : typeof value.fontSizePx === 'number' && Number.isInteger(value.fontSizePx)
          ? Math.max(16, Math.min(24, value.fontSizePx))
          : DEFAULT_TYPOGRAPHY.fontSizeLargePx,
      fontSizeSmallPx: typeof value.fontSizeSmallPx === 'number' && Number.isInteger(value.fontSizeSmallPx)
        ? Math.max(12, Math.min(15, value.fontSizeSmallPx))
        : typeof value.fontSizePx === 'number' && Number.isInteger(value.fontSizePx)
          ? Math.max(12, Math.min(15, Math.round(value.fontSizePx * 0.85)))
          : DEFAULT_TYPOGRAPHY.fontSizeSmallPx,
      lineHeight: value.lineHeight === 'compact' || value.lineHeight === 'relaxed' ? value.lineHeight : 'comfortable',
      tableStyle: value.tableStyle === 'plain' || value.tableStyle === 'grid' ? value.tableStyle : 'striped',
      tableAlign: value.tableAlign === 'center' ? 'center' : 'start',
    };
  } catch {
    return DEFAULT_TYPOGRAPHY;
  }
}

interface ThemeContextValue {
  theme: ThemeDefinition;
  themeKey: string;
  density: DensityKey;
  typography: TypographySettings;
  mouseEffectsEnabled: boolean;
  setMouseEffectsEnabled: (enabled: boolean) => void;
  setThemeKey: (key: string) => void;
  setDensity: (density: DensityKey) => void;
  setTypography: <K extends TypographyKey>(key: K, value: TypographySettings[K]) => void;
  resetTypography: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function systemPrefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

const FONT_STACKS = {
  cairo: "'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif",
  tajawal: "'Tajawal', 'Cairo', 'Segoe UI', sans-serif",
  almarai: "'Almarai', 'Cairo', 'Segoe UI', sans-serif",
  'noto-sans-arabic': "'Noto Sans Arabic', 'Cairo', 'Segoe UI', sans-serif",
  inter: "'Inter', 'Segoe UI', Arial, sans-serif",
  roboto: "'Roboto', 'Segoe UI', Arial, sans-serif",
  manrope: "'Manrope', 'Segoe UI', Arial, sans-serif",
  lato: "'Lato', 'Segoe UI', Arial, sans-serif",
  'roboto-mono': "'Roboto Mono', 'Cairo', monospace",
  'ibm-plex-mono': "'IBM Plex Mono', 'Cairo', monospace",
  system: "'Segoe UI', Tahoma, Arial, sans-serif",
} as const;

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
  const [typography, setTypographyState] = useState<TypographySettings>(readTypography);
  const [mouseEffectsEnabled, setMouseEffectsEnabled] = useState(readMouseEffectsEnabled);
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
    const root = document.documentElement;
    applyThemeToElement(root, theme, reduced);
    root.style.setProperty('--gym-font-arabic', FONT_STACKS[typography.arabicFont]);
    root.style.setProperty('--gym-font-english', FONT_STACKS[typography.englishFont]);
    root.style.setProperty('--gym-font-numeric', FONT_STACKS[typography.numericFont]);
    root.dataset['digitStyle'] = typography.digitStyle;
    root.style.setProperty('--gym-font-size-large', `${typography.fontSizeLargePx}px`);
    root.style.setProperty('--gym-font-size-small', `${typography.fontSizeSmallPx}px`);
    root.style.setProperty('--gym-font-size', `${typography.fontSizeLargePx}px`);
    root.style.setProperty('--gym-body-line-height', typography.lineHeight === 'compact' ? '1.42' : typography.lineHeight === 'relaxed' ? '1.8' : '1.6');
    root.dataset['tableStyle'] = typography.tableStyle;
    root.dataset['tableAlign'] = typography.tableAlign;
  }, [theme, reduced, typography]);

  useEffect(() => {
    try { localStorage.setItem(TYPOGRAPHY_STORAGE_KEY, JSON.stringify(typography)); } catch { /* Private browsing can disable storage; live settings still work. */ }
  }, [typography]);

  useEffect(() => {
    try { localStorage.setItem(MOUSE_EFFECTS_STORAGE_KEY, String(mouseEffectsEnabled)); } catch { /* Keep the preference for this session when storage is unavailable. */ }
  }, [mouseEffectsEnabled]);

  const setThemeKey = useCallback((key: string) => setThemeKeyState(key), []);
  const setTypography = useCallback(<K extends TypographyKey>(key: K, value: TypographySettings[K]) => {
    setTypographyState((current) => ({ ...current, [key]: value }));
  }, []);
  const resetTypography = useCallback(() => setTypographyState(DEFAULT_TYPOGRAPHY), []);
  const value = useMemo(() => ({ theme, themeKey: theme.key, density, typography, mouseEffectsEnabled, setMouseEffectsEnabled, setThemeKey, setDensity, setTypography, resetTypography }), [theme, density, typography, mouseEffectsEnabled, setMouseEffectsEnabled, setThemeKey, setTypography, resetTypography]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
