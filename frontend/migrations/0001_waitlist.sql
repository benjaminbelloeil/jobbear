-- Founding-price waitlist (6.10b). Lives in Cloudflare D1, next to the Worker that serves
-- jobbear.org, not in the app's Postgres: the landing page has to work before any backend
-- is hosted.
--
-- email is the primary key and case-insensitive, so the same person signing up twice
-- (or as Me@Example.com) is still one row: the database enforces "counts once".
CREATE TABLE IF NOT EXISTS waitlist (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  pass TEXT NOT NULL CHECK (pass IN ('hunt', 'season')),
  created_at TEXT NOT NULL
);
