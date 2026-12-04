BEGIN;

ALTER TABLE learning_student_state
    ADD COLUMN IF NOT EXISTS first_completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS first_check_passed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS studio JSON NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS learning_student_plans (
    user_id UUID PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    goal_id VARCHAR(120),
    weekly_minutes INTEGER NOT NULL,
    weekly_target INTEGER NOT NULL,
    weeks JSON NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_learning_plan_minutes CHECK (weekly_minutes BETWEEN 15 AND 2400),
    CONSTRAINT ck_learning_plan_target CHECK (weekly_target BETWEEN 1 AND 12)
);

ALTER TABLE learning_student_plans ENABLE ROW LEVEL SECURITY;

COMMIT;
