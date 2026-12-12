-- 0004_membership_qr_code.sql
-- Opaque, revocable per-subscription QR tokens; existing memberships receive unique random tokens.
ALTER TABLE memberships ADD COLUMN qr_code TEXT;
UPDATE memberships SET qr_code = lower(hex(randomblob(32))) WHERE qr_code IS NULL;
CREATE UNIQUE INDEX memberships_qr_code_uq ON memberships(qr_code) WHERE qr_code IS NOT NULL;
