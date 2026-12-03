-- One confirmation and its production publication per scheduled UTC day.
CREATE TABLE pages_publication (
  day TEXT PRIMARY KEY,
  receipt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_check INTEGER NOT NULL DEFAULT 0,
  requested_at INTEGER,
  deployment_id TEXT,
  published_at INTEGER,
  last_error TEXT
);
