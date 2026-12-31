-- V116: Enum labels for private group chats (stage 1).
--
-- A label added by ALTER TYPE ... ADD VALUE cannot be used in the transaction that
-- added it, and Flyway runs each migration in its own transaction, so the labels
-- come first and V117 builds the group tables.
--
--   notification_type   GROUP_MESSAGE  a message in a group (notification level ALL)
--                       GROUP_MENTION  an @mention of you, or a reply to your message
--                       GROUP_INVITE   someone invited you to a group
--                       GROUP_ADDED    someone you follow added you straight away
--   report_target_type  CHAT_ROOM      a whole group (CHAT_MESSAGE already exists)

ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'GROUP_MESSAGE';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'GROUP_MENTION';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'GROUP_INVITE';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'GROUP_ADDED';

ALTER TYPE report_target_type ADD VALUE IF NOT EXISTS 'CHAT_ROOM';
