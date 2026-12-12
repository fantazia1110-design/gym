-- Durable, per-membership Code 128 tokens with lifecycle and append-only event history.
CREATE TABLE membership_barcodes (
  id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  barcode_value TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active','cancelled','replaced')),
  issued_at TEXT NOT NULL,
  issued_by TEXT REFERENCES users(id),
  replaced_by_barcode_id TEXT REFERENCES membership_barcodes(id) ON DELETE RESTRICT,
  cancelled_at TEXT,
  cancelled_by TEXT REFERENCES users(id),
  cancellation_reason TEXT,
  last_printed_at TEXT,
  last_printed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  CHECK (length(barcode_value) BETWEEN 16 AND 100),
  CHECK ((status = 'cancelled' AND cancelled_at IS NOT NULL) OR status <> 'cancelled'),
  CHECK ((status = 'replaced' AND replaced_by_barcode_id IS NOT NULL) OR status <> 'replaced')
) STRICT;
CREATE UNIQUE INDEX membership_barcodes_one_active_uq ON membership_barcodes(membership_id) WHERE status = 'active';
CREATE INDEX membership_barcodes_membership_idx ON membership_barcodes(membership_id, issued_at DESC);
CREATE INDEX membership_barcodes_status_idx ON membership_barcodes(status, issued_at DESC);

CREATE TABLE membership_barcode_events (
  id TEXT PRIMARY KEY,
  barcode_id TEXT NOT NULL REFERENCES membership_barcodes(id) ON DELETE RESTRICT,
  membership_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('issued','replaced','cancelled','printed')),
  detail TEXT,
  actor_user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX membership_barcode_events_membership_idx ON membership_barcode_events(membership_id, created_at DESC);
CREATE INDEX membership_barcode_events_barcode_idx ON membership_barcode_events(barcode_id, created_at DESC);

-- Backfill every existing subscription with a unique opaque token; no personal data is encoded.
INSERT INTO membership_barcodes (
  id, membership_id, barcode_value, status, issued_at, issued_by, created_at
)
SELECT lower(hex(randomblob(16))), id, 'GMB-' || lower(hex(randomblob(24))), 'active', created_at, created_by, created_at
FROM memberships;
INSERT INTO membership_barcode_events (id, barcode_id, membership_id, event_type, detail, actor_user_id, created_at)
SELECT lower(hex(randomblob(16))), id, membership_id, 'issued', 'Backfilled during barcode migration', issued_by, issued_at
FROM membership_barcodes;

CREATE TRIGGER membership_barcodes_no_delete
BEFORE DELETE ON membership_barcodes BEGIN
  SELECT RAISE(ABORT, 'membership barcode history cannot be deleted');
END;
CREATE TRIGGER membership_barcodes_identity_immutable
BEFORE UPDATE OF membership_id, barcode_value, issued_at, issued_by ON membership_barcodes BEGIN
  SELECT RAISE(ABORT, 'membership barcode identity is immutable');
END;
CREATE TRIGGER membership_barcode_events_no_update
BEFORE UPDATE ON membership_barcode_events BEGIN
  SELECT RAISE(ABORT, 'membership barcode events are append-only');
END;
CREATE TRIGGER membership_barcode_events_no_delete
BEFORE DELETE ON membership_barcode_events BEGIN
  SELECT RAISE(ABORT, 'membership barcode events are append-only');
END;
