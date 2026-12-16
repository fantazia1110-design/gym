import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { CameraQrScanner } from '@renderer/features/home/CameraQrScanner';

const zxingMocks = vi.hoisted(() => ({
  listDevices: vi.fn(),
  start: vi.fn(),
  hints: undefined as unknown,
  constraints: undefined as unknown,
}));

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    constructor(hints: unknown) {
      zxingMocks.hints = hints;
    }

    static listVideoInputDevices() {
      return zxingMocks.listDevices();
    }

    decodeFromConstraints(constraints: unknown, _video: unknown, ...rest: unknown[]) {
      zxingMocks.constraints = constraints;
      return zxingMocks.start(constraints, _video, ...rest);
    }
  },
}));

function camera(deviceId: string, label: string): MediaDeviceInfo {
  return { deviceId, groupId: 'camera-group', kind: 'videoinput', label, toJSON: () => ({}) };
}

describe('CameraQrScanner', () => {
  beforeEach(() => {
    zxingMocks.hints = undefined;
    zxingMocks.constraints = undefined;
    zxingMocks.listDevices.mockReset();
    zxingMocks.start.mockReset().mockResolvedValue({ stop: vi.fn() });
  });

  it('selects an available Windows webcam explicitly and tries harder for common barcodes', async () => {
    zxingMocks.listDevices.mockResolvedValue([
      camera('front-camera', 'Front webcam'),
      camera('rear-camera', 'Rear camera'),
    ]);

    render(<CameraQrScanner locale="ar" onDecoded={vi.fn()} onClose={vi.fn()} />);

    await waitFor(() => expect(zxingMocks.start).toHaveBeenCalled());
    expect(zxingMocks.constraints).toEqual({ video: { deviceId: { exact: 'rear-camera' } }, audio: false });
    expect(screen.getByLabelText('اختيار الكاميرا')).toBeInTheDocument();

    const hints = zxingMocks.hints as Map<DecodeHintType, unknown>;
    const formats = hints.get(DecodeHintType.POSSIBLE_FORMATS) as BarcodeFormat[];
    expect(formats).toContain(BarcodeFormat.CODE_128);
    expect(formats).toContain(BarcodeFormat.DATA_MATRIX);
    expect(formats).toContain(BarcodeFormat.QR_CODE);
    expect(hints.get(DecodeHintType.TRY_HARDER)).toBe(true);
  });

  it('falls back to any available webcam when device enumeration is restricted', async () => {
    zxingMocks.listDevices.mockRejectedValue(new Error('enumeration unavailable'));

    render(<CameraQrScanner locale="en" onDecoded={vi.fn()} onClose={vi.fn()} />);

    await waitFor(() => expect(zxingMocks.start).toHaveBeenCalled());
    expect(zxingMocks.constraints).toEqual({ video: true, audio: false });
    expect(screen.getByText(/Position the barcode or QR code in front of the camera/)).toBeInTheDocument();
    expect(screen.getByText(/reads existing codes only; it does not generate/)).toBeInTheDocument();
  });
});
