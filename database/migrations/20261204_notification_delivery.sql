BEGIN;

ALTER TABLE student_update_preferences
    ADD COLUMN IF NOT EXISTS email_enabled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS email_target_hash VARCHAR(64);

CREATE TABLE IF NOT EXISTS notification_events (
    user_id UUID NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    event_key VARCHAR(120) NOT NULL,
    event_type VARCHAR(48) NOT NULL,
    payload JSON NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, event_key)
);
CREATE INDEX IF NOT EXISTS ix_notification_events_user_occurred ON notification_events (user_id, occurred_at);

CREATE TABLE IF NOT EXISTS notification_deliveries (
    delivery_id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    event_key VARCHAR(120) NOT NULL,
    channel VARCHAR(16) NOT NULL,
    status VARCHAR(24) NOT NULL,
    target_hash VARCHAR(64),
    attempt_count INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ,
    last_attempt_at TIMESTAMPTZ,
    lease_token UUID,
    provider_id VARCHAR(160),
    provider_status VARCHAR(80),
    delivered_at TIMESTAMPTZ,
    manual_retry_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_notification_delivery_channel CHECK (channel IN ('in_app','email','push')),
    CONSTRAINT ck_notification_delivery_status CHECK (
        status IN ('queued','processing','retry_scheduled','sent','delivered','permanently_failed','cancelled')
    ),
    FOREIGN KEY (user_id, event_key) REFERENCES notification_events (user_id, event_key) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_notification_delivery_channel ON notification_deliveries (user_id, event_key, channel);
CREATE INDEX IF NOT EXISTS ix_notification_delivery_ready ON notification_deliveries (status, next_attempt_at);
CREATE UNIQUE INDEX IF NOT EXISTS ix_notification_delivery_provider_id ON notification_deliveries (provider_id);
CREATE INDEX IF NOT EXISTS ix_notification_delivery_created ON notification_deliveries (created_at, delivery_id);

CREATE TABLE IF NOT EXISTS notification_delivery_attempts (
    delivery_id UUID NOT NULL REFERENCES notification_deliveries (delivery_id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    result VARCHAR(24),
    provider_status VARCHAR(80),
    PRIMARY KEY (delivery_id, number)
);

CREATE TABLE IF NOT EXISTS notification_push_subscriptions (
    user_id UUID PRIMARY KEY REFERENCES users (user_id) ON DELETE CASCADE,
    endpoint_hash VARCHAR(64) NOT NULL,
    subscription JSON NOT NULL,
    enabled_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_notification_push_endpoint ON notification_push_subscriptions (endpoint_hash);

CREATE TABLE IF NOT EXISTS notification_scan_cursor (
    id INTEGER PRIMARY KEY DEFAULT 1 CONSTRAINT ck_notification_single_scan_cursor CHECK (id = 1),
    after_user_id UUID
);

ALTER TABLE notification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_scan_cursor ENABLE ROW LEVEL SECURITY;

COMMIT;
