package com.diasporum.backend.messaging.internal.realtime;

import com.diasporum.backend.messaging.RealtimeApi;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * {@link RealtimeApi} over the internal {@link RealtimeGateway}: one broadcast to every
 * recipient's personal channel, outside the outbox, swallowing every failure.
 */
@Component
class RealtimeApiImpl implements RealtimeApi {

    private static final Logger log = LoggerFactory.getLogger(RealtimeApiImpl.class);

    private final RealtimeGateway realtime;

    RealtimeApiImpl(RealtimeGateway realtime) {
        this.realtime = realtime;
    }

    @Override
    public void publishEphemeral(Collection<UUID> userIds, String type, Map<String, Object> data) {
        if (userIds == null || type == null) {
            return;
        }
        try {
            if (!realtime.isUsable()) {
                return;
            }
            var channels = userIds.stream().filter(Objects::nonNull).distinct()
                    .map(RealtimeGateway::userChannel).sorted().toList();
            if (channels.isEmpty()) {
                return;
            }
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("type", type);
            if (data != null) {
                payload.putAll(data);
            }
            payload.put("type", type);
            realtime.broadcast(channels, type, payload);
        } catch (Exception e) {
            log.warn("ephemeral {} publish failed: {}", type, e.getMessage());
        }
    }
}
