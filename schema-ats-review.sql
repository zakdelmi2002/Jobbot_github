-- Additive migration. Each JobBot installation owns its own D1 database.
CREATE TABLE IF NOT EXISTS ats_usage (
 day TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0, reserved INTEGER NOT NULL DEFAULT 0,
 ceiling INTEGER, questions INTEGER NOT NULL DEFAULT 0, retries INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ats_review (
 app_id INTEGER PRIMARY KEY REFERENCES applications(id) ON DELETE CASCADE,
 state TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ats_rejection (
 id INTEGER PRIMARY KEY, app_id INTEGER NOT NULL, at INTEGER NOT NULL,
 attempt INTEGER NOT NULL, source TEXT NOT NULL, term TEXT NOT NULL, reason TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ats_rejections_app ON ats_rejection(app_id,id);
