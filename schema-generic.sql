-- Fresh JobBot installation: schema only. No user data or historical seeds.
-- Apply once to an empty D1 database; do not run against an existing installation.

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board TEXT NOT NULL,
  board_token TEXT NOT NULL,
  board_job_id TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  title_norm TEXT NOT NULL,
  location TEXT,
  url TEXT NOT NULL,
  posted_at TEXT,
  status TEXT NOT NULL DEFAULT 'nouveau',
  claimed_by TEXT,
  claimed_at INTEGER,
  submit_started_at INTEGER,
  requeue_count INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(board, board_job_id)
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

CREATE INDEX IF NOT EXISTS idx_jobs_company_title ON jobs(company, title_norm, created_at);

CREATE INDEX IF NOT EXISTS idx_jobs_claim ON jobs(claimed_at);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY,
  sheet_line INTEGER,
  track TEXT NOT NULL,
  date_found TEXT NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  place TEXT,
  country TEXT,
  mode TEXT,
  status TEXT NOT NULL,
  source TEXT,
  cv TEXT,
  cv_link TEXT,
  chance TEXT,
  response_date TEXT,
  notes TEXT,
  offer_url TEXT,
  mandate_text TEXT,
  ats_score INTEGER,
  ats_detail TEXT,
  ats_source TEXT,
  interview_round INTEGER,
  offer_received INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_apps_status ON applications(status);

CREATE INDEX IF NOT EXISTS idx_apps_country ON applications(country);

CREATE INDEX IF NOT EXISTS idx_apps_date ON applications(date_found);

CREATE INDEX IF NOT EXISTS idx_apps_company_title ON applications(company, title);

CREATE TABLE IF NOT EXISTS application_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id INTEGER NOT NULL,
  old_status TEXT,
  new_status TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_app ON application_events(app_id, at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  app_id INTEGER,
  at INTEGER NOT NULL,
  read INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_notifs_at ON notifications(at DESC);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  drive_id TEXT,
  drive_url TEXT,
  uploaded_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  kind TEXT,
  status TEXT NOT NULL DEFAULT 'nouveau',
  at INTEGER NOT NULL,
  processed_at INTEGER,
  answer TEXT
);

CREATE TABLE IF NOT EXISTS need_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'ouvert',
  answer TEXT,
  created_at INTEGER NOT NULL,
  answered_at INTEGER
);

CREATE TABLE IF NOT EXISTS ats_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sheet_line INTEGER NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  city TEXT,
  cv TEXT,
  response TEXT NOT NULL,
  score INTEGER NOT NULL,
  covered TEXT,
  missing TEXT,
  source TEXT NOT NULL DEFAULT 'v9',
  UNIQUE(sheet_line)
);

CREATE TABLE IF NOT EXISTS ats_calibration (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sheet_line INTEGER NOT NULL,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  our_score INTEGER NOT NULL,
  tool_name TEXT,
  tool_score INTEGER,
  gap INTEGER,
  week TEXT NOT NULL,
  note TEXT,
  UNIQUE(sheet_line, week)
);

CREATE TABLE IF NOT EXISTS pending_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  preview TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  decided_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_pending_status ON pending_actions(status, created_at);

CREATE TABLE IF NOT EXISTS tool_journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tool TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT,
  result TEXT,
  at INTEGER NOT NULL,
  synced INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_journal_at ON tool_journal(at DESC);

CREATE TABLE IF NOT EXISTS daily_counts (
  date TEXT PRIMARY KEY,
  sent INTEGER NOT NULL DEFAULT 0,
  manual INTEGER NOT NULL DEFAULT 0,
  source TEXT,
  updated_at INTEGER NOT NULL
);

ALTER TABLE need_items ADD COLUMN kind TEXT;

ALTER TABLE need_items ADD COLUMN action_label TEXT;

ALTER TABLE applications ADD COLUMN interview_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_apps_interview ON applications(interview_at);

CREATE TABLE IF NOT EXISTS interview_prep (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  interview_at INTEGER NOT NULL,
  when_text TEXT NOT NULL,
  summary TEXT NOT NULL,
  fit TEXT NOT NULL,
  gaps TEXT NOT NULL,
  questions TEXT NOT NULL,
  source TEXT
);

CREATE INDEX IF NOT EXISTS idx_prep_at ON interview_prep(interview_at);

