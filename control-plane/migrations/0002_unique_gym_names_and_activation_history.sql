-- Keep historical duplicate licenses intact but give their normalized keys unique legacy suffixes.
-- New registrations can then use the original normalized name only once.
ALTER TABLE licenses ADD COLUMN gym_name_key TEXT NOT NULL DEFAULT '';
ALTER TABLE licenses ADD COLUMN first_activated_at TEXT;

WITH ranked AS (
  SELECT
    id,
    lower(trim(gym_name)) AS base_name,
    row_number() OVER (PARTITION BY lower(trim(gym_name)) ORDER BY created_at, id) AS duplicate_number
  FROM licenses
)
UPDATE licenses
SET gym_name_key = (
  SELECT base_name || CASE
    WHEN duplicate_number > 1 THEN '#legacy-' || lower(substr(licenses.id, 1, 8))
    ELSE ''
  END
  FROM ranked
  WHERE ranked.id = licenses.id
);

UPDATE licenses
SET first_activated_at = COALESCE(
  (SELECT MIN(a.created_at) FROM license_audit AS a WHERE a.license_id = licenses.id AND a.action = 'activated'),
  CASE WHEN activated_gym_id IS NOT NULL THEN COALESCE(last_seen_at, updated_at) ELSE NULL END
);

CREATE UNIQUE INDEX licenses_gym_name_key_uq ON licenses(gym_name_key);
