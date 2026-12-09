import type { MessageKey } from '@shared/i18n/messages';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import { Checkbox, Field, SelectInput, TextareaInput, TextInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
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

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t('setup.gymNameAr')} htmlFor="gym-name" required error={errors['name']}>
          <TextInput id="gym-name" value={form.name} onChange={(e) => patch({ name: e.target.value })} aria-invalid={Boolean(errors['name'])} autoComplete="organization" />
        </Field>
        <Field label={t('setup.gymNameEn')} htmlFor="gym-name-en" error={errors['nameEn']}>
          <TextInput id="gym-name-en" dir="ltr" value={form.nameEn} onChange={(e) => patch({ nameEn: e.target.value })} />
        </Field>
        <Field label={t('setup.phone')} htmlFor="gym-phone" required error={errors['phone']}>
          <TextInput id="gym-phone" dir="ltr" inputMode="tel" value={form.phone} onChange={(e) => patch({ phone: e.target.value })} aria-invalid={Boolean(errors['phone'])} />
        </Field>
        <Field label={t('setup.email')} htmlFor="gym-email" error={errors['email']}>
          <TextInput id="gym-email" dir="ltr" type="email" value={form.email} onChange={(e) => patch({ email: e.target.value })} autoComplete="email" />
        </Field>
        <Field label={t('setup.address')} htmlFor="gym-address" error={errors['address']}>
          <TextInput id="gym-address" value={form.address} onChange={(e) => patch({ address: e.target.value })} autoComplete="street-address" />
        </Field>
        <Field label={t('setup.city')} htmlFor="gym-city" error={errors['city']}>
          <TextInput id="gym-city" value={form.city} onChange={(e) => patch({ city: e.target.value })} />
        </Field>
        <Field label={t('setup.taxNo')} htmlFor="gym-tax" error={errors['taxRegistrationNo']}>
          <TextInput id="gym-tax" dir="ltr" value={form.taxRegistrationNo} onChange={(e) => patch({ taxRegistrationNo: e.target.value })} />
        </Field>
        <Field label={t('setup.currency')} htmlFor="gym-currency" required error={errors['defaultCurrencyCode']}>
          <SelectInput
            id="gym-currency"
            value={form.defaultCurrencyCode}
            onChange={(e) => patch({ defaultCurrencyCode: e.target.value })}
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
            <TextInput id="gym-fx" dir="ltr" inputMode="decimal" placeholder="0.020833" value={form.fxRateMajor} onChange={(e) => patch({ fxRateMajor: e.target.value })} aria-invalid={Boolean(errors['nonBaseExchangeRateMicros'])} />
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

      <div className="space-y-3">
        <h3 className="text-sm font-bold text-[var(--gym-text)]">{t('setup.workingHours')}</h3>
        <div className="grid gap-2">
          {WEEKDAYS.map((d) => {
            const day = form.workingHours[d];
            return (
              <div key={d} className="grid grid-cols-[minmax(6.5rem,1fr)_auto_7.5rem_7.5rem] items-center gap-2 rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-3 py-2 max-sm:grid-cols-2">
                <span className="text-sm font-semibold">{t(`days.${d}` as MessageKey)}</span>
                <Checkbox
                  label={t('setup.closed')}
                  checked={day.closed}
                  onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, closed: e.target.checked } } })}
                />
                <TextInput
                  type="time"
                  dir="ltr"
                  aria-label={`${t(`days.${d}` as MessageKey)} open`}
                  disabled={day.closed}
                  value={day.open}
                  onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, open: e.target.value } } })}
                />
                <TextInput
                  type="time"
                  dir="ltr"
                  aria-label={`${t(`days.${d}` as MessageKey)} close`}
                  disabled={day.closed}
                  value={day.close}
                  onChange={(e) => patch({ workingHours: { ...form.workingHours, [d]: { ...day, close: e.target.value } } })}
                />
              </div>
            );
          })}
        </div>
        {errors['holidays'] ? <p role="alert" className="text-xs text-[var(--gym-danger)]">{errors['holidays']}</p> : null}
        <Field label={t('setup.holidays')} htmlFor="gym-holidays" error={errors['holidays']}>
          <TextareaInput id="gym-holidays" dir="ltr" placeholder="2027-01-07, 2027-04-25" value={form.holidaysText} onChange={(e) => patch({ holidaysText: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}
