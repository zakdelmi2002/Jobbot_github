-- Step 2: apply queue. Apply once; migration script must guard existing columns.
ALTER TABLE applications ADD COLUMN claimed_by TEXT;
ALTER TABLE applications ADD COLUMN claimed_at INTEGER;
ALTER TABLE applications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE applications ADD COLUMN submitted_at INTEGER;
ALTER TABLE applications ADD COLUMN apply_result_id TEXT;
ALTER TABLE applications ADD COLUMN screenshot_drive_link TEXT;
CREATE INDEX IF NOT EXISTS idx_apps_apply_claim ON applications(status,claimed_at,ats_score);
CREATE INDEX IF NOT EXISTS idx_apps_submitted ON applications(submitted_at);
