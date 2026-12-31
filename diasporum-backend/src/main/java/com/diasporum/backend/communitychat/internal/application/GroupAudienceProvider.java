package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import com.diasporum.backend.messaging.RealtimeAudienceProvider;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Realtime audience of a {@code CHAT_ROOM} outbox event: the group's ACTIVE members at the
 * moment it is sent (removed, departed and invited people get nothing). A message event goes
 * only to members whose history includes that message.
 */
@Component
class GroupAudienceProvider implements RealtimeAudienceProvider {

    private final GroupRepository repo;

    GroupAudienceProvider(GroupRepository repo) {
        this.repo = repo;
    }

    @Override
    public boolean supports(String aggregateType) {
        return GroupEvents.ROOM.equals(aggregateType);
    }

    @Override
    public Set<UUID> recipients(UUID roomId, String eventType, Map<String, Object> payload) {
        Long sequenceNo = null;
        if (payload.get("sequenceNo") instanceof Number n) {
            sequenceNo = n.longValue();
        } else if (GroupEvents.MESSAGE_DELETED.equals(eventType) && payload.get("messageId") != null) {
            sequenceNo = repo.message(UUID.fromString(String.valueOf(payload.get("messageId"))))
                    .map(m -> m.sequenceNo()).orElse(null);
        }
        return repo.audience(roomId, sequenceNo);
    }
}
