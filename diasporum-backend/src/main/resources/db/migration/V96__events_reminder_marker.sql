-- Reminder bookkeeping for the event reminder worker.
--
-- The worker used to look at every event inside the reminder window on every run and try to re-send
-- (and re-insert) each reminder, relying on the notification dedupe key to swallow the repeats.
-- reminder_sent_for records the start instant the reminders were sent for: an event is due only while it
-- differs from starts_at, so a sent event is skipped by the scan and a rescheduled one is reminded again.
ALTER TABLE events
    ADD COLUMN IF NOT EXISTS reminder_sent_for timestamptz;

-- Events already inside the window when this ships have had their reminders sent by the old worker.
UPDATE events
   SET reminder_sent_for = starts_at
 WHERE status = 'PUBLISHED' AND cancelled_at IS NULL
   AND starts_at > now() AND starts_at <= now() + interval '24 hours';

CREATE INDEX IF NOT EXISTS ix_events_reminder_due
    ON events (starts_at)
    WHERE status = 'PUBLISHED' AND cancelled_at IS NULL;
