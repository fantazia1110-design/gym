import fs from 'node:fs';
import path from 'node:path';
import { webcrypto, randomUUID } from 'node:crypto';
import type { JsonWebKey } from 'node:crypto';
import { app, safeStorage } from 'electron';
import publicKeyConfig from '../shared/licensing/license-public.jwk.json';
import runtimeConfig from '../shared/licensing/license-config.json';

const CLOCK_SKEW_MS = 5 * 60 * 1000;
const encoder = new TextEncoder();

type LeasePayload = {
  licenseId: string;
  gymId: string;
  licenseType: 'lifetime' | 'monthly';
  status: 'active';
  issuedAt: string;
  validUntil: string;
  subscriptionEndsAt: string | null;
};

type SignedLease = { payload: LeasePayload; signature: string };
type StoredLicense = {
  schemaVersion: 1;
  licenseId: string;
  gymId: string;
  clientToken: string;
  lease: SignedLease;
  lastObservedAt: string;
};

export type LicenseStatusCode =
  | 'unmanaged'
  | 'activation-required'
  | 'active'
  | 'offline'
  | 'offline-expired'
  | 'subscription-expired'
  | 'blocked'
  | 'clock-error'
  | 'service-error';

export interface LicenseStatus {
  enforced: boolean;
  canUse: boolean;
  status: LicenseStatusCode;
  licenseId: string | null;
  licenseType: 'lifetime' | 'monthly' | null;
  validUntil: string | null;
  message: string | null;
}

interface ControlApiResponse {
  ok?: boolean;
  error?: { code?: string; message?: string };
  licenseId?: string;
  gymId?: string;
  clientToken?: string;
  lease?: SignedLease;
}

const apiUrl = typeof runtimeConfig.apiUrl === 'string' ? runtimeConfig.apiUrl.trim().replace(/\/+$/u, '') : '';
const publicKey = publicKeyConfig as JsonWebKey;
const publicKeyConfigured = publicKey.kty === 'EC' && publicKey.crv === 'P-256' && Boolean(publicKey.x && publicKey.y);

export class LicenseController {
  // A packaged desktop build must never silently ship without licensing configured. Local development
  // remains unmanaged until the service URL and public verification key are supplied.
  private readonly configurationReady = Boolean(apiUrl && publicKeyConfigured);
  private readonly enforced = Boolean(app.isPackaged || this.configurationReady);
  private metricsProvider: (() => Promise<{ membersTotal: number; membersActive: number; attendanceToday: number; subscriptionsActive: number }>) | null = null;
  private readonly statePath: string;
  private stored: StoredLicense | null;
  private status: LicenseStatus;
  private readonly listeners = new Set<(status: LicenseStatus) => void>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(userDataPath = app.getPath('userData')) {
    this.statePath = path.join(userDataPath, 'gym-license.dat');
    this.stored = this.readStored();
    this.status = {
      enforced: this.enforced,
      canUse: !this.enforced,
      status: this.enforced ? 'activation-required' : 'unmanaged',
      licenseId: null,
      licenseType: null,
      validUntil: null,
      message: this.enforced ? 'أدخل مفتاح التفعيل الذي أصدره مزوّد البرنامج.' : null,
    };
  }

