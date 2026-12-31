-- V117: Private group chats (stage 1, docs/design/group-chats.md §2).
--
-- A group is a chat_rooms row of room_type GROUP with no community. Membership,
-- roles and invites live in chat_room_members; who may add whom is decided by the
-- communitychat module (addMode) and re-checked on every add. Stage 2 (moderated
-- community rooms) reuses the same tables. Community rooms behave exactly as before:
-- every new rule below is scoped to room_type GROUP.

-- ---------------------------------------------------------------- chat_rooms

ALTER TABLE chat_rooms ALTER COLUMN community_id DROP NOT NULL;

ALTER TABLE chat_rooms DROP CONSTRAINT chat_rooms_room_type_check;
ALTER TABLE chat_rooms ADD CONSTRAINT chat_rooms_room_type_check
    CHECK (room_type IN ('GENERAL','ANNOUNCEMENTS','GROUP'));
-- Community rooms always belong to a community; groups never do.
ALTER TABLE chat_rooms ADD CONSTRAINT ck_chat_rooms_group_without_community
    CHECK ((room_type = 'GROUP') = (community_id IS NULL));

ALTER TABLE chat_rooms
    ADD COLUMN created_by uuid REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN members_can_add boolean NOT NULL DEFAULT true,
    ADD COLUMN admins_only_send boolean NOT NULL DEFAULT false;

ALTER TABLE chat_rooms ADD CONSTRAINT ck_chat_rooms_group_name
    CHECK (room_type <> 'GROUP' OR (char_length(name) BETWEEN 1 AND 60 AND btrim(name) <> ''));
ALTER TABLE chat_rooms ADD CONSTRAINT ck_chat_rooms_group_description
    CHECK (room_type <> 'GROUP' OR description IS NULL OR char_length(description) <= 300);

-- Daily create limit per user.
CREATE INDEX ix_chat_rooms_group_creator ON chat_rooms(created_by, created_at DESC)
    WHERE room_type = 'GROUP';

COMMENT ON COLUMN chat_rooms.created_by IS 'GROUP rooms: the member who created the group (NULL for community rooms and erased creators).';
COMMENT ON COLUMN chat_rooms.members_can_add IS 'GROUP rooms: whether members who are not admins may add people (their adds follow the same addMode rules).';
COMMENT ON COLUMN chat_rooms.admins_only_send IS 'GROUP rooms: only admins may send messages.';

-- ---------------------------------------------------------------- chat_messages

-- Structured system line {kind, actorId, targetIds[, name]}: the app renders the text, so
-- names stay current and the line can be translated.
ALTER TABLE chat_messages ADD COLUMN system_event jsonb;
ALTER TABLE chat_messages ADD CONSTRAINT ck_chat_messages_system_event
    CHECK (system_event IS NULL
        OR (message_type = 'SYSTEM' AND jsonb_typeof(system_event) = 'object' AND system_event ? 'kind'));

-- "Most recent speakers first" for the stacked group avatar.
CREATE INDEX ix_chat_messages_room_sender_seq ON chat_messages(room_id, sender_id, sequence_no DESC);
-- Per-sender send rate.
CREATE INDEX ix_chat_messages_sender_time ON chat_messages(sender_id, created_at DESC);

COMMENT ON COLUMN chat_messages.system_event IS
    'SYSTEM messages: {kind, actorId, targetIds} with kind CREATED, ADDED, JOINED, LEFT, REMOVED, RENAMED (+ name), ADMIN_GRANTED, ADMIN_REVOKED or SETTINGS_CHANGED.';

-- ---------------------------------------------------------------- chat_room_user_state

ALTER TABLE chat_room_user_state
    ADD COLUMN notification_level text NOT NULL DEFAULT 'ALL'
        CHECK (notification_level IN ('ALL','MENTIONS','OFF'));

COMMENT ON COLUMN chat_room_user_state.notification_level IS
    'ALL: push for every message from others; MENTIONS: only @mentions and replies to you; OFF: no pushes (unread counts still show).';

-- ---------------------------------------------------------------- privacy

ALTER TABLE user_privacy_settings
    ADD COLUMN allow_group_add_by_following boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN user_privacy_settings.allow_group_add_by_following IS
    'People this user follows can add them to a group straight away. Off: they get an invite instead.';

-- ---------------------------------------------------------------- members

