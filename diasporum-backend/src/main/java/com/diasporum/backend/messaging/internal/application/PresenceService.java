package com.diasporum.backend.messaging.internal.application;

import com.diasporum.backend.messaging.MatchIdentityProvider;
import com.diasporum.backend.messaging.internal.realtime.RealtimeGateway;
import com.diasporum.backend.messaging.internal.realtime.RealtimePublishException;
import com.diasporum.backend.social.SocialApi;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * M4 — Online/offline presence. Clients send periodic POST heartbeats;
 * the backend tracks last-seen timestamps in memory and publishes
 * PRESENCE_ONLINE/PRESENCE_OFFLINE to conversation partners' personal
 * user channels. Presence is ephemeral — no PostgreSQL writes.
 *
 * <p>The scheduled expiry task runs every 30 s and evicts users whose
 * last heartbeat is older than {@code presenceTimeoutSeconds} (default 60 s).
 * PRESENCE_OFFLINE is published to all their accepted conversation partners
 * when they are evicted.
 */
@Service
public class PresenceService {

    private static final Logger log = LoggerFactory.getLogger(PresenceService.class);

    private final PresenceTracker tracker;
    private final RealtimeGateway realtime;
    private final MessagingService messaging;
    private final MessagingProperties props;
    private final SocialApi social;
    private final com.diasporum.backend.businessaccounts.BusinessAccountsApi businesses;
    private final JdbcTemplate jdbc;
    private final MatchIdentityProvider matchIdentities;

    public PresenceService(PresenceTracker tracker, RealtimeGateway realtime,
            MessagingService messaging, MessagingProperties props,
            SocialApi social,
            com.diasporum.backend.businessaccounts.BusinessAccountsApi businesses,
            JdbcTemplate jdbc, MatchIdentityProvider matchIdentities) {
        this.matchIdentities = matchIdentities;
        this.social = social;
        this.tracker = tracker;
        this.realtime = realtime;
        this.messaging = messaging;
        this.props = props;
        this.businesses = businesses;
        this.jdbc = jdbc;
    }

    /**
     * Records a heartbeat for the authenticated user. If the user was
     * previously absent (first heartbeat or returning after timeout), publishes
     * PRESENCE_ONLINE to all their accepted conversation partners.
     */
    public void heartbeat(UUID userId) {
        boolean wasAbsent = tracker.heartbeat(userId);
        if (wasAbsent && realtime.isUsable()) {
            publishPresence(userId, true);
        }
    }

    /**
     * Explicit offline notification — called on sign-out or app background.
     * Removes the user from the tracker and publishes PRESENCE_OFFLINE.
     */
    public void goOffline(UUID userId) {
        boolean wasTracked = tracker.remove(userId);
        if (wasTracked && realtime.isUsable()) {
            publishPresence(userId, false);
        }
    }

    /**
     * Returns whether the given user is currently tracked as online.
     * Used by the presence REST endpoint so mobile can query initial state.
     */
    public boolean isOnline(UUID userId) {
        return tracker.isTracked(userId);
    }

    /**
     * Online state keyed by each side's canonical identity — the participant
     * user for personal sides, the business representative for business
     * sides (a business is "online" when any messaging-capable member is).
     * Keying by the canonical identity keeps staff member ids out of the
     * response entirely. A participant blocked with the actor (either
     * direction) is always reported offline so presence cannot leak across
     * a block.
     */
    public Map<String, Boolean> conversationPresence(UUID actor, UUID conversationId) {
        Set<UUID> participants = messaging.conversationParticipantUserIds(conversationId);
        if (!participants.contains(actor)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "NOT_CONVERSATION_PARTICIPANT");
        }
        var side = jdbc.query("SELECT participant_a_id,"
                        + "participant_a_business_account_id,participant_b_id,"
                        + "participant_b_business_account_id"
                        + " FROM direct_conversations WHERE id=?",
                (rs, i) -> new UUID[]{rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class)},
                conversationId).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "CONVERSATION_NOT_FOUND"));
        Set<UUID> canonical = new java.util.HashSet<>(
                java.util.List.of(side[0], side[2]));
        canonical.removeIf(java.util.Objects::isNull);
        Set<UUID> blocked = social.blockedWith(actor, canonical);
        boolean dating = messaging.isDatingConversation(conversationId);
        Map<String, Boolean> out = new java.util.LinkedHashMap<>();
        for (int k = 0; k < 2; k++) {
            UUID user = side[k * 2];
            UUID biz = side[k * 2 + 1];
            if (user == null) {
                continue;
            }
            if (biz == null) {
                // In a dating chat the other member is keyed by the viewer's handle.
                UUID key = dating && !user.equals(actor)
                        ? matchIdentities.handle(actor, user) : user;
                out.put(key.toString(),
                        !blocked.contains(user) && tracker.isTracked(user));
            } else {
                boolean online = !blocked.contains(user)
                        && businesses.messagingMemberIds(biz).stream()
                                .anyMatch(tracker::isTracked);
                out.put(user.toString(), online);
            }
        }
        return out;
    }

    /** Scheduled expiry: evict stale users and publish PRESENCE_OFFLINE. */
    @Scheduled(fixedDelayString = "${diasporum.messaging.presence-check-interval:PT30S}")
    public void expireStalePresence() {
        Instant cutoff = Instant.now().minusSeconds(props.presenceTimeoutSeconds());
        Set<UUID> expired = tracker.expiredBefore(cutoff);
        for (UUID userId : expired) {
            tracker.remove(userId);
            if (realtime.isUsable()) {
                publishPresence(userId, false);
            }
        }
    }

    private void publishPresence(UUID userId, boolean online) {
        Set<UUID> partners;
        Set<UUID> matches;
        try {
            partners = messaging.acceptedConversationPartnerIds(userId);
            matches = messaging.datingPartnerIds(userId);
        } catch (Exception e) {
            log.warn("presence partner lookup failed for {}: {}", userId, e.getMessage());
            return;
        }
        for (UUID partnerId : partners) {
            publish(partnerId, userId, online);
        }
        // A match only learns that their handle is online, never which member it is.
        for (UUID datingPartner : matches) {
            publish(datingPartner, matchIdentities.handle(datingPartner, userId), online);
        }
    }

    private void publish(UUID recipientId, UUID shownId, boolean online) {
        String eventName = online ? "PRESENCE_ONLINE" : "PRESENCE_OFFLINE";
        try {
            realtime.publish(RealtimeGateway.userChannel(recipientId), eventName, Map.of(
                    "type", eventName,
                    "userId", shownId.toString(),
                    "online", online));
        } catch (RealtimePublishException e) {
            log.warn("presence publish to user:{} failed: {}", recipientId, e.getMessage());
        }
    }
}
