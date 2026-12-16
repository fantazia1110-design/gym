import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve();

describe('Windows NSIS installer presentation', () => {
  it('ships an Arabic-only RTL installer with legible copy and configured MUI contrast', () => {
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      scripts: { 'dist:win': string };
      build: {
        toolsets: { nsis: string };
        nsis: { installerLanguages: string[]; include: string; warningsAsErrors: boolean };
      };
    };
    const nsis = packageJson.build.nsis;
    const scriptPath = path.resolve(root, nsis.include);

    expect(packageJson.build.toolsets.nsis).toBe('1.2.1');
    expect(packageJson.scripts['dist:win']).toContain('scripts/build-win-installer.mjs');
    const script = fs.readFileSync(scriptPath, 'utf8').replace(/^\uFEFF/, '');

    expect(nsis.installerLanguages).toEqual(['ar_SA']);
    expect(nsis.warningsAsErrors).toBe(false);
    expect(script).toContain('!define MUI_RTL');
    expect(script).toContain('!define /redef MUI_BGCOLOR "F6F8F4"');
    expect(script).toContain('!define /redef MUI_TEXTCOLOR "17231A"');
    expect(script).toContain('MUI_DIRECTORYPAGE_TEXT_TOP "اختر مجلد تثبيت GYMORA');
    expect(script).toContain('MUI_DIRECTORYPAGE_TEXT_DESTINATION "مجلد التثبيت:');
    expect(script).toContain('MUI_DIRECTORYPAGE_TEXT_BROWSE "استعراض...');
    expect(script).toContain('الخطوة ١ من ٤');
    expect(script).toContain('الخطوة ٢ من ٤');
    expect(script).toContain('الخطوة ٣ من ٤');
    expect(script).toContain('الخطوة ٤ من ٤');
    expect(script).toContain('سيثبت هذا المعالج GYMORA');
    expect(script).toContain('اكتمل تثبيت GYMORA');
    expect(script).toContain('✓');
    expect(script).not.toContain('تنصيب');
    expect(fs.existsSync(path.join(root, 'build/installerSidebar.bmp'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build/installerHeader.bmp'))).toBe(true);
  });

  it('generates correctly sized 24-bit Windows bitmaps for the NSIS wizard', () => {
    for (const [fileName, expectedSize] of [
      ['installerSidebar.bmp', [164, 314]],
      ['installerHeader.bmp', [150, 57]],
      ['installerArabicLabels.bmp', [164, 112]],
    ] as const) {
      const bmp = fs.readFileSync(path.join(root, 'build', fileName));
      expect(bmp.subarray(0, 2).toString('ascii')).toBe('BM');
      expect(bmp.readInt32LE(18)).toBe(expectedSize[0]);
      expect(bmp.readInt32LE(22)).toBe(expectedSize[1]);
      expect(bmp.readUInt16LE(28)).toBe(24);
    }
  });
});
