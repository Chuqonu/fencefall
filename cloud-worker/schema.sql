-- Optional Cloudflare D1 schema (only needed if using D1 instead of KV).
-- The Worker also auto-creates this table on first request if missing.
CREATE TABLE IF NOT EXISTS fencefall_kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
