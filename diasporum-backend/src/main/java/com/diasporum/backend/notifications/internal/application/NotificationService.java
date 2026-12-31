package com.diasporum.backend.notifications.internal.application;

import com.diasporum.backend.notifications.NotificationsApi;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Durable notification writer; the PUSH outbox work its insert trigger enqueues drives push delivery. */
@Service
public class NotificationService implements NotificationsApi {

    /** Schema CHECKs: title &lt;= 180, body &lt;= 1500 characters. */
    private static final int MAX_TITLE = 180;
    private static final int MAX_BODY = 1500;

    private final JdbcTemplate jdbc;
    private final DeviceTokenService devices;

    public NotificationService(JdbcTemplate jdbc, DeviceTokenService devices) {
        this.jdbc = jdbc;
        this.devices = devices;
    }

    @Override
    @Transactional
    public void create(NotificationCommand command) {
        notify(command.recipientUserId(), command.type(), command.title(), command.body(),
                command.targetType(), command.targetId(), command.dedupeKey());
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRED)
    public void notify(UUID recipientUserId, String type, String title,
            String body, String targetType, UUID targetId, String dedupeKey) {
        if (type.startsWith("MATCHMAKING_") && !matchmakingAllowed(recipientUserId, type, targetId)) {
            return;
        }
        insert(null, recipientUserId, type, title, body, targetType, targetId, dedupeKey);
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRED)
    public void notifyMatchmakingLike(UUID recipientUserId, UUID likerUserId, UUID likerHandle,
            String title, String body, String dedupeKey) {
        if (!matchmakingAllowed(recipientUserId, "MATCHMAKING_LIKE", likerUserId)) {
            return;
        }
        insert(null, recipientUserId, "MATCHMAKING_LIKE", title, body, "MATCHMAKING_PROFILE",
                likerHandle, dedupeKey);
    }

    /** Dating notification gate; {@code subjectId} is the match id, or the other member's user id. */
    private boolean matchmakingAllowed(UUID recipientUserId, String type, UUID targetId) {
        boolean allowed = Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT matchmaking_account_is_adult(?) AND NOT EXISTS ("
                        + " SELECT 1 FROM notification_preferences WHERE user_id=?"
                        + " AND category_key IN ('MATCHMAKING',?) AND NOT in_app_enabled)",
                Boolean.class, recipientUserId, recipientUserId, type));
        if (!allowed || targetId == null) return false;
        if ("MATCHMAKING_MATCH".equals(type) || type.startsWith("MATCHMAKING_REVEAL_")) {
            allowed = Boolean.TRUE.equals(jdbc.queryForObject(
                    "SELECT EXISTS (SELECT 1 FROM matchmaking_matches WHERE id=?"
                            + " AND ? IN (user_a_id,user_b_id) AND status='MATCHED'"
                            + " AND matchmaking_chat_is_accessible(id))", Boolean.class,
                    targetId, recipientUserId));
        } else {
            allowed = Boolean.TRUE.equals(jdbc.queryForObject(
                    "SELECT matchmaking_users_compatible(?,?) AND NOT EXISTS ("
                            + "SELECT 1 FROM user_blocks WHERE (blocker_user_id=? AND blocked_user_id=?)"
                            + " OR (blocker_user_id=? AND blocked_user_id=?))", Boolean.class,
                    recipientUserId, targetId, recipientUserId, targetId, targetId, recipientUserId));
        }
        return allowed;
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRED)
    public void notifyFrom(UUID actorUserId, UUID recipientUserId, String type,
            String title, String body, String targetType, UUID targetId, String dedupeKey) {
        if (actorUserId == null || actorUserId.equals(recipientUserId)) {
            return;
        }
        insert(actorUserId, recipientUserId, type, title, body, targetType, targetId,
                dedupeKey);
    }

    /**
     * Single insert path. A per-type in-app opt-out suppresses the row (and
     * therefore its push work, which the insert trigger enqueues into
     * {@code outbox_events} with destination PUSH; {@link PushDispatcher} fans
     * it out to devices); an actor blocked with the recipient in either
     * direction never produces one.
     */
    private void insert(UUID actorUserId, UUID recipientUserId, String type, String title,
            String body, String targetType, UUID targetId, String dedupeKey) {
        List<UUID> created = jdbc.queryForList("INSERT INTO notifications("
                + "recipient_user_id,actor_user_id,type,title,body,target_type,target_id,"
                + "dedupe_key) SELECT ?::uuid,?::uuid,?::notification_type,?::text,?::text,"
                + "?::text,?::uuid,?::text"
                + " WHERE NOT EXISTS ("
                + " SELECT 1 FROM notification_preferences WHERE user_id=?"
                + " AND category_key=? AND NOT in_app_enabled)"
                + " AND NOT " + BLOCKED_PAIR
                + " ON CONFLICT(recipient_user_id,dedupe_key)"
                + " WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id", UUID.class,
                recipientUserId, actorUserId, type, truncate(title, MAX_TITLE),
                truncate(body, MAX_BODY), targetType, targetId, dedupeKey,
                recipientUserId, type,
                actorUserId, recipientUserId, actorUserId, actorUserId, recipientUserId);
        for (UUID id : created) {
            enqueueRealtime(recipientUserId, actorUserId, id, type);
        }
    }

    /** True when actor (param 1) is non-null and blocked with the recipient (2,3 / 4,5). */
    private static final String BLOCKED_PAIR = "(?::uuid IS NOT NULL AND EXISTS ("
            + "SELECT 1 FROM user_blocks b WHERE (b.blocker_user_id=? AND b.blocked_user_id=?)"
            + " OR (b.blocker_user_id=? AND b.blocked_user_id=?)))";

    @Override
    @Transactional
    public void markTargetRead(UUID recipientUserId, String targetType, UUID targetId) {
        jdbc.update("UPDATE notifications SET is_read=true, read_at=now()"
                + " WHERE recipient_user_id=? AND target_type=? AND target_id=?"
                + " AND NOT is_read", recipientUserId, targetType, targetId);
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRED)
    public void deactivateAllDevices(UUID userId) {
        devices.deactivateAll(userId);
    }

    /**
     * Live in-app signal on the recipient's personal channel (badge refresh).
     * Same transactional outbox as messaging — committed with the row, shipped
     * by the dispatcher, and only ids/type are published (never the text).
     */
    private void enqueueRealtime(UUID recipientUserId, UUID actorUserId,
            UUID notificationId, String type) {
        // actorUserId lets the dispatcher drop the ping if a block appears
        // before delivery; it is stripped from what the client receives.
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,"
                + "destination,destination_key,payload,event_dedupe_key)"
                + " VALUES('USER',?,'NOTIFICATION_CREATED','REALTIME',?,"
                + "jsonb_strip_nulls(jsonb_build_object('notificationId',?::text,"
                + "'notificationType',?::text,'actorUserId',?::text)),?)"
                + " ON CONFLICT(event_dedupe_key) DO NOTHING",
                recipientUserId, "user:" + recipientUserId, notificationId.toString(),
                type, actorUserId == null ? null : actorUserId.toString(),
                "notification-realtime:" + notificationId);
    }

    private static String truncate(String value, int max) {
        return value == null || value.length() <= max ? value : value.substring(0, max - 1) + "…";
    }
}
