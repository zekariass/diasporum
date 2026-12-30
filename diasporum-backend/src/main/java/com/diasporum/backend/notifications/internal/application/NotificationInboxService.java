package com.diasporum.backend.notifications.internal.application;

import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * The recipient's in-app inbox: newest-first keyset pages, unread count and
 * read state. Every query is scoped to the authenticated recipient, so a
 * notification id belonging to someone else behaves exactly like a missing one.
 */
@Service
public class NotificationInboxService {

    static final int DEFAULT_PAGE = 20;
    static final int MAX_PAGE = 50;

    private static final String COLS = "n.id,n.type::text AS type,n.title,n.body,"
            + "n.target_type,n.target_id,n.is_read,n.created_at";

    /**
     * Hides notifications whose actor is blocked with the recipient in either
     * direction (block applied after the notification was created), or whose
     * actor account was suspended or closed since — tapping those would open a
     * profile or thread that is no longer available. Push delivery applies the
     * same rule (alias {@code n} is the notification).
     */
    static final String VISIBLE = " AND (n.actor_user_id IS NULL OR (NOT EXISTS ("
            + "SELECT 1 FROM user_blocks b WHERE (b.blocker_user_id=n.recipient_user_id"
            + " AND b.blocked_user_id=n.actor_user_id) OR (b.blocker_user_id=n.actor_user_id"
            + " AND b.blocked_user_id=n.recipient_user_id))"
            + " AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id=n.actor_user_id"
            + " AND (u.deleted_at IS NOT NULL OR u.account_status IN"
            + " ('SUSPENDED','DELETION_PENDING','DELETED')))))";

    private final JdbcTemplate jdbc;

    public NotificationInboxService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record NotificationView(UUID id, String type, String title, String body,
            String targetType, UUID targetId, boolean read, Instant createdAt) {
    }

    public record NotificationPage(List<NotificationView> items, String nextCursor) {
    }

    public record UnreadCount(long unread) {
    }

    @Transactional(readOnly = true)
    public NotificationPage inbox(UUID recipient, String cursor, int size, boolean unreadOnly) {
        int limit = size <= 0 ? DEFAULT_PAGE : Math.min(size, MAX_PAGE);
        var args = new ArrayList<Object>();
        args.add(recipient);
        String where = " WHERE n.recipient_user_id=?" + VISIBLE;
        if (unreadOnly) {
            where += " AND NOT n.is_read";
        }
        if (cursor != null && !cursor.isBlank()) {
            var c = decode(cursor);
            where += " AND (n.created_at,n.id) < (?,?)";
            args.add(Timestamp.from(c.createdAt()));
            args.add(c.id());
        }
        args.add(limit + 1);
        var rows = jdbc.query("SELECT " + COLS + " FROM notifications n" + where
                + " ORDER BY n.created_at DESC, n.id DESC LIMIT ?",
                NotificationInboxService::row, args.toArray());
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            var last = rows.get(rows.size() - 1);
            next = encode(last.createdAt(), last.id());
        }
        return new NotificationPage(List.copyOf(rows), next);
    }

    @Transactional(readOnly = true)
    public UnreadCount unreadCount(UUID recipient) {
        Long n = jdbc.queryForObject("SELECT count(*) FROM notifications n"
                + " WHERE n.recipient_user_id=? AND NOT n.is_read" + VISIBLE,
                Long.class, recipient);
        return new UnreadCount(n == null ? 0 : n);
    }

    @Transactional
    public void markRead(UUID recipient, UUID notificationId) {
        int n = jdbc.update("UPDATE notifications SET is_read=true,"
                + " read_at=COALESCE(read_at,now()) WHERE id=? AND recipient_user_id=?",
                notificationId, recipient);
        if (n == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "NOTIFICATION_NOT_FOUND");
        }
    }

    @Transactional
    public int markAllRead(UUID recipient) {
        return jdbc.update("UPDATE notifications SET is_read=true, read_at=now()"
                + " WHERE recipient_user_id=? AND NOT is_read", recipient);
    }

    private static NotificationView row(ResultSet rs, int i) throws SQLException {
        return new NotificationView(rs.getObject("id", UUID.class), rs.getString("type"),
                rs.getString("title"), rs.getString("body"), rs.getString("target_type"),
                rs.getObject("target_id", UUID.class), rs.getBoolean("is_read"),
                rs.getTimestamp("created_at").toInstant());
    }

    private record Cursor(Instant createdAt, UUID id) {
    }

    private static String encode(Instant createdAt, UUID id) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(
                (createdAt + "|" + id).getBytes(StandardCharsets.UTF_8));
    }

    private static Cursor decode(String cursor) {
        try {
            var parts = new String(Base64.getUrlDecoder().decode(cursor),
                    StandardCharsets.UTF_8).split("\\|");
            if (parts.length != 2) {
                throw invalidCursor();
            }
            return new Cursor(Instant.parse(parts[0]), UUID.fromString(parts[1]));
        } catch (IllegalArgumentException | java.time.format.DateTimeParseException e) {
            throw invalidCursor();
        }
    }

    private static ResponseStatusException invalidCursor() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_CURSOR");
    }
}
