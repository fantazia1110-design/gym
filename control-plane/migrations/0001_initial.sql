PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY NOT NULL,
  gym_name TEXT NOT NULL,
  license_type TEXT NOT NULL CHECK (license_type IN ('lifetime', 'monthly')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  subscription_ends_at TEXT,
  activation_code_hash TEXT UNIQUE,
  activated_gym_id TEXT UNIQUE,
  client_token_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_seen_at TEXT,
  CHECK (
    (license_type = 'lifetime' AND subscription_ends_at IS NULL) OR
    (license_type = 'monthly' AND subscription_ends_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS license_metrics (
  license_id TEXT PRIMARY KEY NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  members_total INTEGER NOT NULL DEFAULT 0 CHECK (members_total >= 0),
  members_active INTEGER NOT NULL DEFAULT 0 CHECK (members_active >= 0),
  attendance_today INTEGER NOT NULL DEFAULT 0 CHECK (attendance_today >= 0),
  subscriptions_active INTEGER NOT NULL DEFAULT 0 CHECK (subscriptions_active >= 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS license_audit (
  id TEXT PRIMARY KEY NOT NULL,
  license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('created', 'suspended', 'reactivated', 'revoked', 'renewed', 'activation_reset', 'activated')),
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS licenses_status_expiry_idx ON licenses(status, subscription_ends_at);
CREATE INDEX IF NOT EXISTS licenses_last_seen_idx ON licenses(last_seen_at);
CREATE INDEX IF NOT EXISTS license_audit_license_created_idx ON license_audit(license_id, created_at DESC);
