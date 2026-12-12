import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function QRCodeDisplay({ value, alt, size = 220 }: { value: string; alt: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    setDataUrl(null); setError(false);
    void QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 2, width: size })
      .then((url) => { if (active) setDataUrl(url); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [size, value]);
  if (error) return <div role="alert" className="rounded-lg border border-[var(--gym-border)] p-4 text-sm">QR code could not be generated.</div>;
  if (!dataUrl) return <div aria-label="Generating QR code" className="size-56 animate-pulse rounded-xl bg-[var(--gym-surface)]" />;
  return <img src={dataUrl} alt={alt} width={size} height={size} className="mx-auto rounded-xl bg-[var(--gym-surface)] p-2" />;
}
