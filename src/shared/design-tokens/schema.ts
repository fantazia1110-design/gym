import { z } from 'zod';
import { auditThemeContrast, normalizeHex } from './color';
import { DEFAULT_APPEARANCE } from './presets';
import type { ThemeDefinition } from './types';

export const hexColorSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Expected a hex color such as #1d4ed8')
  .transform((v) => (v.length === 9 ? v.toLowerCase() : normalizeHex(v)));

export const statusToneSchema = z.object({
  text: hexColorSchema,
  softBg: hexColorSchema,
  solid: hexColorSchema,
  onSolid: hexColorSchema,
}).strict();

export const themeColorsSchema = z.object({
  primary: hexColorSchema,
  primaryHover: hexColorSchema,
  primaryActive: hexColorSchema,
  primaryForeground: hexColorSchema,
  primarySoft: hexColorSchema,
  secondary: hexColorSchema,
  secondaryHover: hexColorSchema,
  secondaryForeground: hexColorSchema,
  accent: hexColorSchema,
  accentForeground: hexColorSchema,
  accentSoft: hexColorSchema,
  bg: hexColorSchema,
  surface: hexColorSchema,
  surfaceAlt: hexColorSchema,
  elevated: hexColorSchema,
  sidebarBg: hexColorSchema,
  sidebarText: hexColorSchema,
  sidebarMuted: hexColorSchema,
  sidebarActiveBg: hexColorSchema,
  sidebarActiveText: hexColorSchema,
  sidebarBorder: hexColorSchema,
  topbarBg: hexColorSchema,
  topbarBorder: hexColorSchema,
  text: hexColorSchema,
  textMuted: hexColorSchema,
  border: hexColorSchema,
  borderStrong: hexColorSchema,
  success: statusToneSchema,
  warning: statusToneSchema,
  danger: statusToneSchema,
  info: statusToneSchema,
  subActive: statusToneSchema,
  subPending: statusToneSchema,
  subFrozen: statusToneSchema,
  subExpiring: statusToneSchema,
  subExpired: statusToneSchema,
  subCancelled: statusToneSchema,
  subSuspended: statusToneSchema,
  attPresent: statusToneSchema,
  attInside: statusToneSchema,
  attRejected: statusToneSchema,
  attLate: statusToneSchema,
  attAbsent: statusToneSchema,
  buttonDisabledBg: hexColorSchema,
  buttonDisabledText: hexColorSchema,
  tableHeaderBg: hexColorSchema,
  tableHeaderText: hexColorSchema,
  tableRowEven: hexColorSchema,
  tableRowHover: hexColorSchema,
  tableBorder: hexColorSchema,
  inputBg: hexColorSchema,
  inputText: hexColorSchema,
  inputBorder: hexColorSchema,
  inputPlaceholder: hexColorSchema,
  dropdownBg: hexColorSchema,
  dropdownHover: hexColorSchema,
  modalBg: hexColorSchema,
  overlayBg: hexColorSchema,
  toastBg: hexColorSchema,
  toastText: hexColorSchema,
  focusRing: hexColorSchema,
  chart1: hexColorSchema,
  chart2: hexColorSchema,
  chart3: hexColorSchema,
  chart4: hexColorSchema,
  chart5: hexColorSchema,
  chart6: hexColorSchema,
  chartGrid: hexColorSchema,
  chartLabel: hexColorSchema,
}).strict();

