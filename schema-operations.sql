-- Apply after schema-generic.sql, or to a backed-up installation with the ATS schema.
-- Existing applications start unverified. No historical outcomes are inferred.
CREATE TABLE IF NOT EXISTS offer_checks (
  app_id INTEGER PRIMARY KEY REFERENCES applications(id) ON DELETE CASCADE,
  url TEXT NOT NULL, verified_open_at INTEGER, block_reason TEXT,
  send_checked_at INTEGER, first_failure INTEGER, checked_attempts INTEGER,
  track TEXT, country TEXT, location_policy TEXT
);
CREATE INDEX IF NOT EXISTS checks_fresh ON offer_checks(verified_open_at,block_reason);
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('operations_v1','1',unixepoch());
CREATE TABLE IF NOT EXISTS interview_attendance(
  app_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  interview_at INTEGER NOT NULL, attended INTEGER NOT NULL CHECK(attended IN (0,1)),
  PRIMARY KEY(app_id,interview_at)
);
INSERT OR IGNORE INTO interview_attendance
 SELECT id,interview_at,1 FROM applications WHERE had_interview=1 AND interview_at IS NOT NULL AND interview_at<=unixepoch();

-- Current evidence and owner decision, scoped to this installation and this offer.
CREATE TABLE IF NOT EXISTS employer_reviews (
 app_id INTEGER PRIMARY KEY REFERENCES applications(id) ON DELETE CASCADE,
 company TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, fingerprint TEXT NOT NULL,
 classification TEXT NOT NULL CHECK(classification IN ('allowed','uncertain','excluded','missing')),
 evidence TEXT NOT NULL, checked_at INTEGER NOT NULL, need_id INTEGER UNIQUE,
 decision TEXT CHECK(decision IN ('oui','non')), decided_at INTEGER
);
CREATE TABLE IF NOT EXISTS launch_counters (
 bucket TEXT PRIMARY KEY, uses INTEGER NOT NULL, expires INTEGER NOT NULL
);
