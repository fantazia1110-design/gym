import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import type { IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType, NotFoundException } from '@zxing/library';
import { SelectInput } from '@renderer/components/ui/inputs';

const SUPPORTED_BARCODE_FORMATS = [
  BarcodeFormat.AZTEC,
  BarcodeFormat.CODABAR,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.CODE_128,
  BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.EAN_8,
  BarcodeFormat.EAN_13,
  BarcodeFormat.ITF,
  BarcodeFormat.PDF_417,
  BarcodeFormat.QR_CODE,
  BarcodeFormat.RSS_14,
  BarcodeFormat.RSS_EXPANDED,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
];

function isCameraPermissionError(error: string): boolean {
  return /notallowederror|permissiondeniederror|permission denied|not allowed/i.test(error);
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  return String(cause);
}

export function CameraQrScanner({ onDecoded, onClose, locale }: { onDecoded: (value: string) => void; onClose: () => void; locale: 'ar' | 'en' }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const onDecodedRef = useRef(onDecoded);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [activeDeviceId, setActiveDeviceId] = useState('');
  const [cameraStarting, setCameraStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { onDecodedRef.current = onDecoded; }, [onDecoded]);

  useEffect(() => {
    let active = true;
    controlsRef.current?.stop();
    controlsRef.current = null;
    setCameraStarting(true);
    setError(null);

    const hints = new Map<DecodeHintType, unknown>();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_BARCODE_FORMATS);
    hints.set(DecodeHintType.TRY_HARDER, true);
    const reader = new BrowserMultiFormatReader(hints);

    const startCamera = async (): Promise<void> => {
      let devices: MediaDeviceInfo[] = [];
      try {
        devices = await BrowserMultiFormatReader.listVideoInputDevices();
      } catch {
        // Device enumeration may be restricted until the first media permission is granted.
        // Fall back to a generic video constraint so the browser/Electron can choose a camera.
      }
      if (!active) return;

      setVideoDevices(devices);
      const selectedDevice = devices.find((device) => device.deviceId === selectedDeviceId)
        ?? devices.find((device) => /back|rear|environment/i.test(device.label))
        ?? devices[0];
      const deviceId = selectedDevice?.deviceId ?? '';
      setActiveDeviceId(deviceId);

      // Do not force an environment-facing camera on Windows desktops: many webcams are
      // reported as user-facing, and that constraint can leave the preview black.
      const video = deviceId ? { deviceId: { exact: deviceId } } : true;
      try {
        const controls = await reader.decodeFromConstraints(
          { video, audio: false },
          videoRef.current ?? undefined,
          (result, issue, callbackControls) => {
            controlsRef.current = callbackControls;
            if (!active) {
              callbackControls.stop();
              return;
            }
            if (result) {
              callbackControls.stop();
              setCameraStarting(false);
              onDecodedRef.current(result.getText().trim());
            } else if (issue && !(issue instanceof NotFoundException)) {
              setCameraStarting(false);
              setError(errorMessage(issue));
            }
          },
        );
        if (!active) controls.stop();
        else {
          controlsRef.current = controls;
          setCameraStarting(false);
        }
      } catch (cause) {
        if (active) {
          setCameraStarting(false);
          setError(errorMessage(cause));
        }
      }
    };

    void startCamera();
    return () => {
      active = false;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [selectedDeviceId]);

  return <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
    <div role="dialog" aria-modal="true" aria-labelledby="camera-qr-title" className="w-full max-w-xl space-y-4 rounded-2xl border border-white/10 bg-[var(--gym-surface)] p-4 shadow-2xl">
      <div className="flex items-center justify-between gap-3"><h3 id="camera-qr-title" className="font-bold">{locale === 'ar' ? 'قراءة الباركود بالكاميرا' : 'Read barcode with camera'}</h3><button type="button" className="gym-button gym-button-secondary" onClick={onClose}>{locale === 'ar' ? 'إغلاق' : 'Close'}</button></div>
      {videoDevices.length > 1 ? <label className="block space-y-1.5 text-sm font-semibold">
        <span>{locale === 'ar' ? 'الكاميرا' : 'Camera'}</span>
        <SelectInput aria-label={locale === 'ar' ? 'اختيار الكاميرا' : 'Select camera'} value={activeDeviceId} onChange={(event) => setSelectedDeviceId(event.currentTarget.value)}>
          {videoDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || (locale === 'ar' ? `كاميرا ${index + 1}` : `Camera ${index + 1}`)}</option>)}
        </SelectInput>
      </label> : null}
      <video ref={videoRef} className="aspect-video w-full rounded-xl bg-black object-cover" muted playsInline />
      {error ? <div role="alert" className="space-y-1 rounded-lg border border-[var(--gym-danger)] p-3 text-sm"><p className="font-bold">{locale === 'ar' ? 'تعذر تشغيل الكاميرا' : 'Could not start the camera'}</p><p>{isCameraPermissionError(error)
        ? (locale === 'ar' ? 'في التطبيق المثبّت على Windows، افتح الإعدادات > الخصوصية والأمان > الكاميرا، وفعّل الوصول للكاميرا والسماح لتطبيقات سطح المكتب. في معاينة المتصفح اسمح بالكاميرا من إعدادات الموقع، ثم أعد فتح المسح.' : 'In the installed Windows app, open Settings > Privacy & security > Camera and enable camera access for desktop apps. In browser preview, allow camera access in site permissions, then reopen the scanner.')
        : error}</p><p className="text-xs">{locale === 'ar' ? 'يمكنك إغلاق هذه النافذة واستخدام قارئ الباركود أو إدخال الرمز يدويًا.' : 'You can close this window and use a barcode reader or enter the code manually.'}</p></div> : cameraStarting ? <p role="status" className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'جارٍ تشغيل الكاميرا…' : 'Starting camera…'}</p> : <div className="space-y-1.5 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/60 px-4 py-3 text-start">
        <p className="text-sm font-semibold leading-6">{locale === 'ar' ? 'ضع الباركود أو رمز QR أمام الكاميرا، وتأكد من ظهوره كاملًا مع إضاءة جيدة.' : 'Position the barcode or QR code in front of the camera. Keep it fully visible and well lit.'}</p>
        <p className="text-xs leading-5 text-[var(--gym-text-muted)]">{locale === 'ar' ? 'يدعم التطبيق الصيغ الشائعة، ويقرأ الرموز الموجودة مسبقًا فقط؛ لا ينشئ باركودًا أو رموز QR.' : 'Common formats are supported. The app reads existing codes only; it does not generate barcodes or QR codes.'}</p>
      </div>}
    </div>
  </div>;
}
