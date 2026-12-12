-- Move code selection to the single global setting and remove per-member code mode.
UPDATE app_settings
SET value_json = '"qr"'
WHERE key = 'members.code_mode' AND value_json = '"both"';

ALTER TABLE members DROP COLUMN code_mode;
