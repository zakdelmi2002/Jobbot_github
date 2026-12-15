-- Personal installation only, after the owner selects no extra question.
-- Never part of a generic install. Preserve any later explicit decision.
INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('uncertain_review','0',unixepoch());
