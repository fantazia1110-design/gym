import type { MessageKey } from '@shared/i18n/messages';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import { Checkbox, Field, FormSection, SelectInput, TextareaInput, TextInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';
import { COMMON_TIMEZONES, selectedCurrencyNeedsRate, type WeekdayKey, type WizardFormState } from '../wizard-form';

const WEEKDAYS: readonly WeekdayKey[] = ['6', '0', '1', '2', '3', '4', '5'];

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

  return (
    <div className="space-y-4">
      <FormSection title={t('setup.sectionIdentity')} description={t('setup.sectionIdentityDesc')}>
        <div className="space-y-3.5">
          <div className="grid gap-3.5 md:grid-cols-2">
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
            <Field label={t('setup.gymNameEn')} htmlFor="gym-name-en" optionalBadge={optional} error={errors['nameEn']}>
              <TextInput id="gym-name-en" dir="ltr" placeholder="Strength Club" value={form.nameEn} onChange={(e) => patch({ nameEn: e.target.value })} />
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
              />
            </Field>
            <Field label={t('setup.email')} htmlFor="gym-email" optionalBadge={optional} error={errors['email']}>
              <TextInput id="gym-email" dir="ltr" type="email" placeholder="info@club.example" value={form.email} onChange={(e) => patch({ email: e.target.value })} autoComplete="email" />
            </Field>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-[1.4fr_0.8fr_1fr]">
            <Field label={t('setup.address')} htmlFor="gym-address" optionalBadge={optional} error={errors['address']}>
              <TextInput id="gym-address" value={form.address} onChange={(e) => patch({ address: e.target.value })} autoComplete="street-address" />
            </Field>
            <Field label={t('setup.city')} htmlFor="gym-city" optionalBadge={optional} error={errors['city']}>
              <TextInput id="gym-city" value={form.city} onChange={(e) => patch({ city: e.target.value })} />
            </Field>
            <Field label={t('setup.taxNo')} htmlFor="gym-tax" optionalBadge={optional} error={errors['taxRegistrationNo']}>
              <TextInput id="gym-tax" dir="ltr" value={form.taxRegistrationNo} onChange={(e) => patch({ taxRegistrationNo: e.target.value })} />
            </Field>
          </div>
        </div>
      </FormSection>

      <FormSection title={t('setup.sectionRegional')} description={t('setup.sectionRegionalDesc')}>
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          <Field label={t('setup.currency')} htmlFor="gym-currency" required error={errors['defaultCurrencyCode']}>
            <SelectInput id="gym-currency" value={form.defaultCurrencyCode} onChange={(e) => patch({ defaultCurrencyCode: e.target.value })}>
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
            <SelectInput id="gym-tz" value={form.timezone} onChange={(e) => patch({ timezone: e.target.value })}>
              {tzOptions.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('setup.dateFormat')} htmlFor="gym-df" required error={errors['dateFormat']}>
            <SelectInput id="gym-df" value={form.dateFormat} onChange={(e) => patch({ dateFormat: e.target.value as WizardFormState['dateFormat'] })}>
              <option value="yyyy-MM-dd">YYYY-MM-DD</option>
              <option value="dd/MM/yyyy">DD/MM/YYYY</option>
              <option value="dd-MM-yyyy">DD-MM-YYYY</option>
              <option value="MM/dd/yyyy">MM/DD/YYYY</option>
            </SelectInput>
          </Field>
          <Field label={t('setup.weekStart')} htmlFor="gym-ws" error={errors['weekStartsOn']}>
            <SelectInput id="gym-ws" value={String(form.weekStartsOn)} onChange={(e) => patch({ weekStartsOn: Number(e.target.value) })}>
              {WEEKDAYS.map((d) => (
                <option key={d} value={d}>{t(`days.${d}` as MessageKey)}</option>
              ))}
            </SelectInput>
          </Field>
        </div>
      </FormSection>

      <FormSection title={t('setup.scheduleAndHolidays')} description={t('setup.workingHoursDesc')}>
        <div className="overflow-hidden rounded-[var(--gym-radius-input)] border border-[var(--gym-border)]">
          {WEEKDAYS.map((d, idx) => {
            const day = form.workingHours[d];
            const dayName = t(`days.${d}` as MessageKey);
            const isStart = Number(d) === form.weekStartsOn;
            return (
              <div
                key={d}
                className={cn(
                  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2 sm:grid-cols-[minmax(7rem,1fr)_auto_auto]',
                  idx % 2 === 0 ? 'bg-[var(--gym-surface)]' : 'bg-[var(--gym-surface-alt)]',
                  idx > 0 && 'border-t border-[var(--gym-border)]',
                  day.closed && 'opacity-75',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-[0.82rem] font-semibold">{dayName}</span>
                  {isStart ? (
                    <span className="rounded-full bg-[var(--gym-primary-soft)] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-[var(--gym-primary-text)]">
                      {t('setup.weekStart')}
                    </span>
                  ) : null}
                </div>
                <Checkbox
                  label={<span className="text-xs">{t('setup.closed')}</span>}
                  className="gap-2"
                  checked={day.closed}
                  onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, closed: e.target.checked } } })}
                />
                <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:flex-nowrap sm:justify-end">
                  <span className="text-[11px] font-medium text-[var(--gym-text-muted)]">{t('setup.opensAt')}</span>
                  <TextInput
                    type="time"
                    dir="ltr"
                    className="min-h-9 w-[7.1rem] px-2 text-xs sm:w-[7.6rem]"
                    aria-label={`${dayName} open`}
                    disabled={day.closed}
                    value={day.open}
                    onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, open: e.target.value } } })}
                  />
                  <span className="text-[11px] font-medium text-[var(--gym-text-muted)]">{t('setup.closesAt')}</span>
                  <TextInput
                    type="time"
                    dir="ltr"
                    className="min-h-9 w-[7.1rem] px-2 text-xs sm:w-[7.6rem]"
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

        <div className="mt-3.5 border-t border-[var(--gym-border)] pt-3.5">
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
      </FormSection>
    </div>
  );
}
