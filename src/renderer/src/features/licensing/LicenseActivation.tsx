import { useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import type { LicenseStatusDto } from '@shared/ipc/contracts';
import { Alert, BrandLockup, Button, Card } from '@renderer/components/ui';
import { getBridge } from '@renderer/lib/bridge';
import { useI18n } from '@renderer/i18n/I18nProvider';

interface LicenseActivationProps {
  status: LicenseStatusDto;
  onStatus: (status: LicenseStatusDto) => void;
}

export function LicenseActivation({ status, onStatus }: LicenseActivationProps) {
  const { t } = useI18n();
  const [activationCode, setActivationCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const license = getBridge().license;
      if (!license) throw new Error('واجهة التراخيص غير متاحة في هذا الإصدار.');
      const updated = await license.activate(activationCode);
      onStatus(updated);
      if (!updated.canUse) setError(updated.message || 'تعذّر تفعيل الترخيص. تحقق من الرمز واتصال الإنترنت.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تفعيل الترخيص. تحقق من اتصال الإنترنت.');
    } finally {
      setBusy(false);
    }
  };

  const expired = status.status === 'subscription-expired';
  return (
    <main className="app-canvas flex min-h-full items-center justify-center p-5" dir="rtl">
      <Card className="w-full max-w-xl space-y-6 p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <BrandLockup title={t('app.name')} size={42} />
          <span className="icon-tile size-12 text-[var(--gym-accent)]">
            <ShieldCheck aria-hidden="true" className="size-6" />
          </span>
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-black text-[var(--gym-text)]">{expired ? 'يلزم تجديد الترخيص' : 'تفعيل ترخيص النادي'}</h1>
          <p className="text-sm leading-7 text-[var(--gym-text-muted)]">
            {status.message || 'أدخل رمز التفعيل الذي استلمته من مزوّد البرنامج. ستظل بيانات النادي محفوظة على هذا الجهاز.'}
          </p>
          {status.licenseId ? <p className="text-xs text-[var(--gym-text-muted)]">معرّف الترخيص: <span dir="ltr">{status.licenseId}</span></p> : null}
        </div>
        {error ? <Alert tone="danger" title="تعذّر التفعيل">{error}</Alert> : null}
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <label className="block space-y-2">
            <span className="text-sm font-bold text-[var(--gym-text)]">رمز التفعيل</span>
            <span className="control-base flex items-center gap-2 px-3">
              <KeyRound aria-hidden="true" className="size-4 shrink-0 text-[var(--gym-text-muted)]" />
              <input
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none"
                dir="ltr"
                maxLength={100}
                onChange={(event) => setActivationCode(event.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                required
                spellCheck={false}
                value={activationCode}
              />
            </span>
          </label>
          <Button type="submit" size="lg" className="w-full" disabled={busy || activationCode.trim().length < 24}>
            {busy ? 'جارٍ التحقق…' : 'تفعيل ومتابعة'}
          </Button>
        </form>
        <p className="border-t border-[var(--gym-border)] pt-4 text-xs leading-6 text-[var(--gym-text-muted)]">
          لا تحذف بيانات النادي عند انتهاء الترخيص. عند عدم توفر الإنترنت، يستمر البرنامج مؤقتًا حتى 72 ساعة من آخر تحقق ناجح.
        </p>
      </Card>
    </main>
  );
}
