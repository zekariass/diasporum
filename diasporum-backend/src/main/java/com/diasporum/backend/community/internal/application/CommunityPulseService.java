package com.diasporum.backend.community.internal.application;

import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.social.SocialApi;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * "Community pulse" — a single aggregated read behind the feed's pulse card.
 * Members only (same gate as the member list): active members count, members
 * who are new to the platform (account created within the window), the next
 * published community event, and the count of still-open help requests.
 *
 * Reads {@code events}, {@code feed_posts}, {@code user_follows},
 * {@code user_blocks} and {@code user_privacy_settings} directly — the same
 * SQL-level cross-module read the ads module uses for promoted sources; those
 * tables' columns are owned by their modules' Flyway migrations.
 */
@Service
public class CommunityPulseService {

    private static final String NEW_MEMBER_WINDOW = "30 days";
    private static final int NEW_MEMBER_PREVIEW_LIMIT = 4;
    private static final int SUGGESTION_LIMIT = 3;
    /** Sample size pulled before profile filters — head-room so an inactive
     *  or incomplete profile in the random draw doesn't shrink the result. */
    private static final int SUGGESTION_SAMPLE = 12;

    private final JdbcTemplate jdbc;
    private final CommunityService community;
    private final IdentityApi identity;
    private final SocialApi social;

    public CommunityPulseService(JdbcTemplate jdbc, CommunityService community,
            IdentityApi identity, SocialApi social) {
        this.jdbc = jdbc;
        this.community = community;
        this.identity = identity;
        this.social = social;
    }

    /** Preview member shown in the "new to Diasporum" tile. */
    public record PulseMember(UUID userId, String username, String displayName,
            UUID avatarMediaId) {}

    /** Next published event in the community (null when none is scheduled). */
    public record PulseEvent(UUID id, String title, Instant startsAt,
            String locationName, String eventMode) {}

    /** A community member suggested for discovery. Never the viewer, never
     *  someone the viewer already follows (friends are a subset of that edge)
     *  and never a blocked pair. {@code followsYou} powers the "Follow back"
     *  label — they follow the viewer but the viewer doesn't follow back. */
    public record SuggestedMember(IdentityApi.ProfileSummary profile,
            boolean followsYou) {}

    public record CommunityPulse(int memberCount, int newMemberCount,
            List<PulseMember> newMembers, PulseEvent nextEvent,
            int openHelpRequestCount,
            List<SuggestedMember> suggestedMembers) {}

    private record NewMemberRow(UUID userId, Instant accountCreatedAt) {}

    private record SuggestionRow(UUID userId, boolean followsYou) {}

    public CommunityPulse pulse(UUID viewerId, UUID communityId) {
        return pulse(viewerId, communityId, java.util.Set.of());
    }

    /**
     * {@code excludedIds} keeps the suggestions tile fresh on refresh: ids the
     * client is already displaying are left out of the random draw. When the
     * remaining pool is empty (small community) the exclusion is ignored and a
     * fresh draw runs — showing the same faces beats showing nobody.
     */
    public CommunityPulse pulse(UUID viewerId, UUID communityId,
            java.util.Set<UUID> excludedIds) {
        if (!community.isActiveMember(viewerId, communityId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "NOT_A_MEMBER");
        }

        // Members of this community whose Diasporum account is recent — the
        // "new to the platform" tile (viewer excluded, blocks filtered).
        var recent = jdbc.query(
                "SELECT cm.user_id, u.created_at FROM community_memberships cm"
                        + " JOIN users u ON u.id = cm.user_id"
                        + " WHERE cm.community_id=? AND cm.status='ACTIVE'"
                        + " AND cm.user_id<>?"
                        + " AND u.created_at >= now() - interval '" + NEW_MEMBER_WINDOW + "'"
                        + " ORDER BY u.created_at DESC",
                (rs, i) -> new NewMemberRow(rs.getObject("user_id", UUID.class),
                        rs.getTimestamp("created_at").toInstant()),
                communityId, viewerId);
        var hidden = social.blockedWith(viewerId,
                recent.stream().map(NewMemberRow::userId).toList());
        var visible = recent.stream()
                .filter(r -> !hidden.contains(r.userId())).toList();
        // Counts are for every member; names only for those who see the member list.
        boolean names = community.seesMembers(viewerId, communityId);
        var newMembers = identity.profileSummaries(
                        visible.stream().limit(names ? NEW_MEMBER_PREVIEW_LIMIT : 0)
                                .map(NewMemberRow::userId).toList())
                .stream()
                .map(s -> new PulseMember(s.id(), s.username(), s.displayName(),
                        s.avatarMediaId()))
                .toList();

        var nextEvent = jdbc.query(
                "SELECT id,title,starts_at,location_name,event_mode::text AS event_mode"
                        + " FROM events WHERE community_id=? AND status='PUBLISHED'"
                        + " AND starts_at > now() ORDER BY starts_at LIMIT 1",
                (rs, i) -> new PulseEvent(rs.getObject("id", UUID.class),
                        rs.getString("title"),
                        rs.getTimestamp("starts_at").toInstant(),
                        rs.getString("location_name"), rs.getString("event_mode")),
                communityId).stream().findFirst().orElse(null);

        Integer openHelp = jdbc.queryForObject(
                "SELECT count(*) FROM feed_posts fp"
                        + " JOIN community_help_posts h ON h.post_id = fp.id"
                        + " WHERE fp.community_id=? AND fp.status='PUBLISHED'"
                        + " AND fp.deleted_at IS NULL AND NOT fp.is_sponsored"
                        + " AND h.help_kind='REQUEST' AND h.help_status='OPEN'",
                Integer.class, communityId);

        return new CommunityPulse(community.activeMemberCount(communityId),
                visible.size(), newMembers, nextEvent,
                openHelp == null ? 0 : openHelp,
                names ? suggestedMembers(viewerId, communityId, excludedIds) : List.of());
    }

