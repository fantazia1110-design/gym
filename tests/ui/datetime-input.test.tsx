import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { TextInput } from '@renderer/components/ui';
import { I18nProvider } from '@renderer/i18n/I18nProvider';
import { ThemeProvider } from '@renderer/theme/ThemeProvider';

function DateField() {
  const [date, setDate] = useState('2026-12-10');
  return <><TextInput aria-label="Pick a date" type="date" value={date} onChange={(event) => setDate(event.currentTarget.value)} /><output>{date}</output></>;
}

function TimeField({ timeFormat = '12h' }: { timeFormat?: '12h' | '24h' }) {
  const [time, setTime] = useState('10:30');
  return <><TextInput aria-label="Pick a time" type="time" timeFormat={timeFormat} className="w-28" value={time} onChange={(event) => setTime(event.currentTarget.value)} /><output>{time}</output></>;
}

describe('DateTimeInput', () => {
  beforeEach(() => localStorage.removeItem('gym.ui-typography.v2'));

  it('shows English digits in date fields by default even when the app UI is Arabic', () => {
    localStorage.removeItem('gym.ui-typography.v2');
    const { container } = render(<I18nProvider initialLocale="ar"><ThemeProvider><DateField /></ThemeProvider></I18nProvider>);
    const display = container.querySelector('.date-time-display-value')?.textContent ?? '';
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('button', { name: 'اختيار التاريخ' })).toHaveClass('justify-self-end');
    expect(display).toMatch(/[0-9]/);
    expect(display).not.toMatch(/[٠-٩]/);
  });

  it('renders Arabic-Indic digits in the date field when selected in typography settings', () => {
    localStorage.setItem('gym.ui-typography.v2', JSON.stringify({ digitStyle: 'arabic' }));
    const { container } = render(<I18nProvider initialLocale="ar"><ThemeProvider><DateField /></ThemeProvider></I18nProvider>);
    const display = container.querySelector('.date-time-display-value')?.textContent ?? '';
    expect(display).toMatch(/[٠-٩]/);
    expect(display).not.toMatch(/[0-9]/);
  });

  it('opens the app-themed calendar and changes the native ISO value through the common input API', async () => {
    const user = userEvent.setup();
    render(<I18nProvider initialLocale="en"><ThemeProvider><DateField /></ThemeProvider></I18nProvider>);
    const field = screen.getByLabelText('Pick a date');
    const fieldBounds = { x: 40, y: 100, width: 360, height: 44, top: 100, right: 400, bottom: 144, left: 40, toJSON: () => ({}) } as DOMRect;
    field.getBoundingClientRect = () => fieldBounds;

    await user.click(screen.getByRole('button', { name: 'Choose date' }));
    const trigger = screen.getByRole('button', { name: 'Choose date' });
    const calendar = screen.getByRole('dialog', { name: 'Choose date' });
    expect(calendar).toBeInTheDocument();
    expect(calendar).toHaveClass('fixed');
    expect(calendar).toHaveStyle({ top: '152px', left: '40px', width: '360px' });
    expect(trigger.parentElement).toContainElement(screen.getByLabelText('Pick a date'));
    expect(trigger).toHaveClass('icon-tile', 'col-start-1', 'row-start-1', 'justify-self-end');
    expect(screen.getByRole('button', { name: 'Previous month' })).toHaveClass('icon-tile');
    expect(calendar.querySelectorAll('[style*="grid-template-columns: repeat(7"]')).toHaveLength(2);

    await user.click(trigger);
    expect(screen.queryByRole('dialog', { name: 'Choose date' })).not.toBeInTheDocument();
    await user.click(field);
    expect(screen.getByRole('dialog', { name: 'Choose date' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '15' }));
    await waitFor(() => expect(screen.getByText('2026-12-15')).toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Choose date' })).not.toBeInTheDocument();
  });

  it('updates time values with the app-styled hour and minute controls', async () => {
    const user = userEvent.setup();
    render(<I18nProvider initialLocale="en"><ThemeProvider><TimeField /></ThemeProvider></I18nProvider>);
    expect(screen.getByLabelText('Pick a time').parentElement).toHaveClass('w-28');
    expect(document.querySelector('.date-time-display-value')).toHaveAttribute('dir', 'ltr');
    await user.click(screen.getByRole('button', { name: 'Choose time' }));
    await user.click(screen.getByRole('button', { name: 'Increase hour' }));
    await waitFor(() => expect(screen.getByText('11:30', { selector: 'output' })).toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Choose time' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Toggle AM/PM' }));
    await waitFor(() => expect(screen.getByText('23:30', { selector: 'output' })).toBeInTheDocument());
    expect(document.querySelector('.date-time-display-value')).toHaveTextContent('11:30 PM');
  });

  it('shows full Arabic صباحًا/مساءً labels in 12-hour mode', async () => {
    const user = userEvent.setup();
    render(<I18nProvider initialLocale="ar"><ThemeProvider><TimeField /></ThemeProvider></I18nProvider>);
    expect(document.querySelector('.date-time-display-value')).toHaveTextContent('10:30');
    expect(document.querySelector('.date-time-display-value')).toHaveTextContent('صباحًا');
    await user.click(screen.getByRole('button', { name: 'اختيار الوقت' }));
    expect(screen.getByRole('dialog', { name: 'اختيار الوقت' })).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: 'تبديل صباحًا ومساءً' })).toHaveTextContent('صباحًا');
    await user.click(screen.getByRole('button', { name: 'تبديل صباحًا ومساءً' }));
    expect(screen.getByRole('button', { name: 'تبديل صباحًا ومساءً' })).toHaveTextContent('مساءً');
    expect(document.querySelector('.date-time-display-value')).toHaveTextContent('10:30');
    expect(document.querySelector('.date-time-display-value')).toHaveTextContent('مساءً');
  });

  it('supports 24-hour display without the meridiem toggle', async () => {
    render(<I18nProvider initialLocale="en"><ThemeProvider><TimeField timeFormat="24h" /></ThemeProvider></I18nProvider>);
    expect(document.querySelector('.date-time-display-value')).toHaveTextContent('10:30');
    expect(screen.queryByRole('button', { name: 'Toggle AM/PM' })).not.toBeInTheDocument();
  });

  it('keeps minimum and maximum dates unavailable in the custom calendar', async () => {
    const user = userEvent.setup();
    render(<I18nProvider initialLocale="en"><ThemeProvider><TextInput aria-label="Pick date" type="date" value="2026-12-10" min="2026-12-10" max="2026-12-20" onChange={() => undefined} /></ThemeProvider></I18nProvider>);
    await user.click(screen.getByRole('button', { name: 'Choose date' }));
    expect(screen.getByRole('button', { name: '9' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '21' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '10' })).toBeEnabled();
  });
});
