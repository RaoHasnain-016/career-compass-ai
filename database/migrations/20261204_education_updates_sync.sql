BEGIN;

ALTER TABLE education_sources ADD COLUMN IF NOT EXISTS sync_state JSON NOT NULL DEFAULT '{}';
ALTER TABLE education_sources ADD COLUMN IF NOT EXISTS sync_due_at TIMESTAMPTZ;
ALTER TABLE education_opportunities ADD COLUMN IF NOT EXISTS application_url VARCHAR(1500);
CREATE INDEX IF NOT EXISTS ix_education_opportunities_published_deadline ON education_opportunities (deadline)
    WHERE status = 'published' AND deadline IS NOT NULL;

COMMIT;