    /**
     * "People to know" — a random draw of active community members the viewer
     * can still follow. Excludes the viewer, everyone the viewer already
     * follows (which covers friends — mutual follows are a strict subset),
     * blocked pairs in either direction, and members who turned followers
     * off. {@code ORDER BY random()} re-shuffles on every call so refresh
     * keeps yielding variety rather than a fixed ranking.
     */
    private List<SuggestedMember> suggestedMembers(UUID viewerId,
            UUID communityId, java.util.Set<UUID> excludedIds) {
        var rows = drawCandidates(viewerId, communityId, excludedIds);
        if (rows.isEmpty() && !excludedIds.isEmpty()) {
            rows = drawCandidates(viewerId, communityId, java.util.Set.of());
        }
        if (rows.isEmpty()) {
            return List.of();
        }
        var profiles = new java.util.HashMap<UUID, IdentityApi.ProfileSummary>();
        identity.profileSummaries(rows.stream().map(SuggestionRow::userId).toList())
                .forEach(p -> profiles.put(p.id(), p));
        var out = new java.util.ArrayList<SuggestedMember>();
        for (SuggestionRow r : rows) {
            var p = profiles.get(r.userId());
            if (p != null && p.profileCompleted() && "ACTIVE".equals(p.accountStatus())) {
                out.add(new SuggestedMember(p, r.followsYou()));
                if (out.size() == SUGGESTION_LIMIT) {
                    break;
                }
            }
        }
        return out;
    }

    /** Random sample of still-followable community members. */
    private List<SuggestionRow> drawCandidates(UUID viewerId, UUID communityId,
            java.util.Set<UUID> excludedIds) {
        var args = new java.util.ArrayList<Object>(List.of(
                viewerId, communityId, viewerId, viewerId, viewerId, viewerId));
        var excludeClause = "";
        if (!excludedIds.isEmpty()) {
            var ph = String.join(",",
                    java.util.Collections.nCopies(excludedIds.size(), "?::uuid"));
            excludeClause = " AND cm.user_id NOT IN (" + ph + ")";
            args.addAll(excludedIds);
        }
        args.add(SUGGESTION_SAMPLE);
        return jdbc.query(
                "SELECT cm.user_id,"
                        + " EXISTS(SELECT 1 FROM user_follows f"
                        + " WHERE f.follower_user_id=cm.user_id"
                        + " AND f.followed_user_id=?) AS follows_you"
                        + " FROM community_memberships cm"
                        + " WHERE cm.community_id=? AND cm.status='ACTIVE'"
                        + " AND cm.user_id<>?"
                        + " AND NOT EXISTS (SELECT 1 FROM user_follows f"
                        + " WHERE f.follower_user_id=? AND f.followed_user_id=cm.user_id)"
                        + " AND NOT EXISTS (SELECT 1 FROM user_blocks b"
                        + " WHERE (b.blocker_user_id=? AND b.blocked_user_id=cm.user_id)"
                        + " OR (b.blocked_user_id=? AND b.blocker_user_id=cm.user_id))"
                        + " AND COALESCE((SELECT ups.allow_followers"
                        + " FROM user_privacy_settings ups WHERE ups.user_id=cm.user_id),true)"
                        + excludeClause
                        + " ORDER BY random() LIMIT ?",
                (rs, i) -> new SuggestionRow(rs.getObject("user_id", UUID.class),
                        rs.getBoolean("follows_you")),
                args.toArray());
    }
}
