CREATE TABLE IF NOT EXISTS control_audit (
  id TEXT PRIMARY KEY NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('license_deleted', 'licenses_bulk_deleted')),
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS control_audit_created_idx ON control_audit(created_at DESC);
