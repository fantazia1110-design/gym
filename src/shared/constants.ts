export const APP_ID = 'com.gymmanagement.desktop';
export const PRODUCT_NAME = 'Gym Management System';
export const SETUP_FILE_NAME = 'Gym-Management-Setup.exe';
export const DB_FILE_NAME = 'gym.sqlite';
export const DEFAULT_CURRENCY = 'EGP';
export const DEFAULT_LOCALE = 'ar' as const;
export const DEFAULT_TIMEZONE = 'Africa/Cairo';
export const DEFAULT_DATE_FORMAT = 'yyyy-MM-dd';

export const LIMITS = {
  pageSizeDefault: 25,
  pageSizeMax: 200,
  searchQueryMax: 200,
  importRowsMax: 25_000,
  importBytesMax: 15 * 1024 * 1024,
  photoBytesMax: 5 * 1024 * 1024,
  documentBytesMax: 10 * 1024 * 1024,
  notesMax: 4_000,
  reasonMax: 500,
  auditRetentionMinDays: 365,
  sessionTokenBytes: 32,
  recoveryKeyBytes: 16,
  maxInstallments: 60,
  maxSplitPayments: 4,
} as const;

export const DEFAULT_BACKUP_RETENTION = {
  daily: 7,
  weekly: 4,
  monthly: 12,
} as const;

export const ARGON2_POLICY = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export const SUPPORTED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const SUPPORTED_DOCUMENT_MIME = [...SUPPORTED_IMAGE_MIME, 'application/pdf'] as const;
