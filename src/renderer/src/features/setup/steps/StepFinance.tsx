import { Button, Card, Checkbox, Field, SelectInput, TextInput } from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import { PLAN_KIND_LABELS, PLAN_KINDS, newPlanRow, type PlanFormRow, type PlanKind, type WizardFormState } from '../wizard-form';

interface Props {
  form: WizardFormState;
  patch: (p: Partial<WizardFormState>) => void;
  errors: Record<string, string>;
  info: BootstrapInfoDto;
}

export function StepFinance({ form, patch, errors, info }: Props) {
  const { t, locale } = useI18n();
  const currency = info.catalogs.currencies.find((c) => c.code === form.defaultCurrencyCode);
  const symbol = currency ? (locale === 'ar' ? currency.symbolAr : currency.symbol) : form.defaultCurrencyCode;

  const toggleMethod = (code: string, checked: boolean) => {
    const next = checked ? [...new Set([...form.paymentMethodCodes, code])] : form.paymentMethodCodes.filter((c) => c !== code);
    patch({ paymentMethodCodes: next });
  };

  const updatePlan = (localId: string, p: Partial<PlanFormRow>) => {
    patch({ plans: form.plans.map((row) => (row.localId === localId ? { ...row, ...p } : row)) });
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={t('setup.cashboxName')} htmlFor="cashbox-name" required error={errors['cashboxName']}>
          <TextInput id="cashbox-name" value={form.cashboxName} onChange={(e) => patch({ cashboxName: e.target.value })} />
        </Field>
        <Field label={`${t('setup.openingBalance')} (${symbol})`} htmlFor="opening-balance" required error={errors['openingBalanceMinor']}>
          <TextInput
            id="opening-balance"
            dir="ltr"
            inputMode="decimal"
            value={form.openingBalanceMajor}
            onChange={(e) => patch({ openingBalanceMajor: e.target.value })}
            aria-invalid={Boolean(errors['openingBalanceMinor'])}
          />
        </Field>
        <Field label={t('setup.defaultTax')} htmlFor="default-tax" error={errors['defaultTaxBps']}>
          <TextInput id="default-tax" dir="ltr" inputMode="decimal" value={form.defaultTaxPercent} onChange={(e) => patch({ defaultTaxPercent: e.target.value })} />
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox label={t('setup.pricesIncludeTax')} checked={form.pricesIncludeTax} onChange={(e) => patch({ pricesIncludeTax: e.target.checked })} />
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-bold">{t('setup.paymentMethods')}</h3>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {info.catalogs.paymentMethods.map((m) => (
            <div key={m.code} className="rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-3 py-2.5">
              <Checkbox
                label={locale === 'ar' ? m.name : m.nameEn}
                description={m.requiresReference ? (locale === 'ar' ? 'يتطلب رقم مرجع عند الدفع' : 'Reference required on payment') : m.code.toUpperCase()}
                checked={form.paymentMethodCodes.includes(m.code)}
                onChange={(e) => toggleMethod(m.code, e.target.checked)}
              />
            </div>
          ))}
        </div>
        {errors['paymentMethodCodes'] ? <p role="alert" className="text-xs font-medium text-[var(--gym-danger)]">{errors['paymentMethodCodes']}</p> : null}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">{t('setup.addPlan')}</h3>
          <Button type="button" variant="secondary" size="sm" onClick={() => patch({ plans: [...form.plans, newPlanRow('monthly')] })}>
            + {t('setup.addPlan')}
          </Button>
        </div>
        {form.plans.length === 0 ? (
          <p className="rounded-[var(--gym-radius-card)] border border-dashed border-[var(--gym-border-strong)] p-4 text-sm text-[var(--gym-text-muted)]">
            {t('setup.noPlansYet')}
          </p>
        ) : null}
        {form.plans.map((p, i) => {
          const prefix = `initialPlans.${i}.`;
          const err = (k: string) => errors[`${prefix}${k}`];
          const customDuration = p.kind === 'custom' || p.kind === 'visits';
          return (
            <Card key={p.localId} className="space-y-3">
              <div className="grid gap-3 md:grid-cols-4">
                <Field label={t('setup.planCode')} htmlFor={`${p.localId}-code`} required error={err('code')}>
                  <TextInput id={`${p.localId}-code`} dir="ltr" placeholder={`PLAN${i + 1}`} value={p.code} onChange={(e) => updatePlan(p.localId, { code: e.target.value })} />
                </Field>
                <Field label={t('setup.planName')} htmlFor={`${p.localId}-name`} required error={err('name')}>
                  <TextInput id={`${p.localId}-name`} value={p.name} onChange={(e) => updatePlan(p.localId, { name: e.target.value })} />
                </Field>
                <Field label={t('setup.planKind')} htmlFor={`${p.localId}-kind`} error={err('kind')}>
                  <SelectInput
                    id={`${p.localId}-kind`}
                    value={p.kind}
                    onChange={(e) => {
                      const kind = e.target.value as PlanKind;
                      const fresh = newPlanRow(kind);
                      updatePlan(p.localId, { kind, durationDays: fresh.durationDays, durationMonths: fresh.durationMonths, visitCount: fresh.visitCount });
                    }}
                  >
                    {PLAN_KINDS.map((k) => (
                      <option key={k} value={k}>{PLAN_KIND_LABELS[k][locale]}</option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={`${t('setup.planPrice')} (${symbol})`} htmlFor={`${p.localId}-price`} required error={err('priceMinor')}>
                  <TextInput id={`${p.localId}-price`} dir="ltr" inputMode="decimal" value={p.priceMajor} onChange={(e) => updatePlan(p.localId, { priceMajor: e.target.value })} />
                </Field>
                {(customDuration || p.kind === 'daily' || p.kind === 'weekly') ? (
                  <Field label={t('setup.planDurationDays')} htmlFor={`${p.localId}-days`} error={err('durationDays')}>
                    <TextInput id={`${p.localId}-days`} dir="ltr" inputMode="numeric" value={p.durationDays} onChange={(e) => updatePlan(p.localId, { durationDays: e.target.value })} />
                  </Field>
                ) : null}
                {customDuration ? (
                  <Field label={t('setup.planDurationMonths')} htmlFor={`${p.localId}-months`} error={err('durationMonths')}>
                    <TextInput id={`${p.localId}-months`} dir="ltr" inputMode="numeric" value={p.durationMonths} onChange={(e) => updatePlan(p.localId, { durationMonths: e.target.value })} />
                  </Field>
                ) : null}
                {(customDuration || p.kind === 'visits') ? (
                  <Field label={t('setup.planVisits')} htmlFor={`${p.localId}-visits`} error={err('visitCount')}>
                    <TextInput id={`${p.localId}-visits`} dir="ltr" inputMode="numeric" value={p.visitCount} onChange={(e) => updatePlan(p.localId, { visitCount: e.target.value })} />
                  </Field>
                ) : null}
              </div>
              <div className="flex justify-end">
                <Button type="button" variant="ghost" size="sm" onClick={() => patch({ plans: form.plans.filter((r) => r.localId !== p.localId) })}>
                  {t('setup.removePlan')}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
