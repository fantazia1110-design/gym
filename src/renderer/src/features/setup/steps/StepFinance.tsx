import { Banknote, CreditCard, Smartphone, Trash2, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Disclosure,
  Field,
  FormSection,
  SelectInput,
  TextInput,
  countGroupErrors,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { cn } from '@renderer/lib/cn';
import type { BootstrapInfoDto } from '@shared/ipc/contracts';
import { PLAN_KIND_LABELS, PLAN_KINDS, newPlanRow, type PlanFormRow, type PlanKind, type WizardFormState } from '../wizard-form';

interface Props {
  form: WizardFormState;
  patch: (p: Partial<WizardFormState>) => void;
  errors: Record<string, string>;
  info: BootstrapInfoDto;
}

function methodIcon(kind: string): LucideIcon {
  if (kind === 'cash') return Banknote;
  if (kind === 'instapay' || kind === 'wallet' || kind === 'mobile') return Smartphone;
  if (kind === 'card') return CreditCard;
  return Wallet;
}

export function StepFinance({ form, patch, errors, info }: Props) {
  const { t, locale } = useI18n();
  const currency = info.catalogs.currencies.find((c) => c.code === form.defaultCurrencyCode);
  const symbol = currency ? (locale === 'ar' ? currency.symbolAr : currency.symbol) : form.defaultCurrencyCode;
  const taxErrors = countGroupErrors(errors, ['defaultTaxBps']);
  const taxTrimmed = form.defaultTaxPercent.trim();
  const taxEnabled = (taxTrimmed !== '' && Number(taxTrimmed) !== 0) || form.pricesIncludeTax;

  const toggleMethod = (code: string, checked: boolean) => {
    const next = checked ? [...new Set([...form.paymentMethodCodes, code])] : form.paymentMethodCodes.filter((c) => c !== code);
    patch({ paymentMethodCodes: next });
  };

  const updatePlan = (localId: string, p: Partial<PlanFormRow>) => {
    patch({ plans: form.plans.map((row) => (row.localId === localId ? { ...row, ...p } : row)) });
  };

  return (
    <div className="space-y-5">
      <FormSection title={t('setup.financeCashboxSection')} description={t('setup.financeCashboxDesc')}>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label={t('setup.cashboxName')} htmlFor="cashbox-name" required error={errors['cashboxName']}>
            <TextInput
              id="cashbox-name"
              value={form.cashboxName}
              onChange={(e) => patch({ cashboxName: e.target.value })}
              aria-invalid={Boolean(errors['cashboxName'])}
            />
          </Field>
          <Field
            label={t('setup.openingBalance')}
            htmlFor="opening-balance"
            required
            error={errors['openingBalanceMinor']}
            hint={t('setup.openingBalanceHint')}
          >
            <div className="relative" dir="ltr">
              <TextInput
                id="opening-balance"
                dir="ltr"
                inputMode="decimal"
                className="pe-16 font-mono font-semibold tabular-nums"
                value={form.openingBalanceMajor}
                onChange={(e) => patch({ openingBalanceMajor: e.target.value })}
                aria-invalid={Boolean(errors['openingBalanceMinor'])}
              />
              <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[0.8125rem] font-bold text-[var(--gym-text-muted)]">
                {symbol}
              </span>
            </div>
          </Field>
        </div>
      </FormSection>

      <FormSection
        title={t('setup.paymentMethods')}
        description={t('setup.paymentMethodsDesc')}
        className="border-t border-[var(--gym-border)] pt-4"
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {info.catalogs.paymentMethods.map((m) => {
            const MethodIcon = methodIcon(m.kind);
            const selected = form.paymentMethodCodes.includes(m.code);
            return (
              <div key={m.code} className="relative">
                <MethodIcon
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute end-3 top-1/2 z-10 size-4 -translate-y-1/2',
                    selected ? 'text-[var(--gym-primary-text)]' : 'text-[var(--gym-text-muted)]',
                  )}
                />
                <Checkbox
                  framed
                  className="h-full min-h-[var(--gym-control-height)] items-center pe-8"
                  label={<span className="text-[0.82rem]">{locale === 'ar' ? m.name : m.nameEn}</span>}
                  checked={selected}
                  onChange={(e) => toggleMethod(m.code, e.target.checked)}
                />
              </div>
            );
          })}
        </div>
        {info.catalogs.paymentMethods.some((m) => m.requiresReference && form.paymentMethodCodes.includes(m.code)) ? (
          <p className="mt-2 text-[0.8125rem] leading-relaxed text-[var(--gym-text-muted)]">{t('setup.referenceMethodsNote')}</p>
        ) : null}
        {errors['paymentMethodCodes'] ? (
          <p role="alert" className="mt-2 text-xs font-semibold text-[var(--gym-danger)]">{errors['paymentMethodCodes']}</p>
        ) : null}
      </FormSection>

      <Disclosure
        title={t('setup.taxSettings')}
        summary={
          taxTrimmed !== '' && Number(taxTrimmed) > 0
            ? <bdi dir="ltr" className="font-mono">{taxTrimmed}%</bdi>
            : t('setup.taxOffSummary')
        }
        defaultOpen={taxEnabled}
        hasError={taxErrors > 0}
        errorCount={taxErrors}
      >
        <div className="grid items-end gap-3.5 sm:grid-cols-2">
          <Field label={t('setup.defaultTax')} htmlFor="default-tax" optionalBadge={t('common.optional')} error={errors['defaultTaxBps']}>
            <div className="relative" dir="ltr">
              <TextInput
                id="default-tax"
                dir="ltr"
                inputMode="decimal"
                className="pe-9 font-mono tabular-nums"
                value={form.defaultTaxPercent}
                onChange={(e) => patch({ defaultTaxPercent: e.target.value })}
                aria-invalid={Boolean(errors['defaultTaxBps'])}
              />
              <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--gym-text-muted)]">%</span>
            </div>
          </Field>
          <Checkbox
            framed
            className="min-h-[var(--gym-control-height)] w-full items-center"
            label={<span className="text-[0.82rem]">{t('setup.pricesIncludeTax')}</span>}
            checked={form.pricesIncludeTax}
            onChange={(e) => patch({ pricesIncludeTax: e.target.checked })}
          />
        </div>
      </Disclosure>

      <FormSection
        title={t('setup.starterPlansSection')}
        description={form.plans.length === 0 ? t('setup.noPlansYet') : t('setup.plansSectionDesc')}
        action={
          <Button type="button" variant="secondary" size="sm" onClick={() => patch({ plans: [...form.plans, newPlanRow('monthly')] })}>
            <span>+ {t('setup.addPlan')}</span>
          </Button>
        }
      >
        {form.plans.length > 0 ? (
          <div className="space-y-3">
            {form.plans.map((p, i) => {
              const prefix = `initialPlans.${i}.`;
              const err = (k: string) => errors[`${prefix}${k}`];
              const customDuration = p.kind === 'custom' || p.kind === 'visits';
              return (
                <div key={p.localId} className="space-y-3 rounded-[calc(var(--gym-radius-card)-6px)] border border-[var(--gym-border)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="neutral" className="tabular-nums">#{i + 1}</Badge>
                      <span className="text-xs font-semibold">{PLAN_KIND_LABELS[p.kind][locale]}</span>
                      {p.code ? <span dir="ltr" className="font-mono text-[0.8125rem] font-bold text-[var(--gym-text-muted)]">{p.code.toUpperCase()}</span> : null}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-[var(--gym-danger)] hover:bg-[var(--gym-danger-soft)] hover:text-[var(--gym-danger)]"
                      onClick={() => patch({ plans: form.plans.filter((r) => r.localId !== p.localId) })}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      <span>{t('setup.removePlan')}</span>
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={t('setup.planCode')} htmlFor={`${p.localId}-code`} required error={err('code')}>
                      <TextInput
                        id={`${p.localId}-code`}
                        dir="ltr"
                        className="font-mono uppercase"
                        placeholder={`PLAN${i + 1}`}
                        value={p.code}
                        onChange={(e) => updatePlan(p.localId, { code: e.target.value })}
                        aria-invalid={Boolean(err('code'))}
                      />
                    </Field>
                    <Field label={t('setup.planName')} htmlFor={`${p.localId}-name`} required error={err('name')}>
                      <TextInput
                        id={`${p.localId}-name`}
                        value={p.name}
                        onChange={(e) => updatePlan(p.localId, { name: e.target.value })}
                        aria-invalid={Boolean(err('name'))}
                      />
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
                    <Field
                      label={t('setup.planPrice')}
                      htmlFor={`${p.localId}-price`}
                      required
                      labelAside={<span className="font-mono text-[0.8125rem] text-[var(--gym-text-muted)]">{symbol}</span>}
                      error={err('priceMinor')}
                    >
                      <TextInput
                        id={`${p.localId}-price`}
                        dir="ltr"
                        inputMode="decimal"
                        className="font-mono tabular-nums"
                        value={p.priceMajor}
                        onChange={(e) => updatePlan(p.localId, { priceMajor: e.target.value })}
                        aria-invalid={Boolean(err('priceMinor'))}
                      />
                    </Field>
                    {(customDuration || p.kind === 'daily' || p.kind === 'weekly') ? (
                      <Field label={t('setup.planDurationDays')} htmlFor={`${p.localId}-days`} error={err('durationDays')}>
                        <TextInput
                          id={`${p.localId}-days`}
                          dir="ltr"
                          inputMode="numeric"
                          value={p.durationDays}
                          onChange={(e) => updatePlan(p.localId, { durationDays: e.target.value })}
                          aria-invalid={Boolean(err('durationDays'))}
                        />
                      </Field>
                    ) : null}
                    {customDuration ? (
                      <Field label={t('setup.planDurationMonths')} htmlFor={`${p.localId}-months`} error={err('durationMonths')}>
                        <TextInput
                          id={`${p.localId}-months`}
                          dir="ltr"
                          inputMode="numeric"
                          value={p.durationMonths}
                          onChange={(e) => updatePlan(p.localId, { durationMonths: e.target.value })}
                          aria-invalid={Boolean(err('durationMonths'))}
                        />
                      </Field>
                    ) : null}
                    {(customDuration || p.kind === 'visits') ? (
                      <Field label={t('setup.planVisits')} htmlFor={`${p.localId}-visits`} error={err('visitCount')}>
                        <TextInput
                          id={`${p.localId}-visits`}
                          dir="ltr"
                          inputMode="numeric"
                          value={p.visitCount}
                          onChange={(e) => updatePlan(p.localId, { visitCount: e.target.value })}
                          aria-invalid={Boolean(err('visitCount'))}
                        />
                      </Field>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </FormSection>
    </div>
  );
}
