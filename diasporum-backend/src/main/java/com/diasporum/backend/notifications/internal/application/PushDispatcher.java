package com.diasporum.backend.notifications.internal.application;

import com.diasporum.backend.notifications.internal.infrastructure.config.PushProperties;
import com.diasporum.backend.notifications.internal.infrastructure.integration.ExpoPushClient;
import com.diasporum.backend.notifications.internal.infrastructure.integration.ExpoPushClient.ExpoPushException;
import com.diasporum.backend.notifications.internal.infrastructure.integration.ExpoPushClient.Message;
import com.diasporum.backend.notifications.internal.infrastructure.integration.ExpoPushClient.Ticket;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Expo push delivery, in two durable stages.
 *
 * <p><b>Fan-out.</b> Every inserted notification gets a {@code PUSH} row in
 * {@code outbox_events} from {@code trg_enqueue_notification_push_work}, in
 * the notification's own transaction. {@link #fanOut()} consumes those rows
 * and creates one {@code notification_deliveries} row per active Expo token
 * of the recipient (idempotency key {@code <notificationId>:<deviceTokenId>}),
 * all in one transaction with {@code FOR UPDATE SKIP LOCKED}, so concurrent
 * instances never fan out the same event twice.
 *
 * <p><b>Send.</b> {@link #send()} claims up to 100 due rows (PENDING, FAILED
 * whose backoff elapsed, or SENDING abandoned by a dead worker) as SENDING,
 * re-checks that each may still be pushed, posts one Expo request and records
 * every ticket. DeviceNotRegistered deactivates the token; other failures back
 * off exponentially and give up after {@code max-attempts}. A given-up row is
 * FAILED with {@code next_attempt_at = 'infinity'}, so it is never claimed
 * again.
 *
 * <p>A notification is pushed only while the in-app inbox would show it:
 * unread, younger than {@code max-age}, recipient account active, actor not
 * blocked with the recipient nor inactive ({@link NotificationInboxService#VISIBLE}),
 * the token still the recipient's and the session that registered it neither
 * revoked nor expired, and push not switched off for its category
 * ({@code notification_preferences.category_key} = the notification type, or
 * {@code MATCHMAKING} for every dating type; no row means on).
 * Everything is a no-op while {@code diasporum.push.expo.enabled=false}.
 */
@Component
public class PushDispatcher {

    private static final Logger log = LoggerFactory.getLogger(PushDispatcher.class);
    private static final int MAX_CYCLES = 20;
    private static final int FAN_OUT_BATCH = 200;
    static final String DEVICE_NOT_REGISTERED = "DeviceNotRegistered";

    /**
     * Whether notification {@code n} may be pushed to token {@code d} now.
     * Parameter: the max-age interval.
     */
    static final String DELIVERABLE = "(d.is_active AND d.provider='EXPO'"
            + " AND d.user_id=n.recipient_user_id AND NOT n.is_read"
            + " AND (d.session_id IS NULL OR EXISTS (SELECT 1 FROM user_sessions us"
            + " WHERE us.id=d.session_id AND us.revoked_at IS NULL"
            + " AND us.absolute_expires_at > now()))"
            + " AND n.created_at > now() - ?::interval"
            + " AND EXISTS (SELECT 1 FROM users ru WHERE ru.id=n.recipient_user_id"
            + " AND ru.deleted_at IS NULL AND ru.account_status='ACTIVE')"
            + " AND NOT EXISTS (SELECT 1 FROM notification_preferences np"
            + " WHERE np.user_id=n.recipient_user_id AND NOT np.push_enabled"
            + " AND np.category_key IN (n.type::text, CASE WHEN"
            + " starts_with(n.type::text,'MATCHMAKING_') THEN 'MATCHMAKING' END))"
            + NotificationInboxService.VISIBLE + ")";

    private static final String FAN_OUT = "WITH picked AS ("
            + " SELECT id,aggregate_id FROM outbox_events"
            + " WHERE destination='PUSH' AND published_at IS NULL AND available_at<=now()"
            + " AND aggregate_type='NOTIFICATION' AND event_type='NOTIFICATION_CREATED'"
            + " ORDER BY created_at LIMIT ? FOR UPDATE SKIP LOCKED),"
            + " created AS (INSERT INTO notification_deliveries(notification_id,device_token_id,"
            + "provider,idempotency_key)"
            + " SELECT n.id,d.id,'EXPO',n.id::text||':'||d.id::text"
            + " FROM picked p JOIN notifications n ON n.id=p.aggregate_id"
            + " JOIN device_tokens d ON d.user_id=n.recipient_user_id"
            + " WHERE " + DELIVERABLE
            + " ON CONFLICT DO NOTHING RETURNING 1)"
            + " UPDATE outbox_events o SET published_at=now(),locked_at=NULL"
            + " FROM picked WHERE o.id=picked.id";

    /** A worker died mid-send on its last attempt: give the row up. */
    private static final String ABANDON_STALE = "UPDATE notification_deliveries"
            + " SET status='FAILED',next_attempt_at='infinity',last_error_code='SEND_ABANDONED',"
            + "updated_at=now() WHERE status='SENDING' AND last_attempt_at < now() - ?::interval"
            + " AND attempt_count >= ?";

    private static final String CLAIM = "WITH picked AS ("
            + " SELECT id FROM notification_deliveries WHERE provider='EXPO' AND ("
            + " (status IN ('PENDING','FAILED') AND next_attempt_at<=now())"
            + " OR (status='SENDING' AND last_attempt_at < now() - ?::interval))"
            + " ORDER BY next_attempt_at,created_at LIMIT ? FOR UPDATE SKIP LOCKED)"
            + " UPDATE notification_deliveries x SET status='SENDING',"
            + "attempt_count=x.attempt_count+1,last_attempt_at=now(),updated_at=now()"
            + " FROM picked, notifications n, device_tokens d"
            + " WHERE x.id=picked.id AND n.id=x.notification_id AND d.id=x.device_token_id"
            + " RETURNING x.id,x.attempt_count,x.device_token_id,d.token,n.id AS notification_id,"
            + "n.recipient_user_id,n.type::text AS type,n.title,n.body,n.target_type,"
            + "n.target_id::text AS target_id," + DELIVERABLE + " AS deliverable";

    private static final String UNREAD = "SELECT n.recipient_user_id,count(*) FROM notifications n"
            + " WHERE n.recipient_user_id=ANY(?) AND NOT n.is_read"
            + NotificationInboxService.VISIBLE + " GROUP BY n.recipient_user_id";

    private static final String MARK_SENT = "UPDATE notification_deliveries SET status='SENT',"
            + "sent_at=now(),provider_receipt_id=?,last_error_code=NULL,last_error_message=NULL,"
            + "updated_at=now() WHERE id=? AND status='SENDING'";

    private static final String MARK_FAILED = "UPDATE notification_deliveries SET status='FAILED',"
            + "next_attempt_at=?,last_error_code=?,last_error_message=?,updated_at=now()"
            + " WHERE id=? AND status='SENDING'";

    private static final String MARK_CANCELLED = "UPDATE notification_deliveries"
            + " SET status='CANCELLED',last_error_code='NOT_DELIVERABLE',updated_at=now()"
            + " WHERE id=? AND status='SENDING'";

    static final String DEACTIVATE_TOKEN = "UPDATE device_tokens SET is_active=false,"
            + "invalidated_at=now(),invalidation_reason='DEVICE_NOT_REGISTERED',updated_at=now()"
            + " WHERE id=? AND is_active";

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ExpoPushClient expo;
    private final PushProperties props;

    public PushDispatcher(JdbcTemplate jdbc, PlatformTransactionManager txm,
            ExpoPushClient expo, PushProperties props) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txm);
        this.expo = expo;
        this.props = props;
    }

    /** A claimed delivery with everything needed to build its message. */
    record Claimed(UUID id, int attemptCount, UUID deviceTokenId, String token,
            UUID notificationId, UUID recipientUserId, String type, String title, String body,
            String targetType, String targetId, boolean deliverable) {
    }

    /** One scheduled cycle: fan out pending work, then send until nothing is due. */
    public void dispatch() {
        if (!props.enabled()) {
            return;
        }
        for (int i = 0; i < MAX_CYCLES && fanOut() == FAN_OUT_BATCH; i++) {
            // keep draining a backlog, bounded per cycle
        }
        for (int i = 0; i < MAX_CYCLES && send() == PushProperties.SEND_BATCH; i++) {
            // same
        }
    }

    /** Turns committed PUSH outbox rows into delivery rows; returns outbox rows consumed. */
    public int fanOut() {
        if (!props.enabled()) {
            return 0;
        }
        Integer consumed = tx.execute(status -> jdbc.update(FAN_OUT, FAN_OUT_BATCH,
                interval(props.maxAge())));
        return consumed == null ? 0 : consumed;
    }

    /** Sends one batch (≤ 100 messages, one Expo request); returns rows claimed. */
    public int send() {
        if (!props.enabled()) {
            return 0;
        }
        String lock = interval(props.lockTimeout());
        List<Claimed> batch = tx.execute(status -> {
            jdbc.update(ABANDON_STALE, lock, props.maxAttempts());
            return jdbc.query(CLAIM, (rs, i) -> new Claimed(rs.getObject("id", UUID.class),
                    rs.getInt("attempt_count"), rs.getObject("device_token_id", UUID.class),
                    rs.getString("token"), rs.getObject("notification_id", UUID.class),
                    rs.getObject("recipient_user_id", UUID.class), rs.getString("type"),
                    rs.getString("title"), rs.getString("body"), rs.getString("target_type"),
                    rs.getString("target_id"), rs.getBoolean("deliverable")),
                    lock, PushProperties.SEND_BATCH, interval(props.maxAge()));
        });
        if (batch == null || batch.isEmpty()) {
            return 0;
        }
        var sendable = new ArrayList<Claimed>();
        for (Claimed c : batch) {
            if (c.deliverable()) {
                sendable.add(c);
            } else {
                jdbc.update(MARK_CANCELLED, c.id());
            }
        }
        if (!sendable.isEmpty()) {
            deliver(sendable);
        }
        return batch.size();
    }

    private void deliver(List<Claimed> rows) {
        Map<UUID, Long> badges = unreadCounts(rows);
        var messages = new ArrayList<Message>(rows.size());
        for (Claimed c : rows) {
            var data = new LinkedHashMap<String, String>();
            data.put("notificationId", c.notificationId().toString());
            data.put("type", c.type());
            data.put("targetType", c.targetType());
            data.put("targetId", c.targetId());
            messages.add(new Message(c.token(), c.title(), c.body(), data,
                    badges.getOrDefault(c.recipientUserId(), 0L)));
        }
        List<Ticket> tickets;
        try {
            tickets = expo.send(messages);
        } catch (ExpoPushException e) {
            log.warn("push: Expo send of {} messages failed ({})", rows.size(), e.code());
            for (Claimed c : rows) {
                retryOrGiveUp(c, e.code(), e.getMessage());
            }
            return;
        }
        for (int i = 0; i < rows.size(); i++) {
            Claimed c = rows.get(i);
            Ticket t = tickets.get(i);
            if (t.ok()) {
                jdbc.update(MARK_SENT, t.id(), c.id());
            } else if (DEVICE_NOT_REGISTERED.equals(t.error())) {
                giveUp(c.id(), t.error(), t.message());
                jdbc.update(DEACTIVATE_TOKEN, c.deviceTokenId());
            } else if ("MessageTooBig".equals(t.error())) {
                giveUp(c.id(), t.error(), t.message());
            } else {
                retryOrGiveUp(c, t.error(), t.message());
            }
        }
    }

    private Map<UUID, Long> unreadCounts(List<Claimed> rows) {
        var recipients = new LinkedHashSet<UUID>();
        rows.forEach(c -> recipients.add(c.recipientUserId()));
        var out = new HashMap<UUID, Long>();
        jdbc.query(UNREAD, ps -> ps.setArray(1, ps.getConnection()
                        .createArrayOf("uuid", recipients.toArray())),
                rs -> {
                    out.put(rs.getObject(1, UUID.class), rs.getLong(2));
                });
        return out;
    }

    /** Exponential backoff ({@code retry-backoff} × 2^(attempt-1)) until {@code max-attempts}. */
    private void retryOrGiveUp(Claimed c, String code, String message) {
        if (c.attemptCount() >= props.maxAttempts()) {
            giveUp(c.id(), code, message);
            return;
        }
        Duration delay = props.retryBackoff().multipliedBy(1L << Math.min(c.attemptCount() - 1, 20));
        jdbc.update(MARK_FAILED, Timestamp.from(Instant.now().plus(delay)), code,
                truncate(message), c.id());
    }

    private void giveUp(UUID id, String code, String message) {
        jdbc.update("UPDATE notification_deliveries SET status='FAILED',"
                + "next_attempt_at='infinity',last_error_code=?,last_error_message=?,"
                + "updated_at=now() WHERE id=? AND status='SENDING'", code, truncate(message), id);
    }

    static String interval(Duration d) {
        return d.getSeconds() + " seconds";
    }

    static String truncate(String s) {
        return s == null ? null : s.substring(0, Math.min(s.length(), 2000));
    }
}
