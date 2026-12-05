BEGIN;

CREATE TABLE IF NOT EXISTS learning_sync_sources (
    id VARCHAR(32) PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    status VARCHAR(24) NOT NULL DEFAULT 'idle',
    lease_token VARCHAR(36),
    lease_until TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ,
    last_started_at TIMESTAMPTZ,
    last_finished_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    last_failure_at TIMESTAMPTZ,
    failure_count INTEGER NOT NULL DEFAULT 0,
    total_imported INTEGER NOT NULL DEFAULT 0,
    last_error VARCHAR(240),
    last_counts JSON NOT NULL DEFAULT '{}'
);
ALTER TABLE learning_sync_sources ENABLE ROW LEVEL SECURITY;

INSERT INTO learning_sync_sources (id) VALUES ('freecodecamp'), ('w3c'), ('youtube')
ON CONFLICT (id) DO NOTHING;

COMMIT;
