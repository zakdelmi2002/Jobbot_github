-- Build 5.5: phone push subscriptions (RFC 8291 / VAPID).
-- One row per browser that enabled phone notifications. The endpoint is the
-- push service URL for that browser; p256dh/auth are the subscription keys.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
