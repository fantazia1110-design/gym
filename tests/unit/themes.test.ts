import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_THEMES,
  applyColorOverrides,
  applyThemeToElement,
  auditThemeContrast,
  colorsToCssVars,
  contrastRatio,
  getBuiltInTheme,
  getDefaultTheme,
  mixHex,
  normalizeHex,
  parseExportedTheme,
  parseThemeDefinition,
  serializeTheme,
  themeToCssVars,
} from '../../src/shared/design-tokens';

describe('PHASE 02 — centralized design tokens & 9 curated presets', () => {
  it('ships all 9 required presets with unique keys', () => {
    const keys = BUILT_IN_THEMES.map((t) => t.key);
    expect(new Set(keys)).toEqual(
      new Set([
        'midnight-black', 'graphite', 'royal-purple', 'ocean-blue', 'emerald',
        'crimson', 'light-professional', 'dark-professional', 'high-contrast',
      ]),
    );
  });

  it('uses each preset primary color for every table header with an accessible foreground', () => {
    for (const theme of BUILT_IN_THEMES) {
      expect(theme.colors.tableHeaderBg).toBe(theme.colors.primary);
      expect(theme.colors.tableHeaderText).toBe(theme.colors.primaryForeground);
    }
  });

  it('passes WCAG AA (>=4.5:1) on all text/tone pairs and AAA (>=7:1) for High Contrast', () => {
    const report: Record<string, number> = {};
    for (const theme of BUILT_IN_THEMES) {
      const issues = auditThemeContrast(theme);
      report[theme.key] = issues.length;
      expect(issues, JSON.stringify(issues)).toEqual([]);
    }
    expect(Object.values(report).every((n) => n === 0)).toBe(true);
    expect(contrastRatio('#000000', '#ffffff')).toBe(21);
    expect(normalizeHex('#AbC')).toBe('#aabbcc');
  });

  it('round-trips export/import through Zod validation and normalizes short hex', () => {
    const base = getBuiltInTheme('emerald');
    base.colors.primary = '#3b82f6';
    const json = serializeTheme(base, '2026-12-09T00:00:00.000Z');
    const imported = parseExportedTheme(JSON.parse(json));
    expect(imported.theme.key).toBe('emerald');
    expect(imported.theme.builtIn).toBe(false);
    const withShortHex = structuredClone(base) as unknown as Record<string, unknown>;
    (withShortHex['colors'] as Record<string, unknown>)['primary'] = '#AbC';
    const parsed = parseThemeDefinition({ ...withShortHex, schemaVersion: 1 });
    expect(parsed.colors.primary).toBe('#aabbcc');
    expect(() => parseExportedTheme({ format: 'other' })).toThrow();
    expect(() =>
      parseThemeDefinition({
        ...base,
        schemaVersion: 1,
        colors: { ...base.colors, primary: 'red' },
      }),
    ).toThrow();
    expect(() =>
      parseThemeDefinition({
        ...base,
        schemaVersion: 1,
        appearance: { ...base.appearance, fontSizePx: 30 },
      }),
    ).toThrow();
  });

  it('applies flat and tone color overrides safely and flags low-contrast custom themes', () => {
    const base = getBuiltInTheme('light-professional');
    const changed = applyColorOverrides(base, {
      primary: '#0f766e',
      'subActive.text': '#14532d',
    });
    expect(changed.colors.primary).toBe('#0f766e');
    expect(changed.colors.subActive.text).toBe('#14532d');
    expect(base.colors.primary).not.toBe(changed.colors.primary);
    expect(() => applyColorOverrides(base, { unknownToken: '#ffffff' })).toThrow();

    const bad = applyColorOverrides(base, { text: '#ffffff' });
    expect(auditThemeContrast(bad).some((i) => i.pair === 'text/surface')).toBe(true);
  });

  it('generates complete CSS custom properties and honors reduced motion', () => {
    const theme = getDefaultTheme('dark');
    const colorVars = colorsToCssVars(theme.colors);
    expect(colorVars['--gym-primary']).toBe(theme.colors.primary);
    expect(colorVars['--gym-sub-active-soft']).toBe(theme.colors.subActive.softBg);
    expect(colorVars['--gym-att-rejected']).toBe(theme.colors.attRejected.text);
    const vars = themeToCssVars(theme);
    expect(vars['--gym-radius-card']).toBe(`${theme.appearance.radiusCardPx}px`);

    const set = new Map<string, string>();
    const dataset: Record<string, string | undefined> = {};
    const classes = new Map<string, boolean>();
    applyThemeToElement(
      {
        style: { setProperty: (k, v) => void set.set(k, v) },
        dataset,
        classList: { toggle: (t, f) => void classes.set(t, Boolean(f)) },
      },
      { ...theme, appearance: { ...theme.appearance, motion: 'system' } },
      true,
    );
    expect(dataset['motion']).toBe('reduced');
    expect(set.get('--gym-bg')).toBe(theme.colors.bg);
    expect(classes.get('dark')).toBe(true);
  });

  it('derives AA brand text (--gym-primary-text) and keeps text legible over ambient canvas glows', () => {
    for (const theme of BUILT_IN_THEMES) {
      const vars = themeToCssVars(theme);
      const c = theme.colors;
      const brandText = vars['--gym-primary-text']!;
      const min = theme.key === 'high-contrast' ? 7 : 4.5;
      expect(vars['--gym-primary']).toBe(c.primary);
      expect(vars['--gym-primary-text-rgb']).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
      for (const bg of [c.surface, c.surfaceAlt, c.primarySoft, c.bg]) {
        expect(contrastRatio(brandText, bg), `${theme.key}: primaryText on ${bg}`).toBeGreaterThanOrEqual(min);
      }
      // Semantic badges/alerts: tone text on soft background and foreground on solid fill.
      for (const [name, tone] of Object.entries({ success: c.success, warning: c.warning, danger: c.danger, info: c.info })) {
        expect(contrastRatio(tone.text, tone.softBg), `${theme.key}: ${name} text on softBg`).toBeGreaterThanOrEqual(min);
        expect(contrastRatio(tone.onSolid, tone.solid), `${theme.key}: ${name} onSolid on solid`).toBeGreaterThanOrEqual(4.5);
      }
      if (theme.key !== 'high-contrast') {
        const dark = theme.mode === 'dark';
        for (const glow of [mixHex(c.bg, c.primary, dark ? 0.11 : 0.07), mixHex(c.bg, c.accent, dark ? 0.08 : 0.05)]) {
          expect(contrastRatio(c.text, glow), `${theme.key}: text on glow`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(c.textMuted, glow), `${theme.key}: muted on glow`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    // Deep button fill override remains exact for buttons while derived text tone adapts for AA.
    const overridden = applyColorOverrides(getBuiltInTheme('dark-professional'), { primary: '#e11d48' });
    const vars = colorsToCssVars(overridden.colors);
    expect(vars['--gym-primary']).toBe('#e11d48');
    expect(contrastRatio(vars['--gym-primary-text']!, overridden.colors.primarySoft)).toBeGreaterThanOrEqual(4.5);
  });

  it('resolves every var(--gym-*) and -rgb reference used by renderer TS/TSX/CSS across all 9 presets', () => {
    const root = path.resolve('src/renderer/src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(tsx|ts|css)$/.test(entry.name)) files.push(full);
      }
    };
    walk(root);
    const indexCss = fs.readFileSync(path.join(root, 'styles/index.css'), 'utf8');
    const locallyDefined = new Set(
      [...indexCss.matchAll(/(--gym-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!),
    );
    const referenced = new Set<string>();
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const m of text.matchAll(/var\(\s*(--gym-[a-z0-9-]+)/g)) {
        referenced.add(m[1]!);
      }
    }
    expect(referenced.size).toBeGreaterThan(25);
    for (const theme of BUILT_IN_THEMES) {
      const vars = themeToCssVars(theme);
      const missing = [...referenced].filter((name) => !(name in vars) && !locallyDefined.has(name));
      const missingRgb = [...referenced].filter((name) => name.endsWith('-rgb') && !(name in vars));
      expect(missing, `${theme.key} missing vars`).toEqual([]);
      expect(missingRgb, `${theme.key} missing -rgb vars`).toEqual([]);
    }
  });

  it('keeps raw hex colors out of renderer TSX components (single token source)', () => {
    const root = path.resolve('src/renderer/src');
    if (!fs.existsSync(root)) return;
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          if (/#[0-9a-fA-F]{3,8}\b/.test(text)) offenders.push(path.relative(process.cwd(), full));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
