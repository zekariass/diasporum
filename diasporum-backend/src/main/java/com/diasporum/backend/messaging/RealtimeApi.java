package com.diasporum.backend.messaging;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/**
 * Ephemeral realtime publishing for other modules (typing indicators and similar signals
 * that must never be stored or replayed). Durable events go through {@code outbox_events}
 * instead. Callers authorize the audience first: this only delivers.
 */
public interface RealtimeApi {

    /**
     * Sends {@code data} as event {@code type} to each user's personal {@code user:{id}}
     * channel. The data clients receive always carries {@code "type": type}. Best effort:
     * a no-op when realtime is disabled, and failures are logged, never thrown.
     */
    void publishEphemeral(Collection<UUID> userIds, String type, Map<String, Object> data);
}
