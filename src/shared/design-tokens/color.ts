import type { StatusTone, ThemeColors, ThemeDefinition } from './types';

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function normalizeHex(hex: string): string {
  const v = hex.trim();
  if (!HEX_RE.test(v)) throw new Error(`Invalid hex color: ${v}`);
  if (v.length === 4) {
    const r = v[1]!;
    const g = v[2]!;
    const b = v[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return v.slice(0, 7).toLowerCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number; a: number } {
  const h = normalizeHex(hex).slice(1);
  const alpha = hex.trim().length === 9 ? parseInt(hex.trim().slice(7, 9), 16) / 255 : 1;
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: alpha,
  };
}

function channelLuminance(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const { r, g, b, a } = hexToRgb(hex);
  // Composite translucent colors against black for conservative checks; solid tokens use a=1.
  const rr = r * a;
  const gg = g * a;
  const bb = b * a;
  return 0.2126 * channelLuminance(rr) + 0.7152 * channelLuminance(gg) + 0.0722 * channelLuminance(bb);
}

export function contrastRatio(foreground: string, background: string): number {
  if (background.trim().length === 9) return contrastRatioOnSolid(foreground, background, '#000000');
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function contrastRatioOnSolid(fg: string, translucentBg: string, base: string): number {
  const solid = mixHex(base, translucentBg, hexToRgb(translucentBg).a);
  return contrastRatio(fg, solid);
}

export function mixHex(from: string, to: string, weight: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const w = Math.min(1, Math.max(0, weight));
  const ch = (x: number, y: number) => Math.round(x + (y - x) * w).toString(16).padStart(2, '0');
  return `#${ch(a.r, b.r)}${ch(a.g, b.g)}${ch(a.b, b.b)}`;
}

export function withAlpha(hex: string, alpha: number): string {
  const h = normalizeHex(hex).slice(1);
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0');
  return `#${h}${a}`;
}

export function bestOnColor(bg: string): string {
  return contrastRatio('#ffffff', bg) >= contrastRatio('#000000', bg) ? '#ffffff' : '#000000';
}

export function makeTone(text: string, surface: string, solid: string, onSolid: string): StatusTone {
  return {
    text: normalizeHex(text),
    softBg: mixHex(surface, solid, 0.14),
    solid: normalizeHex(solid),
    onSolid: normalizeHex(onSolid),
  };
}

export interface ContrastIssue {
  pair: string;
  foreground: string;
  background: string;
  ratio: number;
  required: number;
}

export const REQUIRED_TEXT_PAIRS: ReadonlyArray<{
  pair: string;
  fg: (c: ThemeColors) => string;
  bg: (c: ThemeColors) => string;
  largeOnly?: boolean;
}> = [
  { pair: 'text/bg', fg: (c) => c.text, bg: (c) => c.bg },
  { pair: 'text/surface', fg: (c) => c.text, bg: (c) => c.surface },
  { pair: 'textMuted/bg', fg: (c) => c.textMuted, bg: (c) => c.bg },
  { pair: 'textMuted/surface', fg: (c) => c.textMuted, bg: (c) => c.surface },
  { pair: 'primaryForeground/primary', fg: (c) => c.primaryForeground, bg: (c) => c.primary },
  { pair: 'primaryForeground/primaryHover', fg: (c) => c.primaryForeground, bg: (c) => c.primaryHover },
  { pair: 'primaryForeground/primaryActive', fg: (c) => c.primaryForeground, bg: (c) => c.primaryActive },
  { pair: 'secondaryForeground/secondary', fg: (c) => c.secondaryForeground, bg: (c) => c.secondary },
  { pair: 'accentForeground/accent', fg: (c) => c.accentForeground, bg: (c) => c.accent },
  { pair: 'sidebarText/sidebarBg', fg: (c) => c.sidebarText, bg: (c) => c.sidebarBg },
  { pair: 'sidebarMuted/sidebarBg', fg: (c) => c.sidebarMuted, bg: (c) => c.sidebarBg },
  { pair: 'sidebarActiveText/sidebarActiveBg', fg: (c) => c.sidebarActiveText, bg: (c) => c.sidebarActiveBg },
  { pair: 'tableHeaderText/tableHeaderBg', fg: (c) => c.tableHeaderText, bg: (c) => c.tableHeaderBg },
  { pair: 'inputText/inputBg', fg: (c) => c.inputText, bg: (c) => c.inputBg },
  { pair: 'inputPlaceholder/inputBg', fg: (c) => c.inputPlaceholder, bg: (c) => c.inputBg },
  { pair: 'text/dropdownBg', fg: (c) => c.text, bg: (c) => c.dropdownBg },
  { pair: 'text/modalBg', fg: (c) => c.text, bg: (c) => c.modalBg },
  { pair: 'toastText/toastBg', fg: (c) => c.toastText, bg: (c) => c.toastBg },
  { pair: 'chartLabel/surface', fg: (c) => c.chartLabel, bg: (c) => c.surface },
  { pair: 'buttonDisabledText/buttonDisabledBg', fg: (c) => c.buttonDisabledText, bg: (c) => c.buttonDisabledBg, largeOnly: true },
];

const TONE_KEYS = [
  'success', 'warning', 'danger', 'info',
  'subActive', 'subPending', 'subFrozen', 'subExpiring', 'subExpired', 'subCancelled', 'subSuspended',
  'attPresent', 'attInside', 'attRejected', 'attLate', 'attAbsent',
] as const;

export function auditThemeContrast(theme: ThemeDefinition): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  const minText = theme.key === 'high-contrast' ? 7 : 4.5;
  const minLarge = theme.key === 'high-contrast' ? 4.5 : 3;
  const c = theme.colors;
  const check = (pair: string, fg: string, bg: string, required: number) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio + 1e-9 < required) issues.push({ pair, foreground: fg, background: bg, ratio: Math.round(ratio * 100) / 100, required });
  };
  for (const p of REQUIRED_TEXT_PAIRS) {
    check(p.pair, p.fg(c), p.bg(c), p.largeOnly ? minLarge : minText);
  }
  for (const key of TONE_KEYS) {
    const tone = c[key] as StatusTone;
    check(`${key}.text/surface`, tone.text, c.surface, minText);
    check(`${key}.text/${key}.softBg`, tone.text, tone.softBg, minText);
    check(`${key}.onSolid/${key}.solid`, tone.onSolid, tone.solid, minText);
  }
  return issues;
}
