import type { MessageKey } from '@shared/i18n/messages';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import {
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
import { COMMON_TIMEZONES, selectedCurrencyNeedsRate, type WeekdayKey, type WizardFormState } from '../wizard-form';

const WEEKDAYS: readonly WeekdayKey[] = ['6', '0', '1', '2', '3', '4', '5'];
const CONTACT_ERROR_KEYS = ['nameEn', 'email', 'address', 'city', 'taxRegistrationNo'] as const;
const REGIONAL_ERROR_KEYS = ['defaultCurrencyCode', 'nonBaseExchangeRateMicros', 'timezone', 'dateFormat', 'weekStartsOn'] as const;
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
  const tzOptions = COMMON_TIMEZONES.includes(form.timezone as (typeof COMMON_TIMEZONES)[number])
    ? COMMON_TIMEZONES
    : [form.timezone, ...COMMON_TIMEZONES];
  const optional = t('common.optional');

  const contactFilled = [form.nameEn, form.email, form.address, form.city, form.taxRegistrationNo].some((v) => v.trim() !== '');
  const contactErrors = countGroupErrors(errors, CONTACT_ERROR_KEYS);

  const regionalChanged =
    needsRate ||
    form.fxRateMajor.trim() !== '' ||
    form.defaultCurrencyCode !== info.defaults.currencyCode ||
    form.timezone !== info.defaults.timezone ||
    form.dateFormat !== info.defaults.dateFormat ||
    form.weekStartsOn !== 6;
  const regionalErrors = countGroupErrors(errors, REGIONAL_ERROR_KEYS);

  const hoursCustomized = WEEKDAYS.some((d) => {
    const day = form.workingHours[d];
    return day.closed || day.open !== (d === '5' ? '10:00' : '08:00') || day.close !== '23:00';
  });
  const scheduleChanged = hoursCustomized || form.holidaysText.trim() !== '';
  const scheduleErrors = countGroupErrors(errors, SCHEDULE_ERROR_KEYS);

  return (
    <div className="space-y-4">
      <FormSection title={t('setup.sectionIdentity')} description={t('setup.requiredFirstHint')}>
        <div className="grid gap-3.5 sm:grid-cols-2">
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
      </FormSection>

      <Disclosure
        title={t('setup.moreContact')}
        summary={t('setup.moreContactSummary')}
        defaultOpen={contactFilled}
        hasError={contactErrors > 0}
        errorCount={contactErrors}
      >
        <div className="space-y-3.5">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label={t('setup.gymNameEn')} htmlFor="gym-name-en" optionalBadge={optional} error={errors['nameEn']}>
              <TextInput
                id="gym-name-en"
                dir="ltr"
                placeholder="Strength Club"
                value={form.nameEn}
                onChange={(e) => patch({ nameEn: e.target.value })}
                aria-invalid={Boolean(errors['nameEn'])}
              />
            </Field>
            <Field label={t('setup.email')} htmlFor="gym-email" optionalBadge={optional} error={errors['email']}>
              <TextInput
                id="gym-email"
                dir="ltr"
                type="email"
                placeholder="info@club.example"
                value={form.email}
                onChange={(e) => patch({ email: e.target.value })}
                aria-invalid={Boolean(errors['email'])}
                autoComplete="email"
              />
            </Field>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label={t('setup.address')} htmlFor="gym-address" optionalBadge={optional} error={errors['address']} className="sm:col-span-2">
              <TextInput
                id="gym-address"
                value={form.address}
                onChange={(e) => patch({ address: e.target.value })}
                aria-invalid={Boolean(errors['address'])}
                autoComplete="street-address"
              />
            </Field>
            <Field label={t('setup.city')} htmlFor="gym-city" optionalBadge={optional} error={errors['city']}>
              <TextInput
                id="gym-city"
                value={form.city}
                onChange={(e) => patch({ city: e.target.value })}
                aria-invalid={Boolean(errors['city'])}
              />
            </Field>
            <Field label={t('setup.taxNo')} htmlFor="gym-tax" optionalBadge={optional} error={errors['taxRegistrationNo']}>
              <TextInput
                id="gym-tax"
                dir="ltr"
                value={form.taxRegistrationNo}
                onChange={(e) => patch({ taxRegistrationNo: e.target.value })}
                aria-invalid={Boolean(errors['taxRegistrationNo'])}
              />
            </Field>
          </div>
        </div>
      </Disclosure>

      <Disclosure
        title={t('setup.sectionRegional')}
        summary={<bdi dir="ltr" className="font-mono">{form.defaultCurrencyCode} · {form.timezone}</bdi>}
        defaultOpen={regionalChanged}
        hasError={regionalErrors > 0}
        errorCount={regionalErrors}
      >
        <div className="grid gap-3.5 sm:grid-cols-2">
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
          <Field label={t('setup.timezone')} htmlFor="gym-tz" required error={errors['timezone']}>
            <SelectInput
              id="gym-tz"
              value={form.timezone}
              onChange={(e) => patch({ timezone: e.target.value })}
              aria-invalid={Boolean(errors['timezone'])}
            >
              {tzOptions.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </SelectInput>
          </Field>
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
      </Disclosure>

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
