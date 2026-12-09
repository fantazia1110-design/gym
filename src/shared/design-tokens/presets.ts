import { bestOnColor, makeTone, mixHex, normalizeHex, withAlpha } from './color';
import type { StatusTone, ThemeAppearance, ThemeColors, ThemeDefinition, ThemeMode } from './types';

export const DEFAULT_APPEARANCE: ThemeAppearance = {
  fontFamily: 'cairo',
  fontSizePx: 14,
  fontWeight: 500,
  headingWeight: 700,
  iconSizePx: 18,
  radiusCardPx: 18,
  radiusButtonPx: 12,
  radiusInputPx: 12,
  radiusModalPx: 24,
  radiusDropdownPx: 12,
  radiusToastPx: 14,
  shadow: 'md',
  density: 'comfortable',
  spacingPx: 18,
  controlHeightPx: 42,
  rowHeightPx: 48,
  sidebarWidthPx: 268,
  sidebarCollapsedWidthPx: 76,
  cardStyle: 'bordered',
  tableStyle: 'striped',
  motion: 'system',
  durationFastMs: 140,
  durationNormalMs: 240,
};

interface SemanticSpec {
  success: string;
  successText: string;
  warning: string;
  warningText: string;
  danger: string;
  dangerText: string;
  info: string;
  infoText: string;
  onWarning?: string;
}

interface PresetSpec {
  key: string;
  name: string;
  nameAr: string;
  mode: ThemeMode;
  bg: string;
  surface: string;
  sidebarBg: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  primaryForeground?: string;
  secondary: string;
  secondaryForeground?: string;
  accent: string;
  semantic: SemanticSpec;
  charts: readonly [string, string, string, string, string, string];
  statusText: {
    active: string; pending: string; frozen: string; expiring: string; expired: string; cancelled: string; suspended: string;
    present: string; inside: string; rejected: string; late: string; absent: string;
  };
  statusSolid: {
    active: string; pending: string; frozen: string; expiring: string; expired: string; cancelled: string; suspended: string;
    present: string; inside: string; rejected: string; late: string; absent: string;
  };
  appearance?: Partial<ThemeAppearance>;
}

const DARK_SEMANTIC: SemanticSpec = {
  success: '#22c55e', successText: '#4ade80',
  warning: '#fbbf24', warningText: '#fcd34d',
  danger: '#ef4444', dangerText: '#f87171',
  info: '#38bdf8', infoText: '#7dd3fc',
  onWarning: '#231a02',
};

const LIGHT_SEMANTIC: SemanticSpec = {
  success: '#15803d', successText: '#166534',
  warning: '#d97706', warningText: '#92400e',
  danger: '#b91c1c', dangerText: '#b91c1c',
  info: '#0369a1', infoText: '#075985',
  onWarning: '#241a02',
};

function darkStatusText(overrides: Partial<PresetSpec['statusText']> = {}): PresetSpec['statusText'] {
  return {
    active: '#4ade80', pending: '#fcd34d', frozen: '#7dd3fc', expiring: '#fdba74',
    expired: '#f87171', cancelled: '#cbd5e1', suspended: '#e879f9',
    present: '#4ade80', inside: '#38bdf8', rejected: '#f87171', late: '#fcd34d', absent: '#cbd5e1',
    ...overrides,
  };
}

const DARK_STATUS_SOLID: PresetSpec['statusSolid'] = {
  active: '#16a34a', pending: '#f59e0b', frozen: '#0284c7', expiring: '#ea580c',
  expired: '#dc2626', cancelled: '#64748b', suspended: '#c026d3',
  present: '#16a34a', inside: '#0284c7', rejected: '#dc2626', late: '#d97706', absent: '#64748b',
};

const LIGHT_STATUS_TEXT: PresetSpec['statusText'] = {
  active: '#166534', pending: '#92400e', frozen: '#075985', expiring: '#9a3412',
  expired: '#b91c1c', cancelled: '#475569', suspended: '#86198f',
  present: '#166534', inside: '#075985', rejected: '#b91c1c', late: '#92400e', absent: '#475569',
};

const LIGHT_STATUS_SOLID: PresetSpec['statusSolid'] = {
  active: '#15803d', pending: '#f59e0b', frozen: '#0369a1', expiring: '#c2410c',
  expired: '#b91c1c', cancelled: '#475569', suspended: '#a21caf',
  present: '#15803d', inside: '#0369a1', rejected: '#b91c1c', late: '#b45309', absent: '#475569',
};

