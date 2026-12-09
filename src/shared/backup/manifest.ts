import { z } from 'zod';
import type { BackupTrigger } from '../ipc/types';

export const BACKUP_MANIFEST_SUFFIX = '.manifest.json';

export const backupManifestSchema = z.object({
  format: z.literal('gym-sqlite-backup'),
  manifestVersion: z.literal(1),
  backupId: z.string().min(8),
  fileName: z.string().min(5).max(255),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  dbSchemaVersion: z.number().int().nonnegative(),
  appVersion: z.string().min(1).max(40),
  sqliteVersion: z.string().min(1).max(30),
  triggerType: z.enum(['first_run', 'manual', 'scheduled_daily', 'app_close', 'pre_migration', 'pre_update', 'pre_restore', 'pre_destructive']),
  quickCheckOk: z.literal(true),
  integrityOk: z.literal(true),
  foreignKeysOk: z.literal(true),
  startedAt: z.string().min(10),
  completedAt: z.string().min(10),
  note: z.string().max(300).optional(),
});

export type BackupManifest = Omit<z.infer<typeof backupManifestSchema>, 'triggerType'> & { triggerType: BackupTrigger };

export function sidecarPathFor(backupFilePath: string): string {
  return `${backupFilePath}${BACKUP_MANIFEST_SUFFIX}`;
}
