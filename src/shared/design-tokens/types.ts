export type ThemeMode = 'light' | 'dark';
export type FontKey = 'cairo' | 'inter' | 'system';
export type DensityKey = 'compact' | 'comfortable' | 'spacious';
export type ShadowKey = 'none' | 'sm' | 'md' | 'lg';
export type CardStyleKey = 'flat' | 'bordered' | 'elevated';
export type TableStyleKey = 'plain' | 'striped' | 'grid';
export type MotionKey = 'system' | 'full' | 'reduced' | 'none';

export interface StatusTone {
  text: string;
  softBg: string;
  solid: string;
  onSolid: string;
}

export interface ThemeColors {
  primary: string;
  primaryHover: string;
  primaryActive: string;
  primaryForeground: string;
  primarySoft: string;
  secondary: string;
  secondaryHover: string;
  secondaryForeground: string;
  accent: string;
  accentForeground: string;
  accentSoft: string;
  bg: string;
  surface: string;
  surfaceAlt: string;
  elevated: string;
  sidebarBg: string;
  sidebarText: string;
  sidebarMuted: string;
  sidebarActiveBg: string;
  sidebarActiveText: string;
  sidebarBorder: string;
  topbarBg: string;
  topbarBorder: string;
  text: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  success: StatusTone;
  warning: StatusTone;
  danger: StatusTone;
  info: StatusTone;
  subActive: StatusTone;
  subPending: StatusTone;
  subFrozen: StatusTone;
  subExpiring: StatusTone;
  subExpired: StatusTone;
  subCancelled: StatusTone;
  subSuspended: StatusTone;
  attPresent: StatusTone;
  attInside: StatusTone;
  attRejected: StatusTone;
  attLate: StatusTone;
  attAbsent: StatusTone;
  buttonDisabledBg: string;
  buttonDisabledText: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  tableRowEven: string;
  tableRowHover: string;
  tableBorder: string;
  inputBg: string;
  inputText: string;
  inputBorder: string;
  inputPlaceholder: string;
  dropdownBg: string;
  dropdownHover: string;
  modalBg: string;
  overlayBg: string;
  toastBg: string;
  toastText: string;
  focusRing: string;
  chart1: string;
  chart2: string;
  chart3: string;
  chart4: string;
  chart5: string;
  chart6: string;
  chartGrid: string;
  chartLabel: string;
}

export interface ThemeAppearance {
  fontFamily: FontKey;
  fontSizePx: number;
  fontWeight: 400 | 500 | 600;
  headingWeight: 600 | 700 | 800;
  iconSizePx: number;
  radiusCardPx: number;
  radiusButtonPx: number;
  radiusInputPx: number;
  radiusModalPx: number;
  radiusDropdownPx: number;
  radiusToastPx: number;
  shadow: ShadowKey;
  density: DensityKey;
  spacingPx: number;
  controlHeightPx: number;
  rowHeightPx: number;
  sidebarWidthPx: number;
  sidebarCollapsedWidthPx: number;
  cardStyle: CardStyleKey;
  tableStyle: TableStyleKey;
  motion: MotionKey;
  durationFastMs: number;
  durationNormalMs: number;
}

export interface ThemeDefinition {
  id: string;
  key: string;
  name: string;
  nameAr: string;
  mode: ThemeMode;
  builtIn: boolean;
  colors: ThemeColors;
  appearance: ThemeAppearance;
}
