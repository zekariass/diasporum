package com.diasporum.backend.communitychat.internal.infrastructure.persistence;

import com.diasporum.backend.communitychat.internal.domain.GroupModels.InsertedMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.InviteRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberState;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MessageRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.NotificationLevel;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Role;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.RoomRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SummaryRow;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Group chat persistence over {@code chat_rooms} (room_type GROUP), {@code chat_room_members},
 * {@code chat_messages}, {@code chat_message_mentions}, {@code chat_room_user_state} and
 * {@code chat_group_invite_blocks}, plus the realtime outbox rows those changes publish.
 * Every room query here is scoped to GROUP rooms.
 */
@Repository
public class GroupRepository {

    private static final String ROOM_COLUMNS = "id,name,description,created_by,members_can_add,"
            + "admins_only_send,last_message_seq,created_at,is_active";

    private static final String MEMBER_COLUMNS = "room_id,user_id,role,status,invited_by,added_by,"
            + "visible_from_seq,invited_at,joined_at,responded_at";

    private static final String MESSAGE_COLUMNS = "id,room_id,sender_id,client_message_id,"
            + "sequence_no,body,message_type,reply_to_message_id,system_event::text AS system_event,"
            + "created_at,deleted_at";

    private static final String INSERT_ROOM = "INSERT INTO chat_rooms(room_type,community_id,name,"
            + "description,created_by,members_can_add,admins_only_send)"
            + " VALUES('GROUP',NULL,?,?,?,?,?) RETURNING id";

    private static final String LOCK_ROOM = "SELECT " + ROOM_COLUMNS + " FROM chat_rooms"
            + " WHERE id=? AND room_type='GROUP' AND is_active FOR UPDATE";

    private static final String ROOM = "SELECT " + ROOM_COLUMNS + " FROM chat_rooms"
            + " WHERE id=? AND room_type='GROUP'";

    private static final String LAST_SEQ = "SELECT last_message_seq FROM chat_rooms WHERE id=?";

    private static final String CREATED_SINCE = "SELECT count(*) FROM chat_rooms"
            + " WHERE room_type='GROUP' AND created_by=? AND created_at > now() - interval '1 day'";

    private static final String MEMBER = "SELECT " + MEMBER_COLUMNS
            + " FROM chat_room_members WHERE room_id=? AND user_id=?";

    private static final String MEMBERS_IN = "SELECT " + MEMBER_COLUMNS
            + " FROM chat_room_members WHERE room_id=? AND status = ANY(?)";

    private static final String MEMBERS_OF = "SELECT " + MEMBER_COLUMNS
            + " FROM chat_room_members WHERE room_id=? AND user_id = ANY(?)";

    private static final String SEATS = "SELECT count(*) FROM chat_room_members"
            + " WHERE room_id=? AND status IN ('ACTIVE','INVITED')";

    private static final String ACTIVE_GROUPS = "SELECT count(*) FROM chat_room_members m"
            + " JOIN chat_rooms r ON r.id=m.room_id AND r.room_type='GROUP' AND r.is_active"
            + " WHERE m.user_id=? AND m.status='ACTIVE'";

    private static final String ACTIVE_GROUPS_OF = "SELECT m.user_id, count(*) FROM chat_room_members m"
            + " JOIN chat_rooms r ON r.id=m.room_id AND r.room_type='GROUP' AND r.is_active"
            + " WHERE m.user_id = ANY(?) AND m.status='ACTIVE' GROUP BY m.user_id";

    private static final String INVITES_SINCE = "SELECT count(*) FROM chat_room_members"
            + " WHERE invited_by=? AND invited_at > now() - interval '1 day'";

    private static final String UPSERT_ACTIVE = "INSERT INTO chat_room_members(room_id,user_id,role,"
            + "status,invited_by,added_by,visible_from_seq,joined_at)"
            + " VALUES(?,?,?,'ACTIVE',?,?,?,now())"
            + " ON CONFLICT (room_id,user_id) DO UPDATE SET role=EXCLUDED.role,status='ACTIVE',"
            + "invited_by=EXCLUDED.invited_by,added_by=EXCLUDED.added_by,"
            + "visible_from_seq=EXCLUDED.visible_from_seq,joined_at=now(),left_at=NULL,"
            + "responded_at=NULL";

