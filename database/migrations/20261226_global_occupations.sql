CREATE TABLE IF NOT EXISTS global_occupations (
    occupation_id VARCHAR(80) PRIMARY KEY,
    source_uri VARCHAR(1000) NOT NULL UNIQUE,
    title VARCHAR(300) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    field VARCHAR(160) NOT NULL DEFAULT 'Occupation',
    isco_code VARCHAR(32),
    skills JSON NOT NULL DEFAULT '[]',
    aliases JSON NOT NULL DEFAULT '[]',
    source_id VARCHAR(40) NOT NULL DEFAULT 'esco',
    source_version VARCHAR(80) NOT NULL DEFAULT 'live-api',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_global_occupations_active_title ON global_occupations (active, title);
CREATE INDEX IF NOT EXISTS ix_global_occupations_isco_code ON global_occupations (isco_code);
ALTER TABLE global_occupations ENABLE ROW LEVEL SECURITY;

-- Public taxonomy records only. Grant authenticated application sessions read access
-- through the application's existing server-side database credentials.
