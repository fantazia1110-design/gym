-- Store the barcode supplied by a member separately from generated legacy member identifiers.
ALTER TABLE members ADD COLUMN external_barcode TEXT;
CREATE UNIQUE INDEX members_external_barcode_uq ON members (external_barcode);
