-- Private per-installation CV templates. No seed data.
CREATE TABLE IF NOT EXISTS cv_templates (
  label TEXT PRIMARY KEY NOT NULL,
  cv_text TEXT NOT NULL CHECK(length(cv_text) BETWEEN 1 AND 100000),
  updated_at INTEGER NOT NULL
);
