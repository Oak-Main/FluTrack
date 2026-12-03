-- One active CDC writer across scheduled and manual Worker invocations.
CREATE TABLE IF NOT EXISTS ingest_lease (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  owner TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