    private static final String UPSERT_INVITED = "INSERT INTO chat_room_members(room_id,user_id,role,"
            + "status,invited_by,added_by,visible_from_seq,invited_at)"
            + " VALUES(?,?,'MEMBER','INVITED',?,NULL,0,now())"
            + " ON CONFLICT (room_id,user_id) DO UPDATE SET role='MEMBER',status='INVITED',"
            + "invited_by=EXCLUDED.invited_by,added_by=NULL,visible_from_seq=0,invited_at=now(),"
            + "joined_at=NULL,left_at=NULL,responded_at=NULL";

    private static final String ACCEPT = "UPDATE chat_room_members SET status='ACTIVE',"
            + "visible_from_seq=?,joined_at=now(),responded_at=now()"
            + " WHERE room_id=? AND user_id=? AND status='INVITED'";

    private static final String DECLINE = "UPDATE chat_room_members SET status='DECLINED',"
            + "responded_at=now() WHERE room_id=? AND user_id=? AND status='INVITED'";

    private static final String END_MEMBERSHIP = "UPDATE chat_room_members SET status=?,left_at=now()"
            + " WHERE room_id=? AND user_id=? AND status IN ('ACTIVE','INVITED')";

    private static final String SET_ROLE = "UPDATE chat_room_members SET role=?"
            + " WHERE room_id=? AND user_id=? AND status='ACTIVE'";

    private static final String LONGEST_STANDING = "SELECT user_id FROM chat_room_members"
            + " WHERE room_id=? AND status='ACTIVE' ORDER BY joined_at, user_id LIMIT 1";

    private static final String CANCEL_PENDING = "UPDATE chat_room_members SET status='REMOVED',"
            + "left_at=now() WHERE room_id=? AND status='INVITED' RETURNING user_id";

    private static final String RECENTLY_DECLINED = "SELECT user_id FROM chat_room_members"
            + " WHERE room_id=? AND user_id = ANY(?) AND status='DECLINED'"
            + " AND responded_at > now() - make_interval(days => ?)";

    private static final String INVITE_BLOCKERS = "SELECT user_id FROM chat_group_invite_blocks"
            + " WHERE blocked_inviter_id=? AND user_id = ANY(?)";

    private static final String BLOCK_INVITER = "INSERT INTO chat_group_invite_blocks(user_id,"
            + "blocked_inviter_id) VALUES(?,?) ON CONFLICT DO NOTHING";

    private static final String UPSERT_STATE_ON_JOIN = "INSERT INTO chat_room_user_state(room_id,"
            + "user_id,last_read_seq,joined_at) VALUES(?,?,?,now())"
            + " ON CONFLICT (room_id,user_id) DO UPDATE SET last_read_seq="
            + "GREATEST(chat_room_user_state.last_read_seq,EXCLUDED.last_read_seq),joined_at=now()";

    private static final String ADVANCE_CURSOR = "INSERT INTO chat_room_user_state(room_id,user_id,"
            + "last_read_seq) VALUES(?,?,?)"
            + " ON CONFLICT (room_id,user_id) DO UPDATE SET last_read_seq=EXCLUDED.last_read_seq"
            + " WHERE chat_room_user_state.last_read_seq < EXCLUDED.last_read_seq";

    private static final String SET_LEVEL = "INSERT INTO chat_room_user_state(room_id,user_id,"
            + "notification_level) VALUES(?,?,?)"
            + " ON CONFLICT (room_id,user_id) DO UPDATE SET notification_level=EXCLUDED.notification_level";

    private static final String STATE = "SELECT user_id,last_read_seq,notification_level"
            + " FROM chat_room_user_state WHERE room_id=? AND user_id = ANY(?)";

    private static final String INSERT_MESSAGE = "INSERT INTO chat_messages(room_id,sender_id,"
            + "client_message_id,body,message_type,reply_to_message_id,system_event)"
            + " VALUES(?,?,?,?,?,?,?::jsonb) RETURNING id,sequence_no,created_at";

    private static final String MESSAGE = "SELECT " + MESSAGE_COLUMNS
            + " FROM chat_messages WHERE room_id=? AND id=?";

    private static final String MESSAGE_BY_ID = "SELECT " + MESSAGE_COLUMNS
            + " FROM chat_messages WHERE id=?";

    private static final String MESSAGES_BY_ID = "SELECT " + MESSAGE_COLUMNS
            + " FROM chat_messages WHERE id = ANY(?)";

