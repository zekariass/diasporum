package com.diasporum.backend.messaging.internal.realtime;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.messaging.MatchIdentityProvider;
import com.diasporum.backend.messaging.RealtimeAudienceProvider;
import java.util.Collections;
import com.diasporum.backend.social.SocialApi;
import java.time.Instant;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

/**
 * Transactional-outbox dispatcher for realtime fan-out.
 *
 * <p>Events were already written to {@code outbox_events} in the same
 * transaction that persisted the message — PostgreSQL stays the source of
 * truth and nothing is lost when the realtime server is down. Each cycle
 * claims a batch with {@code FOR UPDATE SKIP LOCKED} + a stale-{@code locked_at}
 * reclaim so multiple backend instances cannot process the same row
 * concurrently, delivers the event to every authorized recipient channel
 * ({@code user:{userId}} — a personal participant resolves to their own id,
 * a business participant to every currently-active member), then marks the
 * row published. A regular event goes out as one broadcast to all recipient
 * channels; a dating-chat event is published per recipient, because its
 * payload is pseudonymised for each of them. An aggregate type the dispatcher
 * does not own (e.g. {@code CHAT_ROOM}) is resolved by the module that
 * implements {@link RealtimeAudienceProvider} for it. Failures back off linearly via
 * {@code available_at} and are parked after {@code maxAttempts} for ops
 * re-drive (row stays unpublished, never silently dropped).
 */
@Component
public class OutboxDispatcher {

    private static final Logger log =
            LoggerFactory.getLogger(OutboxDispatcher.class);
    private static final Instant PARKED = Instant.parse("9999-01-01T00:00:00Z");

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final RealtimeGateway realtime;
    private final BusinessAccountsApi businesses;
    private final OutboxProperties props;
    private final SocialApi social;
    private final MatchIdentityProvider matchIdentities;
    private final List<RealtimeAudienceProvider> audiences;
    private final ObjectMapper mapper = new ObjectMapper();

