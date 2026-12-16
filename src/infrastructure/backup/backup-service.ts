import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup as sqliteOnlineBackup } from 'node:sqlite';
import { desc, eq } from 'drizzle-orm';
import type { GymDatabase } from '../../db/client';
import { backupRecords } from '../../db/schema';
import { AppError } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { redactSecrets, sha256Hex } from '../../security/canonical-json';
import type { Actor } from '../../security/rbac';
import { writeAudit } from '../../security/audit';
import {
  type BackupManifest,
  backupManifestSchema,
  sidecarPathFor,
} from '../../shared/backup/manifest';

export type BackupTrigger = BackupManifest['triggerType'];

export interface CreateBackupOptions {
  directory: string;
  triggerType: BackupTrigger;
  actor: Actor;
  note?: string;
  pin?: boolean;
  now?: () => Date;
}

export interface VerifiedBackupResult {
  recordId: string;
  fileName: string;
  filePath: string;
  directory: string;
  manifestPath: string;
  sizeBytes: number;
  sha256: string;
  dbSchemaVersion: number;
  sqliteVersion: string;
  appVersion: string;
  triggerType: BackupTrigger;
  quickCheckOk: boolean;
  integrityOk: boolean;
  foreignKeysOk: boolean;
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

export interface BackupFileInspection {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  quickCheckOk: boolean;
  integrityOk: boolean;
  foreignKeysOk: boolean;
  schemaVersion: number;
  sqliteVersion: string;
  appVersion: string | null;
  manifest: BackupManifest | null;
  manifestMatches: boolean;
  errors: string[];
}

const SQLITE_MAGIC = Buffer.from('SQLite format 3\u0000', 'utf8');

function safeErrorMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  if (error instanceof Error) return error.message.replace(/([A-Za-z]:\\|\/)[^\s'"]+/g, '[path]').slice(0, 300);
  return 'Unknown backup failure';
}

export function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let read = 0;
    while ((read = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function checkRowsOk(rows: Array<Record<string, unknown>>): { ok: boolean; messages: string[] } {
  const messages = rows.map((r) => String(Object.values(r)[0]));
  return { ok: messages.length === 1 && messages[0] === 'ok', messages };
}

function readSchemaVersion(raw: DatabaseSync): number {
  const exists = raw
    .prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
    .get();
  if (!exists) return 0;
  const row = raw.prepare('SELECT coalesce(max(version), 0) AS v FROM schema_migrations').get() as { v: number };
  return Number(row.v);
}

function isSameOrSubPath(child: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function safeUnlink(filePath: string | undefined): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Never mask primary error; leftover .partial files are ignored by retention/restore.
  }
}

export class BackupService {
  constructor(
    private readonly getDb: () => GymDatabase,
    private readonly defaultDirectory: string,
  ) {}

  list(limit = 100) {
    const db = this.getDb();
    return db.orm
      .select()
      .from(backupRecords)
      .orderBy(desc(backupRecords.createdAt))
      .limit(Math.max(1, Math.min(500, Math.trunc(limit))))
      .all()
      .map((r) => ({ ...r, existsOnDisk: fs.existsSync(r.filePath) }));
  }

  latestVerified() {
    const db = this.getDb();
    return db.orm
      .select()
      .from(backupRecords)
      .where(eq(backupRecords.status, 'verified'))
      .orderBy(desc(backupRecords.completedAt))
      .limit(1)
      .get();
  }

  /**
   * Creates a crash-safe verified backup:
   * live WAL snapshot via node:sqlite backup() -> .partial file -> quick_check + full integrity_check
   * + foreign_key_check + SHA-256 -> atomic rename to .sqlite + sidecar manifest -> metadata + audit.
   * Never touches or deletes any previous good backup.
   */
  async createVerifiedBackup(options: CreateBackupOptions): Promise<VerifiedBackupResult> {
    const db = this.getDb();
    const started = options.now?.() ?? new Date();
    const startedAt = started.toISOString();
    const t0 = performance.now();
    const directory = path.resolve(options.directory.trim() || this.defaultDirectory);
    const recordId = newId();
    const liveDbPath = db.dbPath;

    if (liveDbPath !== ':memory:') {
      const liveDir = path.dirname(path.resolve(liveDbPath));
      if (isSameOrSubPath(directory, liveDir) && path.resolve(directory) === liveDir) {
        throw new AppError(
          'CONFLICT',
          'Choose a backup folder separate from the live database folder so retention and disk failures cannot endanger live data.',
          { messageKey: 'errors.backupDirSameAsLive' },
        );
      }
    }

    const stamp = startedAt.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z').replace('T', '-');
    const fileName = `gym-backup-${stamp}-${recordId.slice(0, 8)}.sqlite`;
    const finalPath = path.join(directory, fileName);
    const partialPath = path.join(directory, `.${fileName}.${process.pid}.partial`);
    const manifestFinalPath = sidecarPathFor(finalPath);
    const manifestPartialPath = `${manifestFinalPath}.${process.pid}.partial`;
    let publishedVerified = false;

    const recordFailure = (status: 'failed' | 'corrupted', message: string) => {
      try {
        const nowIso = new Date().toISOString();
        db.tx((tx) => {
          tx.insert(backupRecords)
            .values({
              id: recordId,
              fileName,
              filePath: finalPath,
              directory,
              triggerType: options.triggerType,
              status,
              sizeBytes: 0,
              appVersion: db.appVersion,
              startedAt,
              completedAt: nowIso,
              errorSafe: message.slice(0, 300),
              createdBy: options.actor.userId,
              createdAt: nowIso,
            })
            .onConflictDoNothing({ target: backupRecords.id })
            .run();
          writeAudit(tx, {
            actor: options.actor,
            action: 'backup.failed',
            entityType: 'backup',
            entityId: recordId,
            summaryAr: `فشل إنشاء نسخة احتياطية (${options.triggerType})`,
            summaryEn: `Backup failed (${options.triggerType})`,
            after: { triggerType: options.triggerType, status, errorSafe: redactSecrets(message.slice(0, 300)) },
          });
        });
      } catch {
        // Failure surface still throws to caller; diagnostics table must never mask original cause.
      }
    };

    try {
      const health = db.checkIntegrity(false);
      if (!health.integrityOk || !health.foreignKeysOk) {
        throw new AppError('INTEGRITY_ERROR', 'Live database failed pre-backup quick_check/foreign_key_check; backup aborted.');
      }
      fs.mkdirSync(directory, { recursive: true });
      const st = db.stats();
      const estimateBytes = Math.max(st.dbSizeBytes + st.walSizeBytes, st.pageCount * st.pageSizeBytes);
      if (typeof fs.statfsSync === 'function') {
        const fsInfo = fs.statfsSync(directory);
        const freeBytes = Number(fsInfo.bavail) * Number(fsInfo.bsize);
        const requiredBytes = estimateBytes + Math.min(64 * 1024 * 1024, Math.max(4 * 1024 * 1024, Math.ceil(estimateBytes * 0.25)));
        if (freeBytes > 0 && freeBytes < requiredBytes) {
          throw new AppError(
            'BACKUP_FAILED',
            `Insufficient free disk space in backup destination: need ~${Math.ceil(requiredBytes / 1048576)} MiB, available ${Math.floor(freeBytes / 1048576)} MiB.`,
          );
        }
      }

      await sqliteOnlineBackup(db.raw, partialPath);

      const verification = inspectSqliteFile(partialPath);
      if (!verification.quickCheckOk || !verification.integrityOk || !verification.foreignKeysOk || verification.errors.length > 0) {
        recordFailure('corrupted', `Backup verification failed: ${verification.errors.join('; ')}`);
        throw new AppError(
          'BACKUP_VERIFICATION_FAILED',
          'The new backup file did not pass integrity/foreign-key verification. Previous backups were left untouched.',
          { messageKey: 'errors.backupVerificationFailed' },
        );
      }

      // Publish data file atomically within the destination filesystem, then fsync before manifest.
      // Windows FlushFileBuffers requires a write-capable handle; opening read-only makes fsync fail with EPERM.
      const fd = fs.openSync(partialPath, 'r+');
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(partialPath, finalPath);

      const finalHash = sha256File(finalPath);
      if (finalHash !== verification.sha256) {
        throw new AppError('BACKUP_VERIFICATION_FAILED', 'Backup checksum changed during publication.');
      }
      const completedAt = (options.now?.() ?? new Date()).toISOString();
      const manifest: BackupManifest = {
        format: 'gym-sqlite-backup',
        manifestVersion: 1,
        backupId: recordId,
        fileName,
        sizeBytes: verification.sizeBytes,
        sha256: finalHash,
        dbSchemaVersion: verification.schemaVersion,
        appVersion: db.appVersion,
        sqliteVersion: verification.sqliteVersion,
        triggerType: options.triggerType,
        quickCheckOk: true,
        integrityOk: true,
        foreignKeysOk: true,
        startedAt,
        completedAt,
        ...(options.note ? { note: options.note.slice(0, 300) } : {}),
      };
      backupManifestSchema.parse(manifest);
      fs.writeFileSync(manifestPartialPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
      fs.renameSync(manifestPartialPath, sidecarPathFor(finalPath));
      publishedVerified = true;

      const durationMs = Math.round((performance.now() - t0) * 100) / 100;
      const expectedSchemaVersion = db.migrationStatus().currentVersion;
      db.tx((tx) => {
        tx.insert(backupRecords)
          .values({
            id: recordId,
            fileName,
            filePath: finalPath,
            directory,
            triggerType: options.triggerType,
            status: 'verified',
            sizeBytes: verification.sizeBytes,
            sha256: finalHash,
            dbSchemaVersion: verification.schemaVersion,
            integrityOk: true,
            foreignKeysOk: true,
            appVersion: db.appVersion,
            gfsBucket: options.pin || options.triggerType === 'pre_restore' || options.triggerType === 'pre_destructive' ? 'pinned' : 'daily',
            isPinned: options.pin ?? false,
            startedAt,
            completedAt,
            verifiedAt: completedAt,
            createdBy: options.actor.userId,
            createdAt: completedAt,
          })
          .run();
        writeAudit(tx, {
          actor: options.actor,
          action: 'backup.created',
          entityType: 'backup',
          entityId: recordId,
          summaryAr: `تم إنشاء نسخة احتياطية موثّقة (${fileName})`,
          summaryEn: `Verified backup created (${fileName})`,
          after: {
            fileName, directory, sizeBytes: verification.sizeBytes, sha256: finalHash,
            dbSchemaVersion: verification.schemaVersion, expectedSchemaVersion,
            integrityOk: true, foreignKeysOk: true, triggerType: options.triggerType, durationMs,
          },
        });
      });

      return {
        recordId,
        fileName,
        filePath: finalPath,
        directory,
        manifestPath: sidecarPathFor(finalPath),
        sizeBytes: verification.sizeBytes,
        sha256: finalHash,
        dbSchemaVersion: verification.schemaVersion,
        sqliteVersion: verification.sqliteVersion,
        appVersion: db.appVersion,
        triggerType: options.triggerType,
        quickCheckOk: true,
        integrityOk: true,
        foreignKeysOk: true,
        startedAt,
        completedAt,
        durationMs,
      };
    } catch (error) {
      safeUnlink(partialPath);
      safeUnlink(manifestPartialPath);
      const appErr =
        error instanceof AppError
          ? error
          : new AppError('BACKUP_FAILED', `Could not create and verify backup: ${safeErrorMessage(error)}`, { cause: error });
      recordFailure(appErr.code === 'BACKUP_VERIFICATION_FAILED' ? 'corrupted' : 'failed', appErr.message);
      if (!publishedVerified) {
        // Leave no unverified file masquerading as a good backup; previous good files are never touched.
        safeUnlink(finalPath);
        safeUnlink(sidecarPathFor(finalPath));
      }
      throw appErr;
    } finally {
      safeUnlink(partialPath);
      safeUnlink(manifestPartialPath);
    }
  }

  /** Verifies an existing backup file on disk (optionally checking its sidecar and/or expected SHA-256). */
  verifyBackupFile(filePath: string, expectedSha256?: string): BackupFileInspection & { verified: boolean } {
    const resolved = path.resolve(filePath);
    const base = inspectSqliteFile(resolved);
    let manifest: BackupManifest | null = null;
    let manifestMatches = false;
    const errors = [...base.errors];
    const sidecar = sidecarPathFor(resolved);
    if (fs.existsSync(sidecar)) {
      try {
        manifest = backupManifestSchema.parse(JSON.parse(fs.readFileSync(sidecar, 'utf8')));
        manifestMatches =
          manifest.fileName === base.fileName &&
          manifest.sizeBytes === base.sizeBytes &&
          manifest.sha256 === base.sha256 &&
          manifest.dbSchemaVersion === base.schemaVersion;
        if (!manifestMatches) errors.push('Sidecar manifest does not match backup file size/hash/name/schema.');
      } catch {
        errors.push('Sidecar manifest is unreadable or invalid.');
      }
    } else {
      errors.push('Sidecar manifest is missing.');
    }
    if (expectedSha256 && expectedSha256 !== base.sha256) {
      errors.push('SHA-256 does not match the expected recorded digest.');
    }
    const verified =
      base.quickCheckOk && base.integrityOk && base.foreignKeysOk && manifestMatches && errors.length === 0;
    return { ...base, manifest, manifestMatches, errors, verified };
  }

  /**
   * Re-verifies a recorded backup on disk and records the outcome with an audit entry.
   * Never overwrites the originally recorded SHA-256 when tampering/corruption is detected.
   */
  reverifyRecordedBackup(id: string, actor: Actor, now: () => Date = () => new Date()) {
    const db = this.getDb();
    const existing = db.orm.select().from(backupRecords).where(eq(backupRecords.id, id)).get();
    if (!existing) throw new AppError('NOT_FOUND', 'Backup record was not found.');
    const nowIso = now().toISOString();
    const exists = fs.existsSync(existing.filePath);
    const inspection = exists
      ? this.verifyBackupFile(existing.filePath, existing.sha256 ?? undefined)
      : null;
    const status: 'verified' | 'corrupted' | 'missing' = !exists
      ? 'missing'
      : inspection!.verified
        ? 'verified'
        : 'corrupted';
    const errors = inspection ? inspection.errors : ['Backup file is missing on disk.'];
    const errorSafe = status === 'verified' ? null : errors.join(' | ').slice(0, 300);

    return db.tx((tx) => {
      tx.update(backupRecords)
        .set({
          status,
          verifiedAt: nowIso,
          integrityOk: status === 'verified',
          foreignKeysOk: status === 'verified',
          errorSafe,
          ...(inspection ? { sizeBytes: inspection.sizeBytes } : {}),
        })
        .where(eq(backupRecords.id, id))
        .run();
      writeAudit(tx, {
        actor,
        action: 'backup.reverified',
        entityType: 'backup',
        entityId: id,
        summaryAr: `إعادة فحص نسخة احتياطية: ${status}`,
        summaryEn: `Backup re-verified: ${status}`,
        after: {
          status,
          fileName: existing.fileName,
          expectedSha256: existing.sha256,
          actualSha256: inspection?.sha256 ?? null,
          errorSafe,
        },
        nowIso,
      });
      const updated = tx.select().from(backupRecords).where(eq(backupRecords.id, id)).get()!;
      return {
        record: { ...updated, existsOnDisk: exists },
        verified: status === 'verified',
        errors: status === 'verified' ? [] : errors,
      };
    });
  }
}

export function inspectSqliteFile(filePath: string): BackupFileInspection {
  const fileName = path.basename(filePath);
  const errors: string[] = [];
  let sizeBytes = 0;
  let sha256 = '';
  let quickCheckOk = false;
  let integrityOk = false;
  let foreignKeysOk = false;
  let schemaVersion = 0;
  let sqliteVersion = '';
  let appVersion: string | null = null;

  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size < 100) {
      return {
        filePath, fileName, sizeBytes: st.size, sha256: '', quickCheckOk: false, integrityOk: false,
        foreignKeysOk: false, schemaVersion: 0, sqliteVersion: '', appVersion: null,
        manifest: null, manifestMatches: false, errors: ['File is missing or too small to be a SQLite database.'],
      };
    }
    sizeBytes = st.size;
    const fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(16);
    try {
      fs.readSync(fd, header, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (!header.equals(SQLITE_MAGIC)) {
      errors.push('Invalid SQLite file header.');
      return {
        filePath, fileName, sizeBytes, sha256: sha256Hex(header), quickCheckOk: false, integrityOk: false,
        foreignKeysOk: false, schemaVersion: 0, sqliteVersion: '', appVersion: null,
        manifest: null, manifestMatches: false, errors,
      };
    }
    sha256 = sha256File(filePath);

    const raw = new DatabaseSync(filePath, { readOnly: true });
    try {
      raw.exec('PRAGMA trusted_schema = OFF; PRAGMA query_only = ON;');
      sqliteVersion = String((raw.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v);
      const quick = checkRowsOk(raw.prepare('PRAGMA quick_check').all() as Array<Record<string, unknown>>);
      quickCheckOk = quick.ok;
      if (!quick.ok) errors.push(`quick_check: ${quick.messages.slice(0, 3).join('; ')}`);
      const full = checkRowsOk(raw.prepare('PRAGMA integrity_check').all() as Array<Record<string, unknown>>);
      integrityOk = full.ok;
      if (!full.ok) errors.push(`integrity_check: ${full.messages.slice(0, 3).join('; ')}`);
      const fk = raw.prepare('PRAGMA foreign_key_check').all();
      foreignKeysOk = fk.length === 0;
      if (!foreignKeysOk) errors.push(`foreign_key_check reported ${fk.length} violation(s).`);
      schemaVersion = readSchemaVersion(raw);
      const hasMigrations = raw.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
      if (hasMigrations) {
        const row = raw.prepare('SELECT app_version FROM schema_migrations ORDER BY version DESC LIMIT 1').get() as { app_version?: string } | undefined;
        appVersion = row?.app_version ?? null;
      }
    } finally {
      raw.close();
    }
  } catch (error) {
    errors.push(safeErrorMessage(error));
  }

  return {
    filePath, fileName, sizeBytes, sha256, quickCheckOk, integrityOk, foreignKeysOk,
    schemaVersion, sqliteVersion, appVersion, manifest: null, manifestMatches: false, errors,
  };
}
