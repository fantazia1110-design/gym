import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from '@renderer/components/ui';
import { I18nProvider, useI18n } from '@renderer/i18n/I18nProvider';
import { ThemeProvider, useTheme } from '@renderer/theme/ThemeProvider';

function Probe() {
  const { themeKey, setThemeKey, setDensity, setTypography, resetTypography } = useTheme();
  const { setLocale, t } = useI18n();
  return (
    <div>
      <span data-testid="theme-key">{themeKey}</span>
      <Button onClick={() => setThemeKey('light-professional')}>Light</Button>
      <Button onClick={() => setDensity('compact')}>Compact</Button>
      <Button onClick={() => { setTypography('arabicFont', 'tajawal'); setTypography('englishFont', 'manrope'); setTypography('numericFont', 'roboto-mono'); setTypography('digitStyle', 'arabic'); setTypography('fontSizeLargePx', 19); setTypography('fontSizeSmallPx', 14); setTypography('lineHeight', 'relaxed'); setTypography('tableStyle', 'grid'); setTypography('tableAlign', 'center'); }}>Typography</Button>
      <Button onClick={resetTypography}>Reset typography</Button>
      <Button onClick={() => setLocale('en')}>English</Button>
      <span>{t('common.next')}</span>
    </div>
  );
}

describe('ThemeProvider & I18nProvider', () => {
  it('applies token variables, typography controls, persistence, density, dark/light and RTL/LTR', async () => {
    localStorage.removeItem('gym.ui-typography.v2');
    const user = userEvent.setup();
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="midnight-black" initialDensity="comfortable">
          <Probe />
        </ThemeProvider>
      </I18nProvider>,
    );
    const root = document.documentElement;
    expect(root.dir).toBe('rtl');
    expect(root.lang).toBe('ar');
    expect(root.dataset['theme']).toBe('midnight-black');
    expect(root.dataset['mode']).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.getPropertyValue('--gym-primary')).toMatch(/^#[0-9a-f]{6}$/i);
    expect(root.style.getPropertyValue('--gym-density')).toBe('comfortable');
    expect(root.style.getPropertyValue('--gym-font-arabic')).toContain('Cairo');
    expect(root.style.getPropertyValue('--gym-font-size-large')).toBe('16px');
    expect(root.style.getPropertyValue('--gym-font-size-small')).toBe('13px');
    expect(root.dataset['tableStyle']).toBe('striped');
    expect(root.dataset['digitStyle']).toBe('english');
    expect(screen.getByText('التالي')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Typography' }));
    expect(root.style.getPropertyValue('--gym-font-arabic')).toContain('Tajawal');
    expect(root.style.getPropertyValue('--gym-font-english')).toContain('Manrope');
    expect(root.style.getPropertyValue('--gym-font-numeric')).toContain('Roboto Mono');
    expect(root.dataset['digitStyle']).toBe('arabic');
    expect(root.style.getPropertyValue('--gym-font-size-large')).toBe('19px');
    expect(root.style.getPropertyValue('--gym-font-size-small')).toBe('14px');
    expect(root.style.getPropertyValue('--gym-font-size')).toBe('19px');
    expect(root.style.getPropertyValue('--gym-body-line-height')).toBe('1.8');
    expect(root.dataset['tableStyle']).toBe('grid');
    expect(root.dataset['tableAlign']).toBe('center');
    expect(JSON.parse(localStorage.getItem('gym.ui-typography.v2') ?? '{}')).toMatchObject({ arabicFont: 'tajawal', englishFont: 'manrope', numericFont: 'roboto-mono', digitStyle: 'arabic', fontSizeLargePx: 19, fontSizeSmallPx: 14, tableAlign: 'center' });
    await user.click(screen.getByRole('button', { name: 'Reset typography' }));
    expect(root.style.getPropertyValue('--gym-font-size-large')).toBe('16px');
    expect(root.style.getPropertyValue('--gym-font-size-small')).toBe('13px');
    expect(root.style.getPropertyValue('--gym-font-size')).toBe('16px');
    expect(root.dataset['digitStyle']).toBe('english');
    expect(root.dataset['tableStyle']).toBe('striped');

    await user.click(screen.getByRole('button', { name: 'Light' }));
    expect(root.dataset['theme']).toBe('light-professional');
    expect(root.dataset['mode']).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Compact' }));
    expect(root.dataset['density']).toBe('compact');

    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(root.dir).toBe('ltr');
    expect(root.lang).toBe('en');
    expect(screen.getByText('Next')).toBeInTheDocument();
  });

  it('defaults to English digits and migrates legacy text-size settings to the two-size scale', () => {
    localStorage.setItem('gym.ui-typography.v2', JSON.stringify({ digitStyle: 'locale', fontSizePx: 18 }));
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="midnight-black" initialDensity="comfortable">
          <Probe />
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(document.documentElement.dataset['digitStyle']).toBe('english');
    expect(document.documentElement.style.getPropertyValue('--gym-font-size-large')).toBe('18px');
    expect(document.documentElement.style.getPropertyValue('--gym-font-size-small')).toBe('15px');
    expect(JSON.parse(localStorage.getItem('gym.ui-typography.v2') ?? '{}')).toMatchObject({ digitStyle: 'english', fontSizeLargePx: 18, fontSizeSmallPx: 15 });
  });
});