    private static final String MESSAGE_BY_CLIENT_ID = "SELECT " + MESSAGE_COLUMNS
            + " FROM chat_messages WHERE sender_id=? AND client_message_id=?";

    private static final String PAGE = "SELECT " + MESSAGE_COLUMNS + " FROM chat_messages"
            + " WHERE room_id=? AND sequence_no > ? AND (?::bigint IS NULL OR sequence_no < ?)"
            + " ORDER BY sequence_no DESC LIMIT ?";

    private static final String SENT_SINCE = "SELECT count(*) FROM chat_messages m"
            + " JOIN chat_rooms r ON r.id=m.room_id AND r.room_type='GROUP'"
            + " WHERE m.sender_id=? AND m.message_type='TEXT' AND m.created_at > now() - interval '1 minute'";

    private static final String INSERT_MENTION = "INSERT INTO chat_message_mentions(message_id,"
            + "mentioned_user_id) VALUES(?,?) ON CONFLICT DO NOTHING";

    private static final String MENTIONS = "SELECT message_id,mentioned_user_id"
            + " FROM chat_message_mentions WHERE message_id = ANY(?) ORDER BY created_at, mentioned_user_id";

    private static final String SOFT_DELETE = "UPDATE chat_messages SET deleted_at=now()"
            + " WHERE id=? AND deleted_at IS NULL";

    private static final String OUTBOX = "INSERT INTO outbox_events(aggregate_type,aggregate_id,"
            + "event_type,destination,destination_key,payload,event_dedupe_key)"
            + " VALUES(?,?,?,'REALTIME',?,?::jsonb,?) ON CONFLICT (event_dedupe_key) DO NOTHING";

    private static final String SUMMARIES = "SELECT r.id,r.name,r.members_can_add,r.admins_only_send,"
            + " m.role,m.joined_at,COALESCE(s.notification_level,'ALL') AS notification_level,"
            + " (SELECT count(*) FROM chat_room_members x WHERE x.room_id=r.id AND x.status='ACTIVE')"
            + "   AS member_count,"
            + " (SELECT count(*) FROM chat_messages cm WHERE cm.room_id=r.id"
            + "   AND cm.sequence_no > GREATEST(m.visible_from_seq,COALESCE(s.last_read_seq,0))"
            + "   AND cm.sender_id<>m.user_id AND cm.message_type<>'SYSTEM' AND cm.deleted_at IS NULL)"
            + "   AS unread_count,"
            + " (SELECT count(*) FROM chat_messages cm JOIN chat_message_mentions mm"
            + "   ON mm.message_id=cm.id AND mm.mentioned_user_id=m.user_id WHERE cm.room_id=r.id"
            + "   AND cm.sequence_no > GREATEST(m.visible_from_seq,COALESCE(s.last_read_seq,0))"
            + "   AND cm.deleted_at IS NULL) AS unread_mention_count,"
            + " lm.id AS lm_id,lm.sender_id AS lm_sender_id,lm.client_message_id AS lm_client_id,"
            + " lm.sequence_no AS lm_seq,lm.body AS lm_body,lm.message_type AS lm_type,"
            + " lm.reply_to_message_id AS lm_reply_to,lm.system_event::text AS lm_system_event,"
            + " lm.created_at AS lm_created_at,lm.deleted_at AS lm_deleted_at,"
            + " ARRAY(SELECT x.user_id FROM chat_room_members x"
            + "   LEFT JOIN LATERAL (SELECT max(cm.sequence_no) AS seq FROM chat_messages cm"
            + "     WHERE cm.room_id=r.id AND cm.sender_id=x.user_id AND cm.message_type='TEXT') sp ON true"
            + "   WHERE x.room_id=r.id AND x.status='ACTIVE' AND x.user_id<>m.user_id"
            + "   ORDER BY sp.seq DESC NULLS LAST, x.joined_at, x.user_id LIMIT 2) AS avatar_ids"
            + " FROM chat_room_members m"
            + " JOIN chat_rooms r ON r.id=m.room_id AND r.room_type='GROUP' AND r.is_active"
            + " LEFT JOIN chat_room_user_state s ON s.room_id=m.room_id AND s.user_id=m.user_id"
            + " LEFT JOIN LATERAL (SELECT * FROM chat_messages cm WHERE cm.room_id=r.id"
            + "   AND cm.sequence_no > m.visible_from_seq ORDER BY cm.sequence_no DESC LIMIT 1) lm ON true"
            + " WHERE m.user_id=? AND m.status='ACTIVE'"
            + " ORDER BY COALESCE(lm.created_at,m.joined_at) DESC, r.id LIMIT ?";

