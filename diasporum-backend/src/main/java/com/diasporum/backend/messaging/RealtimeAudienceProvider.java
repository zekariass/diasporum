package com.diasporum.backend.messaging;

import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Who receives an outbox event whose aggregate another module owns. The realtime outbox
 * dispatcher handles personal ({@code USER}) and direct-message aggregates itself and asks
 * the providers for any other {@code aggregate_type}; the first provider that
 * {@link #supports} it resolves the recipients when the event is sent, so membership
 * changes between enqueue and dispatch are honoured. Each recipient gets the event on
 * their own {@code user:{id}} channel. An event nobody should receive (empty set) is
 * consumed, not retried.
 *
 * <p>Implemented by modules that own fan-out audiences, e.g. communitychat for
 * {@code CHAT_ROOM} (a group's active members), so messaging never depends on them.
 */
public interface RealtimeAudienceProvider {

    /** True for each {@code outbox_events.aggregate_type} this provider resolves. */
    boolean supports(String aggregateType);

    /**
     * Current recipients of {@code eventType} on aggregate {@code aggregateId}.
     * {@code payload} is the stored event data (read-only).
     */
    Set<UUID> recipients(UUID aggregateId, String eventType, Map<String, Object> payload);
}
