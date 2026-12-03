-- V52: Record who caused a social notification.
--
-- Follow, comment, reaction and direct-message notifications are caused by
-- another user. Without that user on the row, the inbox could keep showing
-- (and realtime could keep announcing) notifications from someone the
-- recipient has since blocked — or who has blocked them. actor_user_id lets
-- the inbox and the realtime dispatcher drop a blocked pair's notifications in
-- either direction without disclosing which side blocked. System notifications
-- (billing, moderation, marketplace, ...) keep it NULL.
ALTER TABLE notifications
    ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES users(id) ON DELETE CASCADE;

COMMENT ON COLUMN notifications.actor_user_id IS
    'User whose action caused the notification (NULL for system notifications). Used to hide notifications across a block in either direction.';
