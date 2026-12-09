import { hexToRgb } from './color';
import type { ThemeAppearance, ThemeColors, ThemeDefinition } from './types';

const TONE_NAMES = [
  'success', 'warning', 'danger', 'info',
  'sub-active', 'sub-pending', 'sub-frozen', 'sub-expiring', 'sub-expired', 'sub-cancelled', 'sub-suspended',
  'att-present', 'att-inside', 'att-rejected', 'att-late', 'att-absent',
] as const;

const TONE_KEYS = [
  'success', 'warning', 'danger', 'info',
  'subActive', 'subPending', 'subFrozen', 'subExpiring', 'subExpired', 'subCancelled', 'subSuspended',
  'attPresent', 'attInside', 'attRejected', 'attLate', 'attAbsent',
] as const;

function kebab(key: string): string {
  return key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

export function colorsToCssVars(colors: ThemeColors): Record<string, string> {
  const out: Record<string, string> = {};
  const addColor = (name: string, hex: string) => {
    out[`--gym-${name}`] = hex;
    if (hex.length === 7) {
      const { r, g, b } = hexToRgb(hex);
      out[`--gym-${name}-rgb`] = `${r} ${g} ${b}`;
    }
  };
  for (const [key, value] of Object.entries(colors)) {
    if (typeof value === 'string') addColor(kebab(key), value);
  }
  TONE_KEYS.forEach((key, i) => {
    const name = TONE_NAMES[i]!;
    const tone = colors[key];
    addColor(`${name}`, tone.text);
    addColor(`${name}-soft`, tone.softBg);
    addColor(`${name}-solid`, tone.solid);
    addColor(`on-${name}`, tone.onSolid);
  });
  return out;
}

export const SHADOW_VALUES: Record<ThemeAppearance['shadow'], string> = {
  none: 'none',
  sm: '0 1px 2px rgb(0 0 0 / 0.08), 0 1px 3px rgb(0 0 0 / 0.10)',
  md: '0 4px 12px rgb(0 0 0 / 0.14), 0 2px 4px rgb(0 0 0 / 0.10)',
  lg: '0 12px 32px rgb(0 0 0 / 0.22), 0 4px 10px rgb(0 0 0 / 0.12)',
};

export const FONT_STACKS: Record<ThemeAppearance['fontFamily'], string> = {
  cairo: "'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif",
  inter: "'Inter', 'Cairo', 'Segoe UI', Arial, sans-serif",
  system: "'Segoe UI', Tahoma, Arial, sans-serif",
};

export function appearanceToCssVars(a: ThemeAppearance): Record<string, string> {
  return {
    '--gym-font-family': FONT_STACKS[a.fontFamily],
    '--gym-font-size': `${a.fontSizePx}px`,
    '--gym-font-weight': String(a.fontWeight),
    '--gym-heading-weight': String(a.headingWeight),
    '--gym-icon-size': `${a.iconSizePx}px`,
    '--gym-radius-card': `${a.radiusCardPx}px`,
    '--gym-radius-button': `${a.radiusButtonPx}px`,
    '--gym-radius-input': `${a.radiusInputPx}px`,
    '--gym-radius-modal': `${a.radiusModalPx}px`,
    '--gym-radius-dropdown': `${a.radiusDropdownPx}px`,
    '--gym-radius-toast': `${a.radiusToastPx}px`,
    '--gym-shadow': a.cardStyle === 'flat' ? 'none' : a.cardStyle === 'elevated' && a.shadow === 'sm' ? SHADOW_VALUES.md : SHADOW_VALUES[a.shadow],
    '--gym-card-border-width': a.cardStyle === 'flat' ? '0px' : '1px',
    '--gym-density': a.density,
    '--gym-space': `${a.spacingPx}px`,
    '--gym-control-height': `${a.controlHeightPx}px`,
    '--gym-row-height': `${a.rowHeightPx}px`,
    '--gym-sidebar-width': `${a.sidebarWidthPx}px`,
    '--gym-sidebar-collapsed-width': `${a.sidebarCollapsedWidthPx}px`,
    '--gym-table-cell-border': a.tableStyle === 'grid' ? '1px' : '0px',
    '--gym-duration-fast': `${a.durationFastMs}ms`,
    '--gym-duration-normal': `${a.durationNormalMs}ms`,
  };
}

export function themeToCssVars(theme: ThemeDefinition): Record<string, string> {
  return {
    'color-scheme': theme.mode,
    ...colorsToCssVars(theme.colors),
    ...appearanceToCssVars(theme.appearance),
  };
}

export interface ThemeTargetElement {
  style: { setProperty(name: string, value: string): void };
  dataset: Record<string, string | undefined>;
  classList: { toggle(token: string, force?: boolean): void };
}

export function applyThemeToElement(el: ThemeTargetElement, theme: ThemeDefinition, systemReducedMotion = false): void {
  const vars = themeToCssVars(theme);
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  el.dataset['theme'] = theme.key;
  el.dataset['mode'] = theme.mode;
  el.dataset['density'] = theme.appearance.density;
  el.dataset['tableStyle'] = theme.appearance.tableStyle;
  el.dataset['cardStyle'] = theme.appearance.cardStyle;
  const reduced =
    theme.appearance.motion === 'none' ||
    theme.appearance.motion === 'reduced' ||
    (theme.appearance.motion === 'system' && systemReducedMotion);
  el.dataset['motion'] = theme.appearance.motion === 'none' ? 'none' : reduced ? 'reduced' : 'full';
  el.classList.toggle('dark', theme.mode === 'dark');
}
