package com.diasporum.backend.messaging.internal.application;

import com.diasporum.backend.messaging.MatchIdentityProvider;
import com.diasporum.backend.messaging.internal.realtime.RealtimeGateway;
import com.diasporum.backend.messaging.internal.realtime.RealtimePublishException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * M4 — Ephemeral typing indicators. Events are published directly through
 * the {@link RealtimeGateway} (bypassing the transactional outbox) because
 * they are ephemeral and must never be persisted or replayed. Authorization
 * is enforced server-side before any publish: the actor must be an active
 * participant, conversations must be ACCEPTED, and the user identity in the
 * event is always set by the backend — clients cannot impersonate other
 * participants.
 */
@Service
public class TypingService {

    private static final Logger log = LoggerFactory.getLogger(TypingService.class);

    private final JdbcTemplate jdbc;
    private final RealtimeGateway realtime;
    private final MessagingService messaging;
    private final MatchIdentityProvider matchIdentities;

    public TypingService(JdbcTemplate jdbc, RealtimeGateway realtime, MessagingService messaging,
            MatchIdentityProvider matchIdentities) {
        this.matchIdentities = matchIdentities;
        this.jdbc = jdbc;
        this.realtime = realtime;
        this.messaging = messaging;
    }

    /**
     * Publishes a TYPING_STARTED or TYPING_STOPPED event to all other
     * participants' personal user channels. Validates that the actor is an
     * active participant in an ACCEPTED conversation before publishing.
     *
     * @param actor          authenticated user
     * @param conversationId target conversation
     * @param typing         true = started, false = stopped
     */
    public void publishTyping(UUID actor, UUID conversationId, boolean typing) {
        // Verify conversation is ACCEPTED (no typing in REQUESTED/DECLINED).
        String status = jdbc.query(
                "SELECT status::text FROM direct_conversations WHERE id=?",
                (rs, i) -> rs.getString(1), conversationId)
                .stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "CONVERSATION_NOT_FOUND"));
        if (!"ACCEPTED".equals(status)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "TYPING_NOT_ALLOWED_IN_NON_ACCEPTED_CONVERSATION");
        }

        // Verify actor is a participant.
        Set<UUID> allParticipants = messaging.conversationParticipantUserIds(conversationId);
        if (!allParticipants.contains(actor)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "NOT_CONVERSATION_PARTICIPANT");
        }
        if (!realtime.isUsable()) {
            return; // Realtime disabled — silently skip (REST still works).
        }

        // The payload user is the side's canonical identity - the business
        // representative for business actors - so a staff member's personal
        // user id is never broadcast as the "typing" party.
        UUID[] identity = messaging.participantIdentityOf(actor, conversationId);
        if (identity == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "NOT_CONVERSATION_PARTICIPANT");
        }
        String eventName = typing ? "TYPING_STARTED" : "TYPING_STOPPED";
        boolean dating = messaging.isDatingConversation(conversationId);

        // Publish to every OTHER participant's personal channel.
        for (UUID recipientId : allParticipants) {
            if (recipientId.equals(actor)) continue;
            // A match knows the typist only by their dating handle.
            UUID typist = dating ? matchIdentities.handle(recipientId, identity[0]) : identity[0];
            Map<String, Object> payload = identity[1] == null
                    ? Map.of("type", eventName,
                            "conversationId", conversationId.toString(),
                            "userId", typist.toString())
                    : Map.of("type", eventName,
                            "conversationId", conversationId.toString(),
                            "userId", typist.toString(),
                            "businessAccountId", identity[1].toString());
            try {
                realtime.publish(RealtimeGateway.userChannel(recipientId), eventName, payload);
            } catch (RealtimePublishException e) {
                log.warn("typing publish to user:{} failed: {}", recipientId, e.getMessage());
            }
        }
    }
}
