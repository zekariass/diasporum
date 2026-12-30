-- Expo push delivery: indexes for the receipt poller, stuck-send recovery and
-- the retention jobs. The tables themselves exist since V1 (section 14).

-- Sent tickets whose receipt has not been read yet, oldest first.
CREATE INDEX IF NOT EXISTS ix_notification_deliveries_receipt_due
    ON notification_deliveries(sent_at)
    WHERE status = 'SENT' AND receipt_checked_at IS NULL;

-- Rows claimed by a worker that died before recording the outcome.
CREATE INDEX IF NOT EXISTS ix_notification_deliveries_sending
    ON notification_deliveries(last_attempt_at)
    WHERE status = 'SENDING';

-- Delivery ledger retention (rows are kept for a bounded window only).
CREATE INDEX IF NOT EXISTS ix_notification_deliveries_created
    ON notification_deliveries(created_at);

-- Push work enqueued by trg_enqueue_notification_push_work: fan-out claim and
-- retention both read it by age.
CREATE INDEX IF NOT EXISTS ix_outbox_push_created
    ON outbox_events(created_at)
    WHERE destination = 'PUSH';

-- Retention of long-invalidated device tokens.
CREATE INDEX IF NOT EXISTS ix_device_tokens_invalidated
    ON device_tokens(invalidated_at)
    WHERE NOT is_active;
