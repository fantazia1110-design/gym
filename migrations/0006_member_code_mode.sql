-- Persist each member's selected card code type so reopening or reprinting the card keeps the same choice.
ALTER TABLE members ADD COLUMN code_mode TEXT NOT NULL DEFAULT 'both' CHECK (code_mode IN ('barcode','qr','both'));
UPDATE members
SET code_mode = (
  SELECT CASE json_extract(s.value_json, '$')
    WHEN 'barcode' THEN 'barcode'
    WHEN 'qr' THEN 'qr'
    ELSE 'both'
  END
  FROM app_settings s
  WHERE s.key = 'members.code_mode'
)
WHERE EXISTS (SELECT 1 FROM app_settings s WHERE s.key = 'members.code_mode');