  async start(): Promise<void> {
    await this.refreshState('offline');
    if (!this.enforced || !this.stored) return;
    await this.refreshOnline();
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => { void this.refreshOnline(); }, 60 * 60_000);
    this.heartbeatTimer.unref?.();
  }

  stop(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  getState(): LicenseStatus {
    return { ...this.status };
  }

  subscribe(listener: (status: LicenseStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setMetricsProvider(provider: () => Promise<{ membersTotal: number; membersActive: number; attendanceToday: number; subscriptionsActive: number }>): void {
    this.metricsProvider = provider;
  }

  async activate(activationCode: string): Promise<LicenseStatus> {
    if (!this.enforced) return this.getState();
    if (!this.configurationReady) throw new Error('LICENSE_SERVICE_NOT_CONFIGURED');
    const code = activationCode.trim();
    if (code.length < 24 || code.length > 100) throw new Error('ACTIVATION_CODE_INVALID');
    const gymId = randomUUID();
    const response = await this.request('/api/client/activate', {
      method: 'POST',
      body: JSON.stringify({ activationCode: code, gymId }),
    });
    if (!response.ok || !response.licenseId || !response.gymId || !response.clientToken || !response.lease) {
      throw new Error(response.error?.code || 'ACTIVATION_FAILED');
    }
    const stored: StoredLicense = {
      schemaVersion: 1,
      licenseId: response.licenseId,
      gymId: response.gymId,
      clientToken: response.clientToken,
      lease: response.lease,
      lastObservedAt: new Date().toISOString(),
    };
    if (!this.writeStored(stored)) throw new Error('SECURE_STORAGE_UNAVAILABLE');
    this.stored = stored;
    await this.refreshState('active');
    await this.start();
    return this.getState();
  }

  async refreshOnline(): Promise<LicenseStatus> {
    if (!this.enforced || !this.stored) return this.getState();
    try {
      let metrics: { membersTotal: number; membersActive: number; attendanceToday: number; subscriptionsActive: number } | null = null;
      try { metrics = await this.metricsProvider?.() ?? null; } catch { /* License verification continues if local aggregate counts cannot be read. */ }
      const response = await this.request('/api/client/heartbeat', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.stored.clientToken}`,
          'x-gym-license-id': this.stored.licenseId,
          'x-gym-id': this.stored.gymId,
        },
        body: JSON.stringify(metrics ? { metrics } : {}),
      });
      if (!response.ok || !response.lease) {
        const code = response.error?.code;
        if (code === 'SUBSCRIPTION_EXPIRED') this.setState('subscription-expired', 'انتهى الاشتراك. تواصل مع مزوّد البرنامج لتجديده.');
        else if (code === 'LICENSE_INACTIVE') this.setState('blocked', 'تم إيقاف هذا الترخيص من لوحة التحكم.');
        else await this.refreshState('offline');
        return this.getState();
      }
      const updated: StoredLicense = {
        ...this.stored,
        lease: response.lease,
        lastObservedAt: new Date().toISOString(),
      };
      if (!this.writeStored(updated)) {
        this.setState('service-error', 'تعذّر حفظ حالة الترخيص بأمان على هذا الجهاز.');
        return this.getState();
      }
      this.stored = updated;
      await this.refreshState('active');
    } catch {
      await this.refreshState('offline');
    }
    return this.getState();
  }

  private async request(route: string, init: RequestInit): Promise<ControlApiResponse> {
    const response = await fetch(`${apiUrl}${route}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...init.headers },
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => ({})) as ControlApiResponse;
    return response.ok ? body : { ...body, ok: false };
  }

  private readStored(): StoredLicense | null {
    try {
      if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(this.statePath)) return null;
      const decrypted = safeStorage.decryptString(fs.readFileSync(this.statePath));
      const parsed: unknown = JSON.parse(decrypted);
      if (!parsed || typeof parsed !== 'object') return null;
      const value = parsed as Partial<StoredLicense>;
      if (value.schemaVersion !== 1 || typeof value.licenseId !== 'string' || typeof value.gymId !== 'string'
        || typeof value.clientToken !== 'string' || !value.lease || typeof value.lease !== 'object'
        || typeof value.lease.signature !== 'string' || !value.lease.payload || typeof value.lease.payload !== 'object'
        || typeof value.lastObservedAt !== 'string' || !Number.isFinite(Date.parse(value.lastObservedAt))) return null;
      return value as StoredLicense;
    } catch {
      return null;
    }
  }

  private writeStored(state: StoredLicense): boolean {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
      const encrypted = safeStorage.encryptString(JSON.stringify(state));
      const temporaryPath = `${this.statePath}.tmp`;
      fs.writeFileSync(temporaryPath, encrypted, { mode: 0o600 });
      fs.renameSync(temporaryPath, this.statePath);
      return true;
    } catch {
      return false;
    }
  }

  private async verifyLease(lease: SignedLease): Promise<boolean> {
    try {
      const payload = lease.payload;
      if (!payload || payload.status !== 'active' || !this.stored
        || payload.licenseId !== this.stored.licenseId || payload.gymId !== this.stored.gymId
        || !['lifetime', 'monthly'].includes(payload.licenseType)
        || !Number.isFinite(Date.parse(payload.issuedAt)) || !Number.isFinite(Date.parse(payload.validUntil))) return false;
      if (payload.licenseType === 'monthly'
        && (!payload.subscriptionEndsAt || !Number.isFinite(Date.parse(payload.subscriptionEndsAt)))) return false;
      const key = await webcrypto.subtle.importKey(
        'jwk', publicKey as webcrypto.JsonWebKey,
        { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
      );
      const signature = Buffer.from(lease.signature.replaceAll('-', '+').replaceAll('_', '/'), 'base64');
      return await webcrypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' }, key, signature, encoder.encode(JSON.stringify(payload)),
      );
    } catch {
      return false;
    }
  }

  private async refreshState(fallback: 'activation-required' | 'active' | 'offline' | 'service-error' = 'activation-required'): Promise<void> {
    if (!this.enforced) {
      this.setState('unmanaged', null);
      return;
    }
    if (!this.configurationReady) {
      this.setState('service-error', 'إعدادات خدمة التراخيص غير مكتملة في هذا الإصدار. تواصل مع مزوّد البرنامج.');
      return;
    }
    if (!this.stored) {
      this.setState('activation-required', 'أدخل مفتاح التفعيل الذي أصدره مزوّد البرنامج.');
      return;
    }
    const now = Date.now();
    const lease = this.stored.lease;
    const payload = lease.payload;
    if (payload.gymId !== this.stored.gymId || payload.licenseId !== this.stored.licenseId) {
      this.setState('blocked', 'ملف الترخيص لا يطابق هذا التثبيت.');
      return;
    }
    if (now < Date.parse(this.stored.lastObservedAt) - CLOCK_SKEW_MS) {
      this.setState('clock-error', 'ساعة الجهاز تغيّرت بشكل غير متوقع. اتصل بالإنترنت للتحقق من الترخيص.');
      return;
    }
    const valid = await this.verifyLease(lease);
    if (!valid) {
      this.setState('blocked', 'تعذّر التحقق من توقيع الترخيص.');
      return;
    }
    const currentTime = Date.now();
    if (payload.licenseType === 'monthly' && payload.subscriptionEndsAt && currentTime >= Date.parse(payload.subscriptionEndsAt)) {
      this.setState('subscription-expired', 'انتهى الاشتراك. تواصل مع مزوّد البرنامج لتجديده.');
    } else if (currentTime >= Date.parse(payload.validUntil)) {
      this.setState('offline-expired', 'انتهت مهلة العمل دون اتصال. اتصل بالإنترنت لتجديد التحقق من الترخيص.');
    } else {
      const status = fallback === 'offline' ? 'offline' : fallback === 'service-error' ? 'service-error' : 'active';
      this.setState(status, status === 'offline' ? 'البرنامج يعمل دون اتصال مؤقتًا؛ يجب التحقق من الترخيص خلال 72 ساعة.' : null);
    }
  }

  private setState(status: LicenseStatusCode, message: string | null): void {
    const payload = this.stored?.lease.payload;
    this.status = {
      enforced: this.enforced,
      canUse: !this.enforced || status === 'active' || status === 'offline',
      status,
      licenseId: this.stored?.licenseId ?? null,
      licenseType: payload?.licenseType ?? null,
      validUntil: payload?.validUntil ?? null,
      message,
    };
    const snapshot = { ...this.status };
    for (const listener of this.listeners) listener(snapshot);
  }
}
