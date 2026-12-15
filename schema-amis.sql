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
