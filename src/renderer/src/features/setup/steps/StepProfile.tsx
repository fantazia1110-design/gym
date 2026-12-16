import { useState, type ChangeEvent } from 'react';
import { ImagePlus } from 'lucide-react';
import type { MessageKey } from '@shared/i18n/messages';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import {
  Button,
  Checkbox,
  Disclosure,
  Field,
  FormSection,
  SelectInput,
  TextareaInput,
  TextInput,
  countGroupErrors,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';
import { COUNTRY_OPTIONS, selectedCurrencyNeedsRate, type WeekdayKey, type WizardFormState } from '../wizard-form';

const WEEKDAYS: readonly WeekdayKey[] = ['6', '0', '1', '2', '3', '4', '5'];
const SCHEDULE_ERROR_KEYS = ['workingHours', 'holidays'] as const;

interface Props {
  form: WizardFormState;
  patch: (p: Partial<WizardFormState>) => void;
  errors: Record<string, string>;
  info: BootstrapInfoDto;
}

export function StepProfile({ form, patch, errors, info }: Props) {
  const { t, locale } = useI18n();
  const needsRate = selectedCurrencyNeedsRate(info, form.defaultCurrencyCode);
  const optional = t('common.optional');
  const selectedCountry = COUNTRY_OPTIONS.find((option) => option.code === form.country);
  const countryOptions = selectedCountry
    ? COUNTRY_OPTIONS
    : [{ code: form.country, ar: form.country, en: form.country }, ...COUNTRY_OPTIONS];

  const hoursCustomized = WEEKDAYS.some((d) => {
    const day = form.workingHours[d];
    return day.closed || day.open !== (d === '5' ? '10:00' : '08:00') || day.close !== '23:00';
  });
  const scheduleChanged = hoursCustomized || form.holidaysText.trim() !== '';
  const scheduleErrors = countGroupErrors(errors, SCHEDULE_ERROR_KEYS);
  const [logoError, setLogoError] = useState('');

  const handleLogoFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    setLogoError('');
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setLogoError(t('setup.logoInvalid'));
      return;
    }
    if (file.size > 700 * 1024) {
      setLogoError(t('setup.logoTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setLogoError(t('setup.logoInvalid'));
        return;
      }
      patch({ logoImageDataUrl: reader.result });
    };
    reader.onerror = () => setLogoError(t('setup.logoInvalid'));
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-5">
      <FormSection
        title={t('setup.sectionIdentity')}
        description={t('setup.requiredFirstHint')}
        framed
        className="space-y-4 p-4 sm:p-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('setup.gymNameAr')} htmlFor="gym-name" required error={errors['name']}>
            <TextInput
              id="gym-name"
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
              aria-invalid={Boolean(errors['name'])}
              autoComplete="organization"
              placeholder={locale === 'ar' ? 'مثال: نادي القوة' : 'e.g. Strength Club'}
            />
          </Field>
          <Field label={t('setup.phone')} htmlFor="gym-phone" required error={errors['phone']}>
            <TextInput
              id="gym-phone"
              dir="ltr"
              inputMode="tel"
              placeholder="01001234567"
              value={form.phone}
              onChange={(e) => patch({ phone: e.target.value })}
              aria-invalid={Boolean(errors['phone'])}
              autoComplete="tel"
            />
          </Field>
        </div>
        <Field label={t('setup.logo')} htmlFor="gym-logo" optionalBadge={optional}>
          <div className="flex flex-col gap-4 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/50 p-4 sm:flex-row sm:items-center">
            {form.logoImageDataUrl ? (
              <img src={form.logoImageDataUrl} alt={t('setup.logoAlt')} className="size-20 shrink-0 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface)] object-contain p-1" />
            ) : (
              <span className="flex size-20 shrink-0 items-center justify-center rounded-xl border border-dashed border-[var(--gym-border-strong)] bg-[var(--gym-surface)] text-[var(--gym-primary-text)]"><ImagePlus aria-hidden="true" className="size-7" /></span>
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.logoHint')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="gym-logo" className="gym-button relative inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-[calc(var(--gym-radius-button)-2px)] border border-[var(--gym-border)] px-3 text-sm font-bold hover:bg-[var(--gym-surface-alt)]"><ImagePlus aria-hidden="true" className="size-4" />{t('setup.logoChoose')}</label>
                {form.logoImageDataUrl ? <Button type="button" size="sm" variant="outline" onClick={() => { patch({ logoImageDataUrl: '' }); setLogoError(''); }}>{t('setup.logoRemove')}</Button> : null}
              </div>
              {logoError ? <p role="alert" className="text-xs font-semibold text-[var(--gym-danger)]">{logoError}</p> : null}
            </div>
            <input id="gym-logo" className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoFile} />
          </div>
        </Field>
      </FormSection>

      <FormSection
        title={t('setup.sectionRegional')}
        action={<span className="inline-flex items-center rounded-full border border-[var(--gym-border)] bg-[var(--gym-surface)] px-2.5 py-1 text-xs font-bold"><bdi dir="ltr" className="font-mono">{form.defaultCurrencyCode}</bdi></span>}
        framed
        className="space-y-4 p-4 sm:p-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('setup.country')} htmlFor="gym-country" required>
            <SelectInput
              id="gym-country"
              value={form.country}
              onChange={(event) => {
                const country = event.currentTarget.value;
                const timezone = COUNTRY_OPTIONS.find((option) => option.code === country)?.timezone ?? form.timezone;
                patch(country === 'EG'
                  ? { country, timezone, defaultCurrencyCode: 'EGP', dateFormat: 'dd/MM/yyyy' }
                  : { country, timezone });
              }}
            >
              {countryOptions.map((country) => (
                <option key={country.code} value={country.code}>{locale === 'ar' ? country.ar : country.en}</option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('setup.currency')} htmlFor="gym-currency" required error={errors['defaultCurrencyCode']}>
            <SelectInput
              id="gym-currency"
              value={form.defaultCurrencyCode}
              onChange={(e) => patch({ defaultCurrencyCode: e.target.value })}
              aria-invalid={Boolean(errors['defaultCurrencyCode'])}
            >
              {info.catalogs.currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {locale === 'ar' ? c.nameAr : c.nameEn}{c.isBase ? (locale === 'ar' ? ' (أساسية)' : ' (base)') : ''}
                </option>
              ))}
            </SelectInput>
          </Field>
          {needsRate ? (
            <Field label={t('setup.fxRate')} htmlFor="gym-fx" required error={errors['nonBaseExchangeRateMicros']}>
              <TextInput
                id="gym-fx"
                dir="ltr"
                inputMode="decimal"
                placeholder="0.020833"
                value={form.fxRateMajor}
                onChange={(e) => patch({ fxRateMajor: e.target.value })}
                aria-invalid={Boolean(errors['nonBaseExchangeRateMicros'])}
              />
            </Field>
          ) : null}
          <Field label={t('setup.dateFormat')} htmlFor="gym-df" required error={errors['dateFormat']}>
            <SelectInput
              id="gym-df"
              value={form.dateFormat}
              onChange={(e) => patch({ dateFormat: e.target.value as WizardFormState['dateFormat'] })}
              aria-invalid={Boolean(errors['dateFormat'])}
            >
              <option value="yyyy-MM-dd">YYYY-MM-DD</option>
              <option value="dd/MM/yyyy">DD/MM/YYYY</option>
              <option value="dd-MM-yyyy">DD-MM-YYYY</option>
              <option value="MM/dd/yyyy">MM/DD/YYYY</option>
            </SelectInput>
          </Field>
          <Field label={t('setup.weekStart')} htmlFor="gym-ws" error={errors['weekStartsOn']}>
            <SelectInput
              id="gym-ws"
              value={String(form.weekStartsOn)}
              onChange={(e) => patch({ weekStartsOn: Number(e.target.value) })}
              aria-invalid={Boolean(errors['weekStartsOn'])}
            >
              {WEEKDAYS.map((d) => (
                <option key={d} value={d}>{t(`days.${d}` as MessageKey)}</option>
              ))}
            </SelectInput>
          </Field>
        </div>
      </FormSection>

      <Disclosure
        title={t('setup.scheduleAndHolidays')}
        summary={
          scheduleChanged ? (
            t('setup.scheduleCustomSummary')
          ) : (
            <span className="inline-flex items-baseline gap-1">
              <span>{t('setup.daysSatThu')}</span>
              <bdi dir="ltr" className="font-mono">08:00–23:00</bdi>
              <span aria-hidden="true">·</span>
              <span>{t('days.5')}</span>
              <bdi dir="ltr" className="font-mono">10:00–23:00</bdi>
            </span>
          )
        }
        defaultOpen={scheduleChanged}
        hasError={scheduleErrors > 0}
        errorCount={scheduleErrors}
      >
        <p className="mb-3 text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('setup.workingHoursDesc')}</p>
        <div className="overflow-hidden rounded-[calc(var(--gym-radius-input)-2px)] border border-[var(--gym-border)]">
          {WEEKDAYS.map((d, idx) => {
            const day = form.workingHours[d];
            const dayName = t(`days.${d}` as MessageKey);
            const isStart = Number(d) === form.weekStartsOn;
            return (
              <div
                key={d}
                className={cn(
                  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2 sm:grid-cols-[minmax(6.5rem,1fr)_auto_auto]',
                  idx > 0 && 'border-t border-[var(--gym-border)]',
                  day.closed && 'opacity-75',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-[0.82rem] font-semibold">{dayName}</span>
                  {isStart ? (
                    <span className="rounded-md bg-[var(--gym-primary-soft)] px-1.5 py-px text-[0.75rem] font-semibold whitespace-nowrap text-[var(--gym-primary-text)]">
                      {t('setup.weekStart')}
                    </span>
                  ) : null}
                </div>
                <Checkbox
                  label={<span className="text-xs font-normal">{t('setup.closed')}</span>}
                  className="gap-2"
                  checked={day.closed}
                  onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, closed: e.target.checked } } })}
                />
                <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:flex-nowrap sm:justify-end">
                  <span className="text-[0.8125rem] text-[var(--gym-text-muted)]">{t('setup.opensAt')}</span>
                  <TextInput
                    type="time"
                    dir="ltr"
                    className="min-h-8 w-[7rem] px-2 text-xs"
                    aria-label={`${dayName} open`}
                    disabled={day.closed}
                    value={day.open}
                    onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, open: e.target.value } } })}
                  />
                  <span className="text-[0.8125rem] text-[var(--gym-text-muted)]">{t('setup.closesAt')}</span>
                  <TextInput
                    type="time"
                    dir="ltr"
                    className="min-h-8 w-[7rem] px-2 text-xs"
                    aria-label={`${dayName} close`}
                    disabled={day.closed}
                    value={day.close}
                    onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, close: e.target.value } } })}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3.5">
          <Field
            label={t('setup.holidays')}
            htmlFor="gym-holidays"
            optionalBadge={optional}
            error={errors['holidays']}
            hint={t('setup.holidaysFormat')}
          >
            <TextareaInput
              id="gym-holidays"
              dir="ltr"
              rows={2}
              className="min-h-16 py-2 font-mono text-xs"
              placeholder="2027-01-07, 2027-04-25"
              value={form.holidaysText}
              onChange={(e) => patch({ holidaysText: e.target.value })}
              aria-invalid={Boolean(errors['holidays'])}
            />
          </Field>
        </div>
      </Disclosure>
    </div>
  );
}