    private static final String INVITES = "SELECT m.room_id,r.name,r.description,m.invited_by,"
            + "m.invited_at,(SELECT count(*) FROM chat_room_members x WHERE x.room_id=m.room_id"
            + " AND x.status='ACTIVE') AS member_count"
            + " FROM chat_room_members m"
            + " JOIN chat_rooms r ON r.id=m.room_id AND r.room_type='GROUP' AND r.is_active"
            + " WHERE m.user_id=? AND m.status='INVITED' ORDER BY m.invited_at DESC, m.room_id";

    private static final String AUDIENCE = "SELECT m.user_id FROM chat_room_members m"
            + " JOIN chat_rooms r ON r.id=m.room_id AND r.room_type='GROUP' AND r.is_active"
            + " WHERE m.room_id=? AND m.status='ACTIVE' AND (?::bigint IS NULL OR m.visible_from_seq < ?)";

    private static final String MEMBERSHIPS_OF = "SELECT " + MEMBER_COLUMNS + " FROM chat_room_members"
            + " WHERE user_id=? AND status IN ('ACTIVE','INVITED')";

    private static final String GROUP_ADD_BY_FOLLOWING = "SELECT user_id FROM user_privacy_settings"
            + " WHERE user_id = ANY(?) AND NOT allow_group_add_by_following";

    private final JdbcTemplate jdbc;

    public GroupRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // =================== rooms ===================

    public UUID insertRoom(String name, String description, UUID createdBy, boolean membersCanAdd,
            boolean adminsOnlySend) {
        return jdbc.queryForObject(INSERT_ROOM, UUID.class, name, description, createdBy,
                membersCanAdd, adminsOnlySend);
    }

    /** The active group, row-locked for the rest of the transaction (seat counts, roles). */
    public Optional<RoomRow> lockRoom(UUID roomId) {
        return jdbc.query(LOCK_ROOM, GroupRepository::room, roomId).stream().findFirst();
    }

    /** The group, active or not. */
    public Optional<RoomRow> room(UUID roomId) {
        return jdbc.query(ROOM, GroupRepository::room, roomId).stream().findFirst();
    }

    public long lastMessageSeq(UUID roomId) {
        Long seq = jdbc.queryForObject(LAST_SEQ, Long.class, roomId);
        return seq == null ? 0 : seq;
    }

    public void updateRoom(UUID roomId, String name, String description, boolean membersCanAdd,
            boolean adminsOnlySend) {
        jdbc.update("UPDATE chat_rooms SET name=?,description=?,members_can_add=?,admins_only_send=?"
                + " WHERE id=? AND room_type='GROUP'", name, description, membersCanAdd,
                adminsOnlySend, roomId);
    }

    /** Deactivates the room; true when it was active. */
    public boolean deactivateRoom(UUID roomId) {
        return jdbc.update("UPDATE chat_rooms SET is_active=false WHERE id=? AND room_type='GROUP'"
                + " AND is_active", roomId) > 0;
    }

    public int groupsCreatedToday(UUID userId) {
        return count(CREATED_SINCE, userId);
    }

    // =================== members ===================

    public Optional<MemberRow> member(UUID roomId, UUID userId) {
        return jdbc.query(MEMBER, GroupRepository::member, roomId, userId).stream().findFirst();
    }

    public List<MemberRow> members(UUID roomId, Status... statuses) {
        String[] names = Arrays.stream(statuses).map(Enum::name).toArray(String[]::new);
        return jdbc.query(MEMBERS_IN, GroupRepository::member, roomId, names);
    }

    public Map<UUID, MemberRow> membersOf(UUID roomId, Collection<UUID> userIds) {
        Map<UUID, MemberRow> out = new HashMap<>();
        if (roomId == null || userIds.isEmpty()) {
            return out;
        }
        for (MemberRow m : jdbc.query(MEMBERS_OF, GroupRepository::member, roomId, uuids(userIds))) {
            out.put(m.userId(), m);
        }
        return out;
    }

