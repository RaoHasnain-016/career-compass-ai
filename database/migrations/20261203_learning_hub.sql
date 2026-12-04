BEGIN;

CREATE TABLE IF NOT EXISTS learning_courses (
    id VARCHAR(120) PRIMARY KEY,
    source_url TEXT NOT NULL UNIQUE,
    provenance VARCHAR(20) NOT NULL,
    content JSON NOT NULL,
    publication_status VARCHAR(20) NOT NULL DEFAULT 'draft',
    verification_status VARCHAR(20) NOT NULL DEFAULT 'unverified',
    last_verified_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_learning_course_publication CHECK (publication_status IN ('draft', 'published', 'archived'))
);

CREATE INDEX IF NOT EXISTS ix_learning_courses_publication
    ON learning_courses (publication_status, published_at);
CREATE INDEX IF NOT EXISTS ix_learning_courses_verification
    ON learning_courses (provenance, last_verified_at);

CREATE TABLE IF NOT EXISTS learning_student_state (
    user_id UUID REFERENCES users(user_id) ON DELETE CASCADE,
    course_id VARCHAR(120) REFERENCES learning_courses(id) ON DELETE CASCADE,
    saved BOOLEAN NOT NULL DEFAULT FALSE,
    dismissed BOOLEAN NOT NULL DEFAULT FALSE,
    completed_lesson_ids JSON NOT NULL DEFAULT '[]',
    activity_days JSON NOT NULL DEFAULT '[]',
    last_lesson_id VARCHAR(120),
    last_accessed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, course_id)
);

-- Upgrade existing learning tables that predate activity-day tracking.
ALTER TABLE learning_student_state
    ADD COLUMN IF NOT EXISTS activity_days JSON NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS ix_learning_student_state_course
    ON learning_student_state (course_id);

ALTER TABLE learning_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_student_state ENABLE ROW LEVEL SECURITY;

COMMIT;
