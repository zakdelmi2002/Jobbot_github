-- JobBot web v0.7 build 1 — D1 schema (per bus DECISION 2115, §15).
-- Statuses: nouveau / en file / pris en charge / envoye / manuel / echec / doublon
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board TEXT NOT NULL,            -- greenhouse | lever | ashby
  board_token TEXT NOT NULL,      -- board slug/token, e.g. greenhouse board token
  board_job_id TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  title_norm TEXT NOT NULL,
  location TEXT,
  url TEXT NOT NULL,
  posted_at TEXT,
  status TEXT NOT NULL DEFAULT 'nouveau',
  claimed_by TEXT,
  claimed_at INTEGER,             -- epoch seconds, lease 2h
  submit_started_at INTEGER,      -- epoch seconds, set just before clicking submit
  requeue_count INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(board, board_job_id)
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_company_title ON jobs(company, title_norm, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_claim ON jobs(claimed_at);
