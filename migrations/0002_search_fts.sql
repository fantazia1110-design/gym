-- 0002_search_fts.sql
-- Offline trigram FTS5 index for Arabic/English partial search, member numbers, phones and barcodes.
-- Maintained transactionally by SearchIndexer inside application services; rebuildable from Diagnostics.

CREATE VIRTUAL TABLE IF NOT EXISTS global_search_fts USING fts5(
  entity_type UNINDEXED,
  entity_id UNINDEXED,
  required_permission UNINDEXED,
  title,
  searchable,
  tokenize = 'trigram'
);

CREATE TABLE search_index_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  indexed_at TEXT,
  source_counts_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1
) STRICT;

INSERT OR IGNORE INTO search_index_state (singleton) VALUES (1);

CREATE INDEX members_search_prefix_idx ON members (member_no COLLATE NOCASE);
CREATE INDEX products_sku_nocase_idx ON products (sku COLLATE NOCASE);
CREATE INDEX invoices_no_nocase_idx ON invoices (invoice_no COLLATE NOCASE);
CREATE INDEX payments_receipt_nocase_idx ON payments (receipt_no COLLATE NOCASE);