    /** ACTIVE and INVITED rows: the people who hold one of the room's 50 seats. */
    public int seatsTaken(UUID roomId) {
        return count(SEATS, roomId);
    }

    public int activeGroupCount(UUID userId) {
        return count(ACTIVE_GROUPS, userId);
    }

    public Map<UUID, Integer> activeGroupCounts(Collection<UUID> userIds) {
        Map<UUID, Integer> out = new HashMap<>();
        if (userIds.isEmpty()) {
            return out;
        }
        jdbc.query(ACTIVE_GROUPS_OF, rs -> {
            out.put(rs.getObject(1, UUID.class), rs.getInt(2));
        }, (Object) uuids(userIds));
        return out;
    }

    public int invitesSentToday(UUID inviter) {
        return count(INVITES_SINCE, inviter);
    }

    public void upsertActive(UUID roomId, UUID userId, Role role, UUID invitedBy, UUID addedBy,
            long visibleFromSeq) {
        jdbc.update(UPSERT_ACTIVE, roomId, userId, role.name(), invitedBy, addedBy, visibleFromSeq);
    }

    public void upsertInvited(UUID roomId, UUID userId, UUID invitedBy) {
        jdbc.update(UPSERT_INVITED, roomId, userId, invitedBy);
    }

    public boolean accept(UUID roomId, UUID userId, long visibleFromSeq) {
        return jdbc.update(ACCEPT, visibleFromSeq, roomId, userId) > 0;
    }

    public boolean decline(UUID roomId, UUID userId) {
        return jdbc.update(DECLINE, roomId, userId) > 0;
    }

    /** Ends an ACTIVE or INVITED membership as LEFT or REMOVED. */
    public boolean endMembership(UUID roomId, UUID userId, Status status) {
        return jdbc.update(END_MEMBERSHIP, status.name(), roomId, userId) > 0;
    }

    public void setRole(UUID roomId, UUID userId, Role role) {
        jdbc.update(SET_ROLE, role.name(), roomId, userId);
    }

    public Optional<UUID> longestStandingActive(UUID roomId) {
        return jdbc.queryForList(LONGEST_STANDING, UUID.class, roomId).stream().findFirst();
    }

    /** Withdraws every pending invite of the room; returns the invitees. */
    public List<UUID> cancelPendingInvites(UUID roomId) {
        return jdbc.queryForList(CANCEL_PENDING, UUID.class, roomId);
    }

    public Set<UUID> declinedRecently(UUID roomId, Collection<UUID> userIds, int days) {
        if (roomId == null || userIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList(RECENTLY_DECLINED, UUID.class, roomId,
                uuids(userIds), days));
    }

    /** Of {@code userIds}, those who blocked invites from {@code inviter}. */
    public Set<UUID> blockingInvitesFrom(UUID inviter, Collection<UUID> userIds) {
        if (userIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList(INVITE_BLOCKERS, UUID.class, inviter,
                uuids(userIds)));
    }

    public void blockInvitesFrom(UUID userId, UUID inviter) {
        jdbc.update(BLOCK_INVITER, userId, inviter);
    }

    public void forgetInviteBlocksOf(UUID userId) {
        jdbc.update("DELETE FROM chat_group_invite_blocks WHERE user_id=?", userId);
    }

    /** Of {@code userIds}, those who turned "people I follow can add me" off. */
    public Set<UUID> refusingDirectAdds(Collection<UUID> userIds) {
        if (userIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList(GROUP_ADD_BY_FOLLOWING, UUID.class,
                (Object) uuids(userIds)));
    }

    public List<MemberRow> openMembershipsOf(UUID userId) {
        return jdbc.query(MEMBERSHIPS_OF, GroupRepository::member, userId);
    }

    /** Current ACTIVE members of an active group whose history includes {@code sequenceNo}. */
    public Set<UUID> audience(UUID roomId, Long sequenceNo) {
        return new HashSet<>(jdbc.queryForList(AUDIENCE, UUID.class, roomId, sequenceNo, sequenceNo));
    }

    // =================== read state ===================

    /** Starts (or resumes) a member's cursor at {@code seq} when they become ACTIVE. */
    public void startCursor(UUID roomId, UUID userId, long seq) {
        jdbc.update(UPSERT_STATE_ON_JOIN, roomId, userId, seq);
    }

