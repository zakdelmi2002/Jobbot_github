-- Build 5.2 schema. Apply: wrangler d1 execute jobbot-web --remote --file schema-build5.2.sql
-- google_auth: refresh token staged by /api/google/callback after sign-in.
-- Muse moves it into the Worker secret store (wrangler secret put
-- GOOGLE_REFRESH_TOKEN) and marks moved_to_secret = 1, then deletes the row.
-- The token value is never returned by any API route.
CREATE TABLE IF NOT EXISTS google_auth (
  id INTEGER PRIMARY KEY,
  refresh_token TEXT NOT NULL,
  staged_at INTEGER NOT NULL,
  moved_to_secret INTEGER NOT NULL DEFAULT 0
);
-- oauth_state: one-use OAuth state tokens, 10 minutes.
CREATE TABLE IF NOT EXISTS oauth_state (
  state TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