export const themeAppearanceSchema = z.object({
  fontFamily: z.enum(['cairo', 'inter', 'system']),
  fontSizePx: z.number().int().min(12).max(19),
  fontWeight: z.union([z.literal(400), z.literal(500), z.literal(600)]),
  headingWeight: z.union([z.literal(600), z.literal(700), z.literal(800)]),
  iconSizePx: z.number().int().min(15).max(26),
  radiusCardPx: z.number().int().min(0).max(28),
  radiusButtonPx: z.number().int().min(0).max(24),
  radiusInputPx: z.number().int().min(0).max(24),
  radiusModalPx: z.number().int().min(0).max(32),
  radiusDropdownPx: z.number().int().min(0).max(24),
  radiusToastPx: z.number().int().min(0).max(24),
  shadow: z.enum(['none', 'sm', 'md', 'lg']),
  density: z.enum(['compact', 'comfortable', 'spacious']),
  spacingPx: z.number().int().min(10).max(28),
  controlHeightPx: z.number().int().min(32).max(48),
  rowHeightPx: z.number().int().min(34).max(60),
  sidebarWidthPx: z.number().int().min(220).max(340),
  sidebarCollapsedWidthPx: z.number().int().min(56).max(96),
  cardStyle: z.enum(['flat', 'bordered', 'elevated']),
  tableStyle: z.enum(['plain', 'striped', 'grid']),
  motion: z.enum(['system', 'full', 'reduced', 'none']),
  durationFastMs: z.number().int().min(0).max(300),
  durationNormalMs: z.number().int().min(0).max(400),
}).strict();

const THEME_KEY_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;

export const themeDefinitionSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1).max(64),
  key: z.string().regex(THEME_KEY_RE),
  name: z.string().trim().min(2).max(60),
  nameAr: z.string().trim().min(2).max(60),
  mode: z.enum(['light', 'dark']),
  builtIn: z.boolean().default(false),
  colors: themeColorsSchema,
  appearance: themeAppearanceSchema.default(DEFAULT_APPEARANCE),
}).strict();

export const exportedThemeSchema = z.object({
  format: z.literal('gym-theme'),
  schemaVersion: z.literal(1),
  exportedAt: z.string().datetime().optional(),
  theme: themeDefinitionSchema,
}).strict();

export interface ThemeValidationResult {
  theme?: ThemeDefinition;
  contrastIssues: ReturnType<typeof auditThemeContrast>;
}

export function parseThemeDefinition(input: unknown): ThemeDefinition {
  const parsed = themeDefinitionSchema.parse(input);
  const { schemaVersion: _v, ...theme } = parsed;
  void _v;
  return theme;
}

export function parseExportedTheme(input: unknown): { theme: ThemeDefinition; contrastIssues: ReturnType<typeof auditThemeContrast> } {
  const parsed = exportedThemeSchema.parse(input);
  const { schemaVersion: _v, ...theme } = parsed.theme;
  void _v;
  return { theme: { ...theme, builtIn: false }, contrastIssues: auditThemeContrast(theme) };
}

export function serializeTheme(theme: ThemeDefinition, exportedAt = new Date().toISOString()): string {
  return JSON.stringify(
    {
      format: 'gym-theme',
      schemaVersion: 1,
      exportedAt,
      theme: { ...theme, schemaVersion: 1 },
    },
    null,
    2,
  );
}

export function applyColorOverrides(
  base: ThemeDefinition,
  overrides: Record<string, string>,
): ThemeDefinition {
  const next = structuredClone(base);
  for (const [key, value] of Object.entries(overrides)) {
    const parts = key.split('.');
    if (parts.length === 1) {
      const colorKey = parts[0] as keyof typeof next.colors;
      const current = next.colors[colorKey];
      if (typeof current === 'string') {
        (next.colors as unknown as Record<string, string>)[key] = hexColorSchema.parse(value);
      } else {
        throw new Error(`Status tone ${key} requires a sub-field (text, softBg, solid, onSolid)`);
      }
    } else if (parts.length === 2) {
      const [toneKey, field] = parts as [string, string];
      const tone = (next.colors as unknown as Record<string, Record<string, string>>)[toneKey];
      if (!tone || !(field in tone)) throw new Error(`Unknown tone field: ${key}`);
      tone[field] = hexColorSchema.parse(value);
    } else {
      throw new Error(`Unknown color token: ${key}`);
    }
  }
  return next;
}
