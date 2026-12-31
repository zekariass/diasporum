package com.diasporum.backend.messaging.internal.realtime;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/**
 * Transport-neutral realtime surface used by the messaging module. Callers
 * never see transport types, so tests can record deliveries without a
 * running server. The production implementation is
 * {@link CentrifugoHttpGateway}.
 *
 * <p>Every live event goes to a personal channel ({@link #userChannel});
 * clients are subscribed to their own channel by the server and can never
 * name a channel themselves.
 *
 * <p>The data each client receives is a JSON object that always carries
 * {@code "type": eventType} (added when the caller left it out), because a
 * publication has no separate event name: clients dispatch on
 * {@code data.type}.
 */
public interface RealtimeGateway {

    /** The one channel a user receives live events on: {@code user:{userId}}. */
    static String userChannel(UUID userId) {
        return "user:" + userId;
    }

    /** True when realtime is enabled and configured. */
    boolean isUsable();

    /**
     * Publish {@code data} as {@code eventType} on {@code channel}.
     * Throws {@link RealtimePublishException} on any failure: callers must
     * treat it as "not delivered" and keep the outbox row.
     */
    void publish(String channel, String eventType, Map<String, Object> data)
            throws RealtimePublishException;

    /**
     * Publish the same {@code data} as {@code eventType} on every channel in
     * one call. Throws {@link RealtimePublishException} if the call fails or
     * any single channel was not published; channels that did succeed may
     * receive the event again on retry (clients dedupe on {@code eventId}).
     */
    void broadcast(Collection<String> channels, String eventType,
            Map<String, Object> data) throws RealtimePublishException;
}
