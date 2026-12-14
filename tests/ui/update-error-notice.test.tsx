import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UpdateErrorNotice } from '@renderer/features/home/UpdateErrorNotice';
import { I18nProvider } from '@renderer/i18n/I18nProvider';

describe('UpdateErrorNotice', () => {
  it('shows a safe localized message without exposing updater URLs or diagnostics', () => {
    render(
      <I18nProvider initialLocale="ar">
        <UpdateErrorNotice />
      </I18nProvider>,
    );

    const notice = screen.getByRole('alert');
    expect(notice).toHaveTextContent('تعذّر تنزيل التحديث أو التحقق منه. حاول مرة أخرى بعد قليل.');
    expect(notice).not.toHaveTextContent('Cannot download');
    expect(notice).not.toHaveTextContent('https://');
  });
});