    /** Moves the cursor forward only; true when it moved. */
    public boolean advanceCursor(UUID roomId, UUID userId, long seq) {
        return jdbc.update(ADVANCE_CURSOR, roomId, userId, seq) > 0;
    }

    public void setNotificationLevel(UUID roomId, UUID userId, NotificationLevel level) {
        jdbc.update(SET_LEVEL, roomId, userId, level.name());
    }

    public Map<UUID, MemberState> states(UUID roomId, Collection<UUID> userIds) {
        Map<UUID, MemberState> out = new HashMap<>();
        if (userIds.isEmpty()) {
            return out;
        }
        jdbc.query(STATE, rs -> {
            UUID user = rs.getObject(1, UUID.class);
            out.put(user, new MemberState(user, rs.getLong(2),
                    NotificationLevel.valueOf(rs.getString(3))));
        }, roomId, uuids(userIds));
        return out;
    }

    // =================== messages ===================

    public InsertedMessage insertMessage(UUID roomId, UUID senderId, String clientMessageId,
            String body, String type, UUID replyTo, String systemEventJson) {
        return jdbc.queryForObject(INSERT_MESSAGE, (rs, i) -> new InsertedMessage(
                rs.getObject("id", UUID.class), rs.getLong("sequence_no"),
                rs.getTimestamp("created_at").toInstant()),
                roomId, senderId, clientMessageId, body, type, replyTo, systemEventJson);
    }

    public Optional<MessageRow> message(UUID roomId, UUID messageId) {
        return jdbc.query(MESSAGE, GroupRepository::message, roomId, messageId).stream().findFirst();
    }

    public Optional<MessageRow> message(UUID messageId) {
        return jdbc.query(MESSAGE_BY_ID, GroupRepository::message, messageId).stream().findFirst();
    }

    public Map<UUID, MessageRow> messages(Collection<UUID> ids) {
        Map<UUID, MessageRow> out = new HashMap<>();
        if (ids.isEmpty()) {
            return out;
        }
        for (MessageRow m : jdbc.query(MESSAGES_BY_ID, GroupRepository::message,
                (Object) uuids(ids))) {
            out.put(m.id(), m);
        }
        return out;
    }

    public Optional<MessageRow> messageByClientId(UUID senderId, String clientMessageId) {
        return jdbc.query(MESSAGE_BY_CLIENT_ID, GroupRepository::message, senderId, clientMessageId)
                .stream().findFirst();
    }

    /** Newest first: messages after {@code visibleFromSeq} and before {@code beforeSeq}. */
    public List<MessageRow> page(UUID roomId, long visibleFromSeq, Long beforeSeq, int limit) {
        return jdbc.query(PAGE, GroupRepository::message, roomId, visibleFromSeq, beforeSeq,
                beforeSeq, limit);
    }

    public int textMessagesSentLastMinute(UUID senderId) {
        return count(SENT_SINCE, senderId);
    }

    public void insertMention(UUID messageId, UUID userId) {
        jdbc.update(INSERT_MENTION, messageId, userId);
    }

    public Map<UUID, List<UUID>> mentions(Collection<UUID> messageIds) {
        Map<UUID, List<UUID>> out = new HashMap<>();
        if (messageIds.isEmpty()) {
            return out;
        }
        jdbc.query(MENTIONS, rs -> {
            out.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
                    .add(rs.getObject(2, UUID.class));
        }, (Object) uuids(messageIds));
        return out;
    }

    public boolean softDelete(UUID messageId) {
        return jdbc.update(SOFT_DELETE, messageId) > 0;
    }

    /** Soft-deletes every text message of {@code senderId} in groups. */
    public void softDeleteAllBy(UUID senderId) {
        jdbc.update("UPDATE chat_messages m SET deleted_at=now() FROM chat_rooms r"
                + " WHERE r.id=m.room_id AND r.room_type='GROUP' AND m.sender_id=?"
                + " AND m.message_type='TEXT' AND m.deleted_at IS NULL", senderId);
    }

    /** Takes a message down for moderation; returns its sender when it was still up. */
    public Optional<UUID> removeMessage(UUID messageId) {
        return jdbc.queryForList("UPDATE chat_messages SET status='REMOVED',"
                + "deleted_at=COALESCE(deleted_at,now()) WHERE id=? AND status<>'REMOVED'"
                + " RETURNING sender_id", UUID.class, messageId).stream().findFirst();
    }

    // =================== lists ===================

