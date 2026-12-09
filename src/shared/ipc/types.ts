export type BackupTrigger =
  | 'first_run'
  | 'manual'
  | 'scheduled_daily'
  | 'app_close'
  | 'pre_migration'
  | 'pre_update'
  | 'pre_restore'
  | 'pre_destructive';
