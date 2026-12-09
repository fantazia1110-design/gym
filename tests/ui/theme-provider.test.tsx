import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from '@renderer/components/ui';
import { I18nProvider, useI18n } from '@renderer/i18n/I18nProvider';
import { ThemeProvider, useTheme } from '@renderer/theme/ThemeProvider';

function Probe() {
  const { themeKey, setThemeKey, setDensity } = useTheme();
  const { setLocale, t } = useI18n();
  return (
    <div>
      <span data-testid="theme-key">{themeKey}</span>
      <Button onClick={() => setThemeKey('light-professional')}>Light</Button>
      <Button onClick={() => setDensity('compact')}>Compact</Button>
      <Button onClick={() => setLocale('en')}>English</Button>
      <span>{t('common.next')}</span>
    </div>
  );
}

describe('ThemeProvider & I18nProvider', () => {
  it('applies token variables, density, dark/light class and RTL/LTR direction to documentElement', async () => {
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
    expect(screen.getByText('التالي')).toBeInTheDocument();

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
});