CREATE TABLE chat_room_members (
    room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role text NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('ADMIN','MEMBER')),
    status text NOT NULL CHECK (status IN ('INVITED','ACTIVE','LEFT','REMOVED','DECLINED')),
    invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
    added_by uuid REFERENCES users(id) ON DELETE SET NULL,
    -- Messages with sequence_no <= visible_from_seq were sent before this member joined.
    visible_from_seq bigint NOT NULL DEFAULT 0 CHECK (visible_from_seq >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    invited_at timestamptz,
    joined_at timestamptz,
    left_at timestamptz,
    responded_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, user_id),
    CHECK (status <> 'ACTIVE' OR joined_at IS NOT NULL),
    CHECK (status <> 'INVITED' OR invited_at IS NOT NULL)
);
CREATE INDEX ix_chat_room_members_user ON chat_room_members(user_id, status);
-- Daily invite limit per inviter.
CREATE INDEX ix_chat_room_members_inviter ON chat_room_members(invited_by, invited_at DESC)
    WHERE invited_by IS NOT NULL;
CREATE TRIGGER trg_chat_room_members_updated_at BEFORE UPDATE ON chat_room_members
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE chat_room_members IS
    'Group membership. One row per room and user; a re-add or re-invite reuses it. ACTIVE and INVITED rows count towards the 50-person limit, which is checked under a row lock on the room.';
COMMENT ON COLUMN chat_room_members.visible_from_seq IS
    'The room''s last_message_seq when the member became ACTIVE (0 for the creator): earlier messages stay hidden from them.';

CREATE TABLE chat_group_invite_blocks (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_inviter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, blocked_inviter_id),
    CHECK (user_id <> blocked_inviter_id)
);

COMMENT ON TABLE chat_group_invite_blocks IS
    'Recorded by "Report and decline": user_id gets no more group invites from blocked_inviter_id.';

-- ---------------------------------------------------------------- triggers that assumed a community

-- V1 raised when the room had no community. A group's own system lines (joins, leaves,
-- renames) are not speech, so a chat-muted member can still leave or be promoted; its
-- members are bound by global and room-specific chat restrictions. Community rooms are
-- unchanged: their community_id is never NULL (ck_chat_rooms_group_without_community).
CREATE OR REPLACE FUNCTION enforce_chat_message_restriction()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_community uuid; v_room_type text;
BEGIN
    SELECT community_id, room_type INTO v_community, v_room_type
      FROM chat_rooms WHERE id=NEW.room_id AND is_active=true;
    IF NOT FOUND THEN RAISE EXCEPTION 'Chat room is missing or inactive' USING ERRCODE='23514'; END IF;
    IF v_room_type='GROUP' AND NEW.message_type='SYSTEM' THEN RETURN NEW; END IF;
    IF EXISTS (
        SELECT 1 FROM user_mutes m
        WHERE m.user_id=NEW.sender_id AND m.scope IN ('CHAT','ALL')
          AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now()) AND m.revoked_at IS NULL
          AND (m.room_id IS NULL OR m.room_id=NEW.room_id)
          AND (m.community_id IS NULL OR m.community_id=v_community)
    ) THEN
        RAISE EXCEPTION 'This user is currently muted or banned from the chat scope' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

-- A room-specific restriction in a group has no community moderator: like a global one, it
-- needs an explicitly authorised platform-moderation transaction. Community rooms keep the
-- V1 rule (an active moderator or admin of the room's community).
CREATE OR REPLACE FUNCTION validate_user_mute_scope()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_target_community uuid; v_actor_role community_role; v_actor_status account_status;
BEGIN
    IF NEW.room_id IS NOT NULL THEN
        SELECT community_id INTO v_target_community FROM chat_rooms WHERE id=NEW.room_id AND is_active=true;
        IF NOT FOUND THEN RAISE EXCEPTION 'Room-specific restriction requires an active chat room' USING ERRCODE='23514'; END IF;
    ELSE v_target_community:=NEW.community_id; END IF;
    IF NEW.action_type='BAN' AND NEW.scope<>'CHAT' THEN
        RAISE EXCEPTION 'BAN is only supported for chat scope in this model' USING ERRCODE='23514';
    END IF;
    IF v_target_community IS NOT NULL THEN
        SELECT role INTO v_actor_role FROM community_memberships WHERE community_id=v_target_community AND user_id=NEW.muted_by AND status='ACTIVE';
        IF v_actor_role IS NULL OR v_actor_role NOT IN ('MODERATOR','COMMUNITY_ADMIN') THEN
            RAISE EXCEPTION 'Only an active community moderator/admin may issue scoped chat restrictions' USING ERRCODE='23514';
        END IF;
    ELSIF COALESCE(current_setting('app.platform_moderator',true),'false')<>'true' THEN
        RAISE EXCEPTION 'Global restrictions require an explicitly authorised platform-moderation transaction' USING ERRCODE='23514';
    END IF;
    IF NEW.user_id=NEW.muted_by THEN RAISE EXCEPTION 'Moderators cannot mute or ban themselves through this action' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END;
$$;