const SPECS: readonly PresetSpec[] = [
  {
    key: 'midnight-black', name: 'Midnight Black', nameAr: 'أسود منتصف الليل الفاخر', mode: 'dark',
    bg: '#08090d', surface: '#10131a', sidebarBg: '#0b0d12', text: '#f5f2ea', textMuted: '#b5b0a4', border: '#2a2d36',
    primary: '#e3b34f', primaryForeground: '#191204', secondary: '#232834', secondaryForeground: '#f5f2ea', accent: '#f0d38a',
    semantic: DARK_SEMANTIC,
    charts: ['#e3b34f', '#7dd3fc', '#4ade80', '#c4b5fd', '#fb923c', '#f472b6'],
    statusText: darkStatusText(), statusSolid: DARK_STATUS_SOLID,
    appearance: { radiusCardPx: 20, radiusButtonPx: 12, radiusInputPx: 12, shadow: 'md', cardStyle: 'bordered' },
  },
  {
    key: 'graphite', name: 'Graphite', nameAr: 'جرافيت احترافي', mode: 'dark',
    bg: '#15181e', surface: '#1d222b', sidebarBg: '#12151a', text: '#edf1f7', textMuted: '#abb5c4', border: '#323a48',
    primary: '#8fa6c4', primaryForeground: '#0d1726', secondary: '#2c3442', secondaryForeground: '#edf1f7', accent: '#7dd3fc',
    semantic: DARK_SEMANTIC,
    charts: ['#8fa6c4', '#7dd3fc', '#6ee7b7', '#fcd34d', '#fca5a5', '#c4b5fd'],
    statusText: darkStatusText(), statusSolid: DARK_STATUS_SOLID,
    appearance: { radiusCardPx: 14, radiusButtonPx: 10, radiusInputPx: 10, shadow: 'sm' },
  },
  {
    key: 'royal-purple', name: 'Royal Purple', nameAr: 'بنفسجي ملكي فاخر', mode: 'dark',
    bg: '#110c1b', surface: '#191225', sidebarBg: '#140e20', text: '#f6f1fc', textMuted: '#c0b2d6', border: '#35284a',
    primary: '#a78bfa', primaryForeground: '#1c0f36', secondary: '#2b1f40', secondaryForeground: '#f6f1fc', accent: '#f0abfc',
    semantic: { ...DARK_SEMANTIC, info: '#a78bfa', infoText: '#c4b5fd' },
    charts: ['#a78bfa', '#f0abfc', '#7dd3fc', '#fcd34d', '#4ade80', '#fb7185'],
    statusText: darkStatusText(), statusSolid: DARK_STATUS_SOLID,
    appearance: { radiusCardPx: 20, radiusButtonPx: 12, radiusInputPx: 12, shadow: 'md' },
  },
  {
    key: 'ocean-blue', name: 'Ocean Blue', nameAr: 'أزرق المحيط الهادئ', mode: 'dark',
    bg: '#091420', surface: '#0f1e2e', sidebarBg: '#0b1826', text: '#eef6fc', textMuted: '#a8c0d4', border: '#23384e',
    primary: '#38bdf8', primaryForeground: '#062033', secondary: '#1a3045', secondaryForeground: '#eef6fc', accent: '#2dd4bf',
    semantic: DARK_SEMANTIC,
    charts: ['#38bdf8', '#2dd4bf', '#818cf8', '#fbbf24', '#4ade80', '#f472b6'],
    statusText: darkStatusText(), statusSolid: DARK_STATUS_SOLID,
    appearance: { radiusCardPx: 18, radiusButtonPx: 12, radiusInputPx: 12, shadow: 'sm' },
  },
  {
    key: 'emerald', name: 'Emerald', nameAr: 'زمردي احترافي', mode: 'dark',
    bg: '#0a1512', surface: '#10201a', sidebarBg: '#0c1a15', text: '#effaf5', textMuted: '#a9c8ba', border: '#234036',
    primary: '#34d399', primaryForeground: '#04271b', secondary: '#1b352b', secondaryForeground: '#effaf5', accent: '#a3e635',
    semantic: DARK_SEMANTIC,
    charts: ['#34d399', '#a3e635', '#38bdf8', '#fbbf24', '#c4b5fd', '#fb7185'],
    statusText: darkStatusText(), statusSolid: DARK_STATUS_SOLID,
    appearance: { radiusCardPx: 18, radiusButtonPx: 12, radiusInputPx: 12, shadow: 'sm' },
  },
  {
    key: 'crimson', name: 'Crimson', nameAr: 'قرمزي رياضي', mode: 'dark',
    bg: '#150c0f', surface: '#201217', sidebarBg: '#190e12', text: '#fdf3f4', textMuted: '#cfb0b6', border: '#3e252d',
    primary: '#e11d48', primaryForeground: '#ffffff', secondary: '#341c25', secondaryForeground: '#fdf3f4', accent: '#fb923c',
    semantic: DARK_SEMANTIC,
    charts: ['#fb7185', '#fb923c', '#facc15', '#38bdf8', '#4ade80', '#c4b5fd'],
    statusText: darkStatusText(), statusSolid: DARK_STATUS_SOLID,
    appearance: { radiusCardPx: 14, radiusButtonPx: 10, radiusInputPx: 10, headingWeight: 800, shadow: 'md' },
  },
  {
    key: 'light-professional', name: 'Light Professional', nameAr: 'فاتح احترافي', mode: 'light',
    bg: '#f3f6fa', surface: '#ffffff', sidebarBg: '#101828', text: '#0f172a', textMuted: '#475569', border: '#d5deea',
    primary: '#1d4ed8', primaryForeground: '#ffffff', secondary: '#e6ecf5', secondaryForeground: '#0f172a', accent: '#0f766e',
    semantic: LIGHT_SEMANTIC,
    charts: ['#1d4ed8', '#0f766e', '#7c3aed', '#b45309', '#be123c', '#0369a1'],
    statusText: LIGHT_STATUS_TEXT, statusSolid: LIGHT_STATUS_SOLID,
    appearance: { radiusCardPx: 18, radiusButtonPx: 12, radiusInputPx: 12, shadow: 'sm', cardStyle: 'bordered' },
  },
  {
    key: 'dark-professional', name: 'Dark Professional', nameAr: 'داكن احترافي', mode: 'dark',
    bg: '#0f172a', surface: '#182338', sidebarBg: '#0b1220', text: '#f1f5f9', textMuted: '#abb8cc', border: '#2e3d55',
    primary: '#60a5fa', primaryForeground: '#0a1930', secondary: '#24324a', secondaryForeground: '#f1f5f9', accent: '#818cf8',
    semantic: DARK_SEMANTIC,
    charts: ['#60a5fa', '#818cf8', '#34d399', '#fbbf24', '#f472b6', '#2dd4bf'],
    statusText: darkStatusText(), statusSolid: DARK_STATUS_SOLID,
    appearance: { radiusCardPx: 18, radiusButtonPx: 12, radiusInputPx: 12, shadow: 'md', cardStyle: 'bordered' },
  },
  {
    key: 'high-contrast', name: 'High Contrast', nameAr: 'تباين مرتفع', mode: 'dark',
    bg: '#000000', surface: '#070707', sidebarBg: '#000000', text: '#ffffff', textMuted: '#f0f0f0', border: '#ffffff',
    primary: '#ffe600', primaryForeground: '#000000', secondary: '#1a1a1a', secondaryForeground: '#ffffff', accent: '#66e0ff',
    semantic: {
      success: '#69f0ae', successText: '#69f0ae',
      warning: '#ffe57f', warningText: '#ffe57f',
      danger: '#ff8a80', dangerText: '#ff8a80',
      info: '#80d8ff', infoText: '#80d8ff',
      onWarning: '#000000',
    },
    charts: ['#ffe600', '#40c4ff', '#69f0ae', '#ff8a80', '#ea80fc', '#ffffff'],
    statusText: {
      active: '#69f0ae', pending: '#ffe57f', frozen: '#80d8ff', expiring: '#ffab91',
      expired: '#ff8a80', cancelled: '#ffffff', suspended: '#ea80fc',
      present: '#69f0ae', inside: '#80d8ff', rejected: '#ff8a80', late: '#ffe57f', absent: '#ffffff',
    },
    statusSolid: {
      active: '#69f0ae', pending: '#ffe57f', frozen: '#80d8ff', expiring: '#ffab91',
      expired: '#ff8a80', cancelled: '#e0e0e0', suspended: '#ea80fc',
      present: '#69f0ae', inside: '#80d8ff', rejected: '#ff8a80', late: '#ffe57f', absent: '#e0e0e0',
    },
    appearance: { radiusCardPx: 8, radiusButtonPx: 6, radiusInputPx: 6, fontWeight: 600, motion: 'reduced', shadow: 'none' },
  },
];