    public OutboxDispatcher(JdbcTemplate jdbc,
            org.springframework.transaction.PlatformTransactionManager txm,
            RealtimeGateway realtime, BusinessAccountsApi businesses,
            OutboxProperties props, SocialApi social, MatchIdentityProvider matchIdentities,
            List<RealtimeAudienceProvider> audiences) {
        this.matchIdentities = matchIdentities;
        this.audiences = List.copyOf(audiences);
        this.social = social;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txm);
        this.realtime = realtime;
        this.businesses = businesses;
        this.props = props;
    }

    /** Claimed-but-not-yet-published event. */
    public record ClaimedEvent(UUID id, UUID aggregateId, String aggregateType,
                               String eventType, String payloadJson, int attemptCount) {
    }

    /**
     * One dispatch cycle — invoked on a fixed delay by {@link OutboxScheduler}
     * in production, and directly by tests. Skipped entirely when realtime is
     * disabled so queued events simply wait for a usable gateway.
     */
    public void dispatch() {
        if (!realtime.isUsable()) {
            return;
        }
        List<ClaimedEvent> batch = claimBatch();
        for (ClaimedEvent e : batch) {
            try {
                publish(e);
            } catch (Exception ex) {
                log.warn("outbox event {} publish failed (attempt {}): {}",
                        e.id(), e.attemptCount() + 1, ex.getMessage());
                markFailed(e, ex.getMessage());
            }
        }
    }

    /**
     * Claims up to {@code batchSize} due events in one transaction —
     * {@code FOR UPDATE SKIP LOCKED} makes concurrent workers take disjoint
     * sets; rows whose {@code locked_at} is older than {@code lockTimeout}
     * are reclaimed (a worker that died mid-batch).
     */
    public List<ClaimedEvent> claimBatch() {
        // 'ABLY' is the legacy label for the same destination, kept so rows
        // written by an older instance during a rolling deploy still go out.
        String sql = "WITH picked AS ("
                + " SELECT id FROM outbox_events"
                + " WHERE destination IN ('REALTIME','ABLY') AND published_at IS NULL"
                + "   AND available_at <= now()"
                + "   AND (locked_at IS NULL OR locked_at < now() - ?::interval)"
                + " ORDER BY created_at LIMIT ?"
                + " FOR UPDATE SKIP LOCKED)"
                + " UPDATE outbox_events o SET locked_at=now()"
                + " FROM picked WHERE o.id=picked.id"
                + " RETURNING o.id,o.aggregate_id,o.aggregate_type,o.event_type,o.payload::text,"
                + "o.attempt_count";
        return tx.execute(status -> jdbc.query(sql,
                (rs, i) -> new ClaimedEvent(
                        rs.getObject("id", UUID.class),
                        rs.getObject("aggregate_id", UUID.class),
                        rs.getString("aggregate_type"),
                        rs.getString("event_type"),
                        rs.getString("payload"),
                        rs.getInt("attempt_count")),
                props.lockTimeout().toString(), props.batchSize()));
    }

    /**
     * Publishes one claimed event to every authorized participant channel
     * and marks it published. Recipients are resolved live at publish time —
     * a member revoked between enqueue and dispatch simply never receives it.
     */
    void publish(ClaimedEvent e) throws Exception {
        @SuppressWarnings("unchecked")
        Map<String, Object> data = new LinkedHashMap<>(
                mapper.readValue(e.payloadJson(), Map.class));
        Set<UUID> recipients = switch (e.eventType()) {
            case "MATCHMAKING_MATCHED", "MATCHMAKING_UNMATCHED",
                    "MATCHMAKING_REVEAL_UPDATED" ->
                    matchmakingRecipient(e, data);
            case "NOTIFICATION_CREATED" -> notificationRecipient(e, data);
            default -> "USER".equals(e.aggregateType())
                    ? Set.of(e.aggregateId())
                    : audienceFor(e.aggregateType())
                            .map(p -> p.recipients(e.aggregateId(), e.eventType(),
                                    Collections.unmodifiableMap(data)))
                            .orElseGet(() -> recipientsFor(e.aggregateId(), e.eventType(), data));
        };
        if (recipients.isEmpty()) {
            // Deleted, stale or no-longer-authorized events are consumed rather
            // than retried; PostgreSQL remains the authority for a later refresh.
            markPublished(e.id());
            return;
        }
        data.put("eventId", e.id().toString());
        data.put("type", e.eventType());
        boolean dating = data.get("conversationId") != null && isDatingConversation(e.aggregateId());
        if (dating) {
            for (UUID userId : recipients) {
                realtime.publish(RealtimeGateway.userChannel(userId), e.eventType(),
                        pseudonymised(data, userId));
            }
        } else {
            realtime.broadcast(recipients.stream().map(RealtimeGateway::userChannel)
                    .sorted().toList(), e.eventType(), data);
        }
        markPublished(e.id());
    }

    /** Another module's audience for an aggregate type the dispatcher doesn't own. */
    private java.util.Optional<RealtimeAudienceProvider> audienceFor(String aggregateType) {
        if (aggregateType == null || "DIRECT_MESSAGE".equals(aggregateType)
                || "DIRECT_CONVERSATION".equals(aggregateType)) {
            return java.util.Optional.empty();
        }
        return audiences.stream().filter(p -> p.supports(aggregateType)).findFirst();
    }

    private boolean isDatingConversation(UUID conversationId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM"
                + " direct_conversations WHERE id=? AND context_type='MATCHMAKING_MATCH')",
                Boolean.class, conversationId));
    }

    /**
     * Payload ids of the other member of a dating chat, replaced by the handle
     * {@code recipient} knows them by. The recipient's own id stays.
     */
    private Map<String, Object> pseudonymised(Map<String, Object> data, UUID recipient) {
        var out = new LinkedHashMap<>(data);
        for (String key : List.of("senderId", "readerId")) {
            Object value = out.get(key);
            if (value != null && !recipient.toString().equals(value)) {
                out.put(key, matchIdentities.handle(recipient,
                        UUID.fromString(String.valueOf(value))).toString());
            }
        }
        return out;
    }

    /**
     * A notification badge ping goes to its recipient only, and is consumed
     * silently when its actor and the recipient became a blocked pair before
     * delivery. The actor id is internal routing data and is never published.
     */
    private Set<UUID> notificationRecipient(ClaimedEvent e, Map<String, Object> data) {
        Object actor = data.remove("actorUserId");
        if (actor != null && !social.canInteract(UUID.fromString(String.valueOf(actor)),
                e.aggregateId())) {
            return Set.of();
        }
        return Set.of(e.aggregateId());
    }

    /**
     * Deliver a matchmaking invalidation only to its addressed current
     * participant while the match and linked chat remain accessible.
     */
    private Set<UUID> matchmakingRecipient(ClaimedEvent e,
            Map<String, Object> data) {
        UUID matchId = UUID.fromString(String.valueOf(data.get("matchId")));
        String expectedStatus = "MATCHMAKING_UNMATCHED".equals(e.eventType())
                ? "UNMATCHED" : "MATCHED";
        return jdbc.query("SELECT user_a_id,user_b_id FROM matchmaking_matches m"
                        + " WHERE m.id=? AND m.status::text=?"
                        + " AND (m.user_a_id=? OR m.user_b_id=?)"
                        + " AND matchmaking_chat_is_accessible(m.id)",
                rs -> {
                    Set<UUID> out = new HashSet<>();
                    while (rs.next()) {
                        out.add(rs.getObject("user_a_id", UUID.class));
                        out.add(rs.getObject("user_b_id", UUID.class));
                    }
                    out.retainAll(Set.of(e.aggregateId()));
                    return out;
                }, matchId, expectedStatus, e.aggregateId(), e.aggregateId());
    }

    /**
     * Participant-side recipients: personal side → that user; business side →
     * all currently active members (live membership, never a stale row).
     */
    Set<UUID> recipientsFor(UUID conversationId, String eventType,
            Map<String, Object> data) {
        var sides = jdbc.query("SELECT c.participant_a_id,"
                        + "c.participant_a_business_account_id,c.participant_b_id,"
                        + "c.participant_b_business_account_id"
                        + " FROM direct_conversations c"
                        + " LEFT JOIN matchmaking_matches m ON m.id=c.matchmaking_match_id"
                        + " WHERE c.id=? AND (c.matchmaking_match_id IS NULL OR ("
                        + "   matchmaking_chat_is_accessible(c.matchmaking_match_id) AND ("
                        + "     m.status='MATCHED' OR (m.status='UNMATCHED'"
                        + "       AND c.status='CLOSED' AND ?='CONVERSATION_UPDATED'"
                        + "       AND ?='CLOSED'))))",
                (rs, i) -> new UUID[]{rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class)},
                conversationId, eventType, data.get("status"));
        Set<UUID> out = new HashSet<>();
        for (UUID[] s : sides) {
            for (int k = 0; k < 2; k++) {
                UUID user = s[k * 2];
                UUID biz = s[k * 2 + 1];
                if (biz == null) {
                    if (user != null) {
                        out.add(user);
                    }
                } else {
                    // Only messaging-capable members staff a business side —
                    // a BILLING_MANAGER neither sees the inbox nor receives
                    // its realtime events.
                    out.addAll(businesses.messagingMemberIds(biz));
                }
            }
        }
        return out;
    }

    void markPublished(UUID id) {
        tx.executeWithoutResult(status -> jdbc.update(
                "UPDATE outbox_events SET published_at=now(),"
                        + " locked_at=NULL WHERE id=?", id));
    }

    /** Linear backoff; parks the row after {@code maxAttempts}. */
    void markFailed(ClaimedEvent e, String error) {
        int attempts = e.attemptCount() + 1;
        if (attempts >= props.maxAttempts()) {
            tx.executeWithoutResult(status -> jdbc.update(
                    "UPDATE outbox_events SET attempt_count=?,last_error=?,"
                            + "available_at=?,locked_at=NULL WHERE id=?",
                    attempts, truncate(error), java.sql.Timestamp.from(PARKED),
                    e.id()));
            log.error("outbox event {} parked after {} attempts", e.id(),
                    attempts);
        } else {
            Instant next = Instant.now().plus(
                    props.retryBackoff().multipliedBy(attempts));
            tx.executeWithoutResult(status -> jdbc.update(
                    "UPDATE outbox_events SET attempt_count=?,last_error=?,"
                            + "available_at=?,locked_at=NULL WHERE id=?",
                    attempts, truncate(error),
                    java.sql.Timestamp.from(next), e.id()));
        }
    }

    private static String truncate(String s) {
        return s == null ? null : s.substring(0, Math.min(s.length(), 2000));
    }
}