CREATE TABLE IF NOT EXISTS google_auth (
  id INTEGER PRIMARY KEY,
  refresh_token TEXT NOT NULL,
  staged_at INTEGER NOT NULL,
  moved_to_secret INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS oauth_state (
  state TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

ALTER TABLE applications ADD COLUMN had_interview INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS interview_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id INTEGER NOT NULL UNIQUE,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  interview_at INTEGER,
  draft TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'brouillon',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_replies_status ON interview_replies(status);

CREATE INDEX IF NOT EXISTS idx_replies_at ON interview_replies(interview_at);

ALTER TABLE applications ADD COLUMN letter_link TEXT;

ALTER TABLE applications ADD COLUMN sheet_id TEXT;

ALTER TABLE applications ADD COLUMN retry_requested_at INTEGER;

ALTER TABLE applications ADD COLUMN retry_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_apps_retry ON applications(retry_requested_at);

ALTER TABLE need_items ADD COLUMN app_ids TEXT;

CREATE TABLE IF NOT EXISTS pipeline_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_date TEXT NOT NULL,
  pass TEXT NOT NULL,
  found INTEGER, letters INTEGER, validated INTEGER, sent INTEGER,
  blocked_json TEXT,
  at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pipeline_date ON pipeline_reports(run_date, at);

CREATE TABLE IF NOT EXISTS pass_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pass TEXT NOT NULL,
  run_date TEXT NOT NULL,
  event TEXT NOT NULL,
  counts_json TEXT,
  note TEXT,
  at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pass_runs ON pass_runs(pass, run_date, at);

CREATE TABLE IF NOT EXISTS pass_alerts (
  pass TEXT NOT NULL,
  run_date TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (pass, run_date, kind)
);

ALTER TABLE applications ADD COLUMN interview_dismissed INTEGER DEFAULT 0;

ALTER TABLE applications ADD COLUMN interview_calendar_accepted INTEGER DEFAULT 0;

ALTER TABLE applications ADD COLUMN interview_mail_paused INTEGER DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_apps_interview_dismissed ON applications(interview_dismissed);

CREATE TABLE IF NOT EXISTS cv_templates (
  label TEXT PRIMARY KEY NOT NULL,
  cv_text TEXT NOT NULL CHECK(length(cv_text) BETWEEN 1 AND 100000),
  updated_at INTEGER NOT NULL
);

-- Step 1: short-lived Muse document links.
CREATE TABLE IF NOT EXISTS file_links (
  token_hash TEXT PRIMARY KEY,
  application_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cv','letter')),
  drive_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_file_links_exp ON file_links(expires_at);

-- Step 2: apply queue. Apply once; migration script must guard existing columns.
ALTER TABLE applications ADD COLUMN claimed_by TEXT;
ALTER TABLE applications ADD COLUMN claimed_at INTEGER;
ALTER TABLE applications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE applications ADD COLUMN submitted_at INTEGER;
ALTER TABLE applications ADD COLUMN apply_result_id TEXT;
ALTER TABLE applications ADD COLUMN screenshot_drive_link TEXT;
CREATE INDEX IF NOT EXISTS idx_apps_apply_claim ON applications(status,claimed_at,ats_score);
CREATE INDEX IF NOT EXISTS idx_apps_submitted ON applications(submitted_at);

CREATE TABLE IF NOT EXISTS chapters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  started_at INTEGER NOT NULL,
  ended_at INTEGER CHECK(ended_at IS NULL OR ended_at > started_at),
  end_reason TEXT CHECK(end_reason IN ('emploi','pause','etudes','autre') OR end_reason IS NULL)
);
CREATE INDEX IF NOT EXISTS idx_chapters_start ON chapters(started_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_chapter ON chapters((1)) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_chapter_app_date ON applications(
 COALESCE(submitted_at,unixepoch(date_found),unixepoch(substr(date_found,7,4)||'-'||substr(date_found,4,2)||'-'||substr(date_found,1,2)),updated_at)
);
CREATE TABLE IF NOT EXISTS friends (
 id TEXT PRIMARY KEY, display_name TEXT NOT NULL, their_base_url TEXT NOT NULL,
 token_hash_in TEXT NOT NULL UNIQUE, token_out_enc TEXT,
 created_at INTEGER NOT NULL, revoked_at INTEGER,
 window_start INTEGER DEFAULT 0, hits INTEGER DEFAULT 0,
 cached TEXT, refresh_after INTEGER DEFAULT 0, revision INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS friend_invites (
 id TEXT PRIMARY KEY, code_hash TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL,
 expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE TABLE IF NOT EXISTS share_levels (
 friend_id TEXT NOT NULL REFERENCES friends(id), track TEXT NOT NULL,
 level TEXT NOT NULL CHECK(level IN ('none','counts','companies')),
 PRIMARY KEY(friend_id,track)
);

-- ATS review tables (same as schema-ats-review.sql, included for a fresh install).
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

CREATE TABLE IF NOT EXISTS launch_counters (
 bucket TEXT PRIMARY KEY, uses INTEGER NOT NULL, expires INTEGER NOT NULL
);
