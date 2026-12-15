import { eq } from 'drizzle-orm';
import { appSettings } from '../../db/schema';
import type { ServiceRuntime } from '../../application/context';
import { SYSTEM_ACTOR } from '../../security/rbac';
import type { BackupPolicy } from '../../shared/settings/policies';
import { BackupService } from './backup-service';

const LAST_ATTEMPT_SETTING = 'backup.scheduler.last_attempt_date';
const AUTO_BACKUP_ACTOR = { ...SYSTEM_ACTOR, username: 'backup-scheduler', displayName: 'Automatic backup scheduler', source: 'scheduler' as const };

function localClock(now: Date, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  };
}

export class AutomaticBackupScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly runtime: ServiceRuntime,
    private readonly backups: BackupService,
    private readonly directory: string | (() => string),
    private readonly intervalMs = 30_000,
  ) {}

  start(): void {
    if (this.timer) return;
    void this.runDue();
    this.timer = setInterval(() => { void this.runDue(); }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  async runDue(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const policy = this.runtime.rule('backup.policy') as BackupPolicy;
      if (!policy.dailyEnabled) return;
      const now = this.runtime.nowDate();
      const { date, time } = localClock(now, this.runtime.timezone());
      if (time < policy.dailyTime || this.getLastAttemptDate() === date) return;

      this.setLastAttemptDate(date);
      await this.backups.createVerifiedBackup({
        directory: typeof this.directory === 'function' ? this.directory() : this.directory,
        triggerType: 'scheduled_daily',
        actor: AUTO_BACKUP_ACTOR,
        note: 'Scheduled daily verified backup',
        now: () => this.runtime.nowDate(),
      });
    } catch {
      // BackupService records failures; the scheduler must never crash the main process.
    } finally {
      this.running = false;
    }
  }

  private getLastAttemptDate(): string | null {
    const row = this.runtime.db.orm.select({ valueJson: appSettings.valueJson })
      .from(appSettings).where(eq(appSettings.key, LAST_ATTEMPT_SETTING)).get();
    if (!row) return null;
    try {
      const value: unknown = JSON.parse(row.valueJson);
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  private setLastAttemptDate(date: string): void {
    const now = this.runtime.nowIso();
    this.runtime.db.orm.insert(appSettings).values({
      key: LAST_ATTEMPT_SETTING,
      valueJson: JSON.stringify(date),
      valueType: 'string',
      scope: 'backup',
      isSecret: false,
      version: 1,
      updatedBy: null,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson: JSON.stringify(date), valueType: 'string', scope: 'backup', updatedAt: now },
    }).run();
  }
}
