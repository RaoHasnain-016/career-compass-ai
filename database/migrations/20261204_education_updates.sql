BEGIN;

CREATE TABLE IF NOT EXISTS education_sources (
    source_id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    url VARCHAR(1500) NOT NULL UNIQUE,
    country VARCHAR(80) NOT NULL,
    access_method VARCHAR(24) NOT NULL,
    enabled BOOLEAN NOT NULL
);

CREATE TABLE IF NOT EXISTS education_opportunities (
    opportunity_id UUID PRIMARY KEY,
    source_id VARCHAR(64) NOT NULL REFERENCES education_sources(source_id),
    url VARCHAR(1500) NOT NULL UNIQUE,
    title VARCHAR(180) NOT NULL,
    summary TEXT NOT NULL,
    category VARCHAR(32) NOT NULL,
    organization VARCHAR(160) NOT NULL,
    country VARCHAR(80) NOT NULL,
    location VARCHAR(120) NOT NULL,
    eligibility TEXT NOT NULL,
    academic_levels JSON NOT NULL,
    fields JSON NOT NULL,
    qualifications JSON NOT NULL,
    institution VARCHAR(160) NOT NULL,
    tags JSON NOT NULL,
    status VARCHAR(24) NOT NULL,
    verification_note TEXT NOT NULL,
    published_at TIMESTAMPTZ,
    discovered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_verified_at TIMESTAMPTZ,
    deadline DATE,
    expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_education_opportunities_source ON education_opportunities (source_id);
CREATE INDEX IF NOT EXISTS ix_education_opportunities_status_date ON education_opportunities (status, published_at);

CREATE TABLE IF NOT EXISTS saved_education_opportunities (
    user_id UUID REFERENCES users(user_id) ON DELETE CASCADE,
    opportunity_id UUID REFERENCES education_opportunities(opportunity_id) ON DELETE CASCADE,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, opportunity_id)
);
CREATE INDEX IF NOT EXISTS ix_saved_education_opportunity ON saved_education_opportunities (opportunity_id);

CREATE TABLE IF NOT EXISTS student_update_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    disabled_categories JSON NOT NULL,
    reminder_days JSON NOT NULL,
    timezone VARCHAR(80) NOT NULL
);

ALTER TABLE student_update_reads ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE student_update_reads ADD COLUMN IF NOT EXISTS archived_payload JSON;
CREATE INDEX IF NOT EXISTS ix_student_update_reads_archive ON student_update_reads (user_id, archived_at)
    WHERE archived_at IS NOT NULL;
ALTER TABLE education_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE education_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_education_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_update_preferences ENABLE ROW LEVEL SECURITY;

INSERT INTO education_sources (source_id, name, url, country, access_method, enabled) VALUES
    ('hec-announcements', 'Higher Education Commission Pakistan', 'https://www.hec.gov.pk/english/HECAnnouncements/Pages/Announcements.aspx', 'Pakistan', 'public_api', TRUE),
    ('hec-etc', 'HEC Education Testing Council', 'https://www.hec.gov.pk/english/services/students/etc/Pages/Announcements.aspx', 'Pakistan', 'manual', TRUE),
    ('nust-admissions', 'NUST Undergraduate Admissions', 'https://ugadmissions.nust.edu.pk/', 'Pakistan', 'manual', TRUE),
    ('pu-admissions', 'University of the Punjab', 'https://pu.edu.pk/home/admission_notices', 'Pakistan', 'manual', TRUE)
ON CONFLICT DO NOTHING;

COMMIT;
