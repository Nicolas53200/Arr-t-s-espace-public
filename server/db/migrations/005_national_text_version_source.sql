BEGIN;

-- Preserve the exact official article identifier consulted for each snapshot.
ALTER TABLE national_text_versions
  ADD COLUMN IF NOT EXISTS source_version_id TEXT;

COMMIT;