    public List<SummaryRow> summaries(UUID userId, int limit) {
        return jdbc.query(SUMMARIES, (rs, i) -> {
            UUID lastId = rs.getObject("lm_id", UUID.class);
            MessageRow last = lastId == null ? null : new MessageRow(lastId,
                    rs.getObject("id", UUID.class), rs.getObject("lm_sender_id", UUID.class),
                    rs.getString("lm_client_id"), rs.getLong("lm_seq"), rs.getString("lm_body"),
                    rs.getString("lm_type"), rs.getObject("lm_reply_to", UUID.class),
                    rs.getString("lm_system_event"), ts(rs, "lm_created_at"),
                    ts(rs, "lm_deleted_at"));
            return new SummaryRow(rs.getObject("id", UUID.class), rs.getString("name"),
                    rs.getBoolean("members_can_add"), rs.getBoolean("admins_only_send"),
                    Role.valueOf(rs.getString("role")),
                    NotificationLevel.valueOf(rs.getString("notification_level")),
                    ts(rs, "joined_at"), rs.getInt("member_count"), rs.getLong("unread_count"),
                    rs.getLong("unread_mention_count"), last, uuidArray(rs.getArray("avatar_ids")));
        }, userId, limit);
    }

    public List<InviteRow> invites(UUID userId) {
        return jdbc.query(INVITES, (rs, i) -> new InviteRow(rs.getObject("room_id", UUID.class),
                rs.getString("name"), rs.getString("description"),
                rs.getObject("invited_by", UUID.class), ts(rs, "invited_at"),
                rs.getInt("member_count")), userId);
    }

    // =================== outbox ===================

    /**
     * A realtime outbox row (destination REALTIME): {@code CHAT_ROOM} aggregates fan out to
     * the room's active members when sent, {@code USER} aggregates go to that user.
     */
    public void enqueue(String aggregateType, UUID aggregateId, String eventType,
            String destinationKey, String payloadJson, String dedupeKey) {
        jdbc.update(OUTBOX, aggregateType, aggregateId, eventType, destinationKey, payloadJson,
                dedupeKey);
    }

    // =================== mapping ===================

    private int count(String sql, Object... args) {
        Integer n = jdbc.queryForObject(sql, Integer.class, args);
        return n == null ? 0 : n;
    }

    private static UUID[] uuids(Collection<UUID> ids) {
        return ids.stream().distinct().toArray(UUID[]::new);
    }

    private static List<UUID> uuidArray(Array array) throws SQLException {
        if (array == null) {
            return List.of();
        }
        Object[] values = (Object[]) array.getArray();
        List<UUID> out = new ArrayList<>(values.length);
        for (Object v : values) {
            out.add(v instanceof UUID u ? u : UUID.fromString(String.valueOf(v)));
        }
        return out;
    }

    private static Instant ts(ResultSet rs, String column) throws SQLException {
        Timestamp t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }

    private static RoomRow room(ResultSet rs, int i) throws SQLException {
        return new RoomRow(rs.getObject("id", UUID.class), rs.getString("name"),
                rs.getString("description"), rs.getObject("created_by", UUID.class),
                rs.getBoolean("members_can_add"), rs.getBoolean("admins_only_send"),
                rs.getLong("last_message_seq"), ts(rs, "created_at"), rs.getBoolean("is_active"));
    }

    private static MemberRow member(ResultSet rs, int i) throws SQLException {
        return new MemberRow(rs.getObject("room_id", UUID.class), rs.getObject("user_id", UUID.class),
                Role.valueOf(rs.getString("role")), Status.valueOf(rs.getString("status")),
                rs.getObject("invited_by", UUID.class), rs.getObject("added_by", UUID.class),
                rs.getLong("visible_from_seq"), ts(rs, "invited_at"), ts(rs, "joined_at"),
                ts(rs, "responded_at"));
    }

    private static MessageRow message(ResultSet rs, int i) throws SQLException {
        return new MessageRow(rs.getObject("id", UUID.class), rs.getObject("room_id", UUID.class),
                rs.getObject("sender_id", UUID.class), rs.getString("client_message_id"),
                rs.getLong("sequence_no"), rs.getString("body"), rs.getString("message_type"),
                rs.getObject("reply_to_message_id", UUID.class), rs.getString("system_event"),
                ts(rs, "created_at"), ts(rs, "deleted_at"));
    }
}