function buildColors(spec: PresetSpec): ThemeColors {
  const dark = spec.mode === 'dark';
  const surfaceAlt = mixHex(spec.surface, dark ? '#ffffff' : spec.text, dark ? 0.035 : 0.025);
  const elevated = mixHex(spec.surface, dark ? '#ffffff' : spec.primary, dark ? 0.06 : 0.02);
  const primary = normalizeHex(spec.primary);
  const primaryFg = normalizeHex(spec.primaryForeground ?? bestOnColor(primary));
  const primaryIsDark = bestOnColor(primary) === '#ffffff';
  const primaryHover = mixHex(primary, primaryIsDark ? '#000000' : '#ffffff', 0.1);
  const primaryActive = mixHex(primary, primaryIsDark ? '#000000' : '#ffffff', 0.2);
  const secondary = normalizeHex(spec.secondary);
  const secondaryFg = normalizeHex(spec.secondaryForeground ?? bestOnColor(secondary));
  const secondaryIsDark = bestOnColor(secondary) === '#ffffff';
  const accent = normalizeHex(spec.accent);
  const accentFg = bestOnColor(accent);
  const sem = spec.semantic;

  const solidTone = (text: string, solid: string, forceOn?: string): StatusTone =>
    makeTone(text, spec.surface, solid, forceOn ?? bestOnColor(solid));

  const success = makeTone(sem.successText, spec.surface, sem.success, bestOnColor(sem.success));
  const warning = makeTone(sem.warningText, spec.surface, sem.warning, sem.onWarning ?? bestOnColor(sem.warning));
  const danger = makeTone(sem.dangerText, spec.surface, sem.danger, bestOnColor(sem.danger));
  const info = makeTone(sem.infoText, spec.surface, sem.info, bestOnColor(sem.info));

  const st = spec.statusText;
  const ss = spec.statusSolid;

  const sidebarIsDark = bestOnColor(spec.sidebarBg) === '#ffffff';
  const sidebarText = sidebarIsDark ? (dark ? spec.text : '#f1f5f9') : spec.text;
  const sidebarMuted = spec.key === 'high-contrast'
    ? '#f0f0f0'
    : sidebarIsDark
      ? (dark ? spec.textMuted : '#cbd5e1')
      : spec.textMuted;
  const sidebarActiveBg = spec.key === 'high-contrast' ? '#ffe600' : mixHex(spec.sidebarBg, primary, sidebarIsDark ? 0.18 : 0.85);
  const sidebarActiveText = spec.key === 'high-contrast' ? '#000000' : bestOnColor(sidebarActiveBg);
  const disabledBg = spec.key === 'high-contrast' ? '#161616' : mixHex(spec.surface, spec.border, 0.55);
  const overlayBase = dark ? '#000000' : '#0f172a';

  return {
    primary,
    primaryHover,
    primaryActive,
    primaryForeground: primaryFg,
    primarySoft: mixHex(spec.surface, primary, dark ? 0.16 : 0.1),
    secondary,
    secondaryHover: mixHex(secondary, secondaryIsDark ? '#000000' : '#ffffff', 0.08),
    secondaryForeground: secondaryFg,
    accent,
    accentForeground: accentFg,
    accentSoft: mixHex(spec.surface, accent, dark ? 0.16 : 0.1),
    bg: normalizeHex(spec.bg),
    surface: normalizeHex(spec.surface),
    surfaceAlt,
    elevated,
    sidebarBg: normalizeHex(spec.sidebarBg),
    sidebarText: normalizeHex(sidebarText),
    sidebarMuted: normalizeHex(sidebarMuted),
    sidebarActiveBg,
    sidebarActiveText,
    sidebarBorder: spec.key === 'high-contrast' ? '#ffffff' : mixHex(spec.sidebarBg, '#ffffff', dark ? 0.1 : 0.14),
    topbarBg: spec.key === 'high-contrast' ? '#000000' : normalizeHex(spec.surface),
    topbarBorder: normalizeHex(spec.border),
    text: normalizeHex(spec.text),
    textMuted: normalizeHex(spec.textMuted),
    border: normalizeHex(spec.border),
    borderStrong: spec.key === 'high-contrast' ? '#ffffff' : mixHex(spec.border, spec.textMuted, 0.35),
    success,
    warning,
    danger,
    info,
    subActive: solidTone(st.active, ss.active),
    subPending: solidTone(st.pending, ss.pending, '#231a02'),
    subFrozen: solidTone(st.frozen, ss.frozen),
    subExpiring: solidTone(st.expiring, ss.expiring),
    subExpired: solidTone(st.expired, ss.expired),
    subCancelled: solidTone(st.cancelled, ss.cancelled),
    subSuspended: solidTone(st.suspended, ss.suspended),
    attPresent: solidTone(st.present, ss.present),
    attInside: solidTone(st.inside, ss.inside),
    attRejected: solidTone(st.rejected, ss.rejected),
    attLate: solidTone(st.late, ss.late, spec.key === 'high-contrast' ? '#000000' : undefined),
    attAbsent: solidTone(st.absent, ss.absent),
    buttonDisabledBg: disabledBg,
    buttonDisabledText: normalizeHex(spec.textMuted),
    tableHeaderBg: spec.key === 'high-contrast' ? '#000000' : surfaceAlt,
    tableHeaderText: normalizeHex(spec.text),
    tableRowEven: mixHex(spec.surface, surfaceAlt, 0.65),
    tableRowHover: mixHex(spec.surface, primary, dark ? 0.1 : 0.06),
    tableBorder: normalizeHex(spec.border),
    inputBg: spec.key === 'high-contrast' ? '#000000' : normalizeHex(spec.surface),
    inputText: normalizeHex(spec.text),
    inputBorder: spec.key === 'high-contrast' ? '#ffffff' : mixHex(spec.border, spec.textMuted, 0.25),
    inputPlaceholder: normalizeHex(spec.textMuted),
    dropdownBg: spec.key === 'high-contrast' ? '#000000' : elevated,
    dropdownHover: mixHex(elevated, primary, dark ? 0.14 : 0.08),
    modalBg: spec.key === 'high-contrast' ? '#070707' : elevated,
    overlayBg: withAlpha(overlayBase, 0.62),
    toastBg: dark ? mixHex(spec.text, spec.surface, 0.06) : '#111827',
    toastText: dark ? normalizeHex(spec.bg === '#000000' ? '#000000' : spec.surface) : '#f9fafb',
    focusRing: spec.key === 'high-contrast' ? '#ffe600' : primary,
    chart1: normalizeHex(spec.charts[0]),
    chart2: normalizeHex(spec.charts[1]),
    chart3: normalizeHex(spec.charts[2]),
    chart4: normalizeHex(spec.charts[3]),
    chart5: normalizeHex(spec.charts[4]),
    chart6: normalizeHex(spec.charts[5]),
    chartGrid: normalizeHex(spec.border),
    chartLabel: normalizeHex(spec.textMuted),
  };
}

export const BUILT_IN_THEMES: readonly ThemeDefinition[] = SPECS.map((spec) => ({
  id: `builtin-${spec.key}`,
  key: spec.key,
  name: spec.name,
  nameAr: spec.nameAr,
  mode: spec.mode,
  builtIn: true,
  colors: buildColors(spec),
  appearance: { ...DEFAULT_APPEARANCE, ...(spec.appearance ?? {}) },
}));

export const DEFAULT_THEME_KEY = 'dark-professional';
export const DEFAULT_LIGHT_THEME_KEY = 'light-professional';

export function getBuiltInTheme(key: string): ThemeDefinition {
  const found = BUILT_IN_THEMES.find((t) => t.key === key);
  if (!found) throw new Error(`Unknown built-in theme: ${key}`);
  return structuredClone(found);
}

export function getDefaultTheme(mode: ThemeMode = 'dark'): ThemeDefinition {
  return getBuiltInTheme(mode === 'light' ? DEFAULT_LIGHT_THEME_KEY : DEFAULT_THEME_KEY);
}
