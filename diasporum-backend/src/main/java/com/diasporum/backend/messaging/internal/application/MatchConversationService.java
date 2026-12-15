package com.diasporum.backend.messaging.internal.application;

import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The thread of a dating match. It is always separate from any personal thread of
 * the same two members, because that one names them.
 */
@Service
public class MatchConversationService {

    private final JdbcTemplate jdbc;

    public MatchConversationService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public UUID ensureMatchConversation(UUID userA, UUID userB, UUID matchId) {
        // The insert trigger orders the two participants.
        jdbc.update("INSERT INTO direct_conversations(participant_a_id,participant_b_id,"
                + "context_type,context_id,matchmaking_match_id,status,created_by)"
                + " VALUES(?,?,'MATCHMAKING_MATCH',?,?,'ACCEPTED',?)"
                + " ON CONFLICT (matchmaking_match_id) DO NOTHING",
                userA, userB, matchId, matchId, userA);
        return conversationIdForMatch(matchId).orElseThrow();
    }

    public Optional<UUID> conversationIdForMatch(UUID matchId) {
        return jdbc.query("SELECT id FROM direct_conversations WHERE matchmaking_match_id=?",
                (rs, i) -> rs.getObject("id", UUID.class), matchId)
                .stream().findFirst();
    }
}
