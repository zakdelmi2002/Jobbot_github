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
