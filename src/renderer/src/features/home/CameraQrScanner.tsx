import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import type { IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType, NotFoundException } from '@zxing/library';

function isCameraPermissionError(error: string): boolean {
  return /notallowederror|permissiondeniederror|permission denied|not allowed/i.test(error);
}

export function CameraQrScanner({ onDecoded, onClose, locale }: { onDecoded: (value: string) => void; onClose: () => void; locale: 'ar' | 'en' }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.CODE_93,
      BarcodeFormat.CODABAR, BarcodeFormat.ITF, BarcodeFormat.EAN_8,
      BarcodeFormat.EAN_13, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
    ]);
    const reader = new BrowserMultiFormatReader(hints);
    void reader.decodeFromVideoDevice(undefined, videoRef.current ?? undefined, (result, issue, controls) => {
      controlsRef.current = controls;
      if (!active) return;
      if (result) {
        controls.stop();
        onDecoded(result.getText());
      } else if (issue && !(issue instanceof NotFoundException)) {
        setError(issue instanceof Error ? issue.message : String(issue));
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; controlsRef.current?.stop(); };
  }, [onDecoded]);
  return <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
    <div role="dialog" aria-modal="true" aria-labelledby="camera-qr-title" className="w-full max-w-xl space-y-4 rounded-2xl border border-white/10 bg-[var(--gym-surface)] p-4 shadow-2xl">
      <div className="flex items-center justify-between gap-3"><h3 id="camera-qr-title" className="font-bold">{locale === 'ar' ? 'قراءة الباركود بالكاميرا' : 'Read barcode with camera'}</h3><button type="button" className="gym-button gym-button-secondary" onClick={onClose}>{locale === 'ar' ? 'إغلاق' : 'Close'}</button></div>
      <video ref={videoRef} className="aspect-video w-full rounded-xl bg-black object-cover" muted playsInline />
      {error ? <div role="alert" className="space-y-1 rounded-lg border border-[var(--gym-danger)] p-3 text-sm"><p className="font-bold">{locale === 'ar' ? 'تعذر تشغيل الكاميرا' : 'Could not start the camera'}</p><p>{isCameraPermissionError(error)
        ? (locale === 'ar' ? 'في التطبيق المثبّت على Windows، افتح الإعدادات > الخصوصية والأمان > الكاميرا، وفعّل الوصول للكاميرا والسماح لتطبيقات سطح المكتب. في معاينة المتصفح اسمح بالكاميرا من إعدادات الموقع، ثم أعد فتح المسح.' : 'In the installed Windows app, open Settings > Privacy & security > Camera and enable camera access for desktop apps. In browser preview, allow camera access in site permissions, then reopen the scanner.')
        : error}</p><p className="text-xs">{locale === 'ar' ? 'يمكنك إغلاق هذه النافذة واستخدام قارئ الباركود أو إدخال الرمز يدويًا.' : 'You can close this window and use a barcode reader or enter the code manually.'}</p></div> : <p className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'وجّه الكاميرا إلى الباركود الموجود على بطاقة العميل. سيتم ربطه بملفه واشتراكه وحضوره.' : 'Point the camera at the barcode on the customer card. It will be matched to their profile, membership, and attendance.'}</p>}
    </div>
  </div>;
}
