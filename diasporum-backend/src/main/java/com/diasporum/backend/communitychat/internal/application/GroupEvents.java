package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.domain.GroupModels.InsertedMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SystemKind;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/**
 * Durable group events, written in the caller's transaction: system lines in
 * {@code chat_messages} and realtime rows in {@code outbox_events} (design §5). Room-wide
 * events use aggregate {@code CHAT_ROOM} (sent to the room's active members, resolved by
 * {@link GroupAudienceProvider} at dispatch time); personal ones use aggregate {@code USER}.
 */
@Component
class GroupEvents {

    static final String ROOM = "CHAT_ROOM";
    static final String USER = "USER";

    static final String MESSAGE_CREATED = "GROUP_MESSAGE_CREATED";
    static final String MESSAGE_DELETED = "GROUP_MESSAGE_DELETED";
    static final String READ = "GROUP_READ";
    static final String UPDATED = "GROUP_UPDATED";
    static final String MEMBERSHIP_CHANGED = "GROUP_MEMBERSHIP_CHANGED";
    static final String INVITE_CREATED = "GROUP_INVITE_CREATED";

    private final GroupRepository repo;
    private final ObjectMapper json = new ObjectMapper();

    GroupEvents(GroupRepository repo) {
        this.repo = repo;
    }

    /**
     * Inserts a SYSTEM line {@code {kind, actorId, targetIds[, name]}} and announces it.
     * {@code senderId} is the user the row is stored under (the actor, or the member the
     * event is about when it has no actor, e.g. an automatic promotion).
     */
    InsertedMessage system(UUID roomId, UUID senderId, SystemKind kind, UUID actorId,
            Collection<UUID> targetIds, String name) {
        Map<String, Object> event = new LinkedHashMap<>();
        event.put("kind", kind.name());
        event.put("actorId", actorId == null ? null : actorId.toString());
        event.put("targetIds", targetIds.stream().map(UUID::toString).toList());
        if (name != null) {
            event.put("name", name);
        }
        InsertedMessage m = repo.insertMessage(roomId, senderId, null, null, "SYSTEM", null,
                write(event));
        messageCreated(roomId, m, actorId);
        return m;
    }

    void messageCreated(UUID roomId, InsertedMessage m, UUID senderId) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("groupId", roomId.toString());
        payload.put("messageId", m.id().toString());
        payload.put("sequenceNo", m.sequenceNo());
        payload.put("senderId", senderId == null ? null : senderId.toString());
        payload.put("createdAt", m.createdAt().toString());
        room(roomId, MESSAGE_CREATED, payload, "group-message-created:" + m.id());
    }

    void messageDeleted(UUID roomId, UUID messageId) {
        room(roomId, MESSAGE_DELETED, Map.of("groupId", roomId.toString(),
                "messageId", messageId.toString()), "group-message-deleted:" + messageId);
    }

    void read(UUID roomId, UUID readerId, long lastReadSeq) {
        room(roomId, READ, Map.of("groupId", roomId.toString(), "readerId", readerId.toString(),
                "lastReadSeq", lastReadSeq),
                "group-read:" + roomId + ":" + readerId + ":" + lastReadSeq);
    }

    /** Name, settings or membership changed: members refetch. */
    void updated(UUID roomId) {
        room(roomId, UPDATED, Map.of("groupId", roomId.toString()),
                "group-updated:" + roomId + ":" + UUID.randomUUID());
    }

    /** {@code status} is ACTIVE, LEFT or REMOVED. */
    void membershipChanged(UUID roomId, UUID userId, Status status) {
        user(userId, MEMBERSHIP_CHANGED, Map.of("groupId", roomId.toString(),
                "status", status.name()),
                "group-membership:" + roomId + ":" + userId + ":" + UUID.randomUUID());
    }

    void inviteCreated(UUID roomId, UUID inviteeId) {
        user(inviteeId, INVITE_CREATED, Map.of("groupId", roomId.toString()),
                "group-invite:" + roomId + ":" + inviteeId + ":" + UUID.randomUUID());
    }

    /** Parses a stored {@code system_event}. */
    @SuppressWarnings("unchecked")
    Map<String, Object> parse(String systemEvent) {
        if (systemEvent == null) {
            return null;
        }
        return json.readValue(systemEvent, Map.class);
    }

    static List<UUID> ids(Object value) {
        if (!(value instanceof Collection<?> values)) {
            return List.of();
        }
        return values.stream().map(v -> UUID.fromString(String.valueOf(v))).toList();
    }

    static UUID id(Object value) {
        return value == null ? null : UUID.fromString(String.valueOf(value));
    }

    private void room(UUID roomId, String type, Map<String, Object> payload, String dedupeKey) {
        repo.enqueue(ROOM, roomId, type, "group:" + roomId, write(payload), dedupeKey);
    }

    private void user(UUID userId, String type, Map<String, Object> payload, String dedupeKey) {
        repo.enqueue(USER, userId, type, "user:" + userId, write(payload), dedupeKey);
    }

    private String write(Map<String, Object> value) {
        return json.writeValueAsString(value);
    }
}
