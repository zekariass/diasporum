package com.diasporum.backend.social.internal.application;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.media.MediaApi;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.social.SocialApi.RelationshipView;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Follow, durable friendship and block logic. Mutual-follow state remains
 * independent from the canonical friendships pair. */
@Service
public class SocialService {

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;
    private final MediaApi media;
    private final NotificationsApi notifications;
    private final BillingApi billing;

    public SocialService(JdbcTemplate jdbc, IdentityApi identity, MediaApi media,
            NotificationsApi notifications, BillingApi billing) {
        this.billing = billing;
        this.jdbc = jdbc;
        this.identity = identity;
        this.media = media;
        this.notifications = notifications;
    }

    private boolean exists(String sql, Object... args) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(" + sql + ")",
                Boolean.class, args));
    }

    private void requireTarget(UUID target) {
        identity.profileSummary(target).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
    }

    private boolean blockedEither(UUID a, UUID b) {
        return exists("SELECT 1 FROM user_blocks WHERE"
                + " (blocker_user_id=? AND blocked_user_id=?)"
                + " OR (blocker_user_id=? AND blocked_user_id=?)", a, b, b, a);
    }

    private void requireNotBlocked(UUID actor, UUID target, String op) {
        if (blockedEither(actor, target)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, op + "_BLOCKED");
        }
    }

    private void requireNotSelf(UUID a, UUID b, String op) {
        if (a.equals(b)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, op + "_SELF");
        }
    }

    // Privacy row is trigger-created; a missing row falls back to the schema
    // default (allow_followers DEFAULT true) rather than making the user unfollowable.
    private void requireFollowersAllowed(UUID target) {
        List<Boolean> rows = jdbc.queryForList(
                "SELECT allow_followers FROM user_privacy_settings WHERE user_id=?",
                Boolean.class, target);
        if (!rows.isEmpty() && Boolean.FALSE.equals(rows.get(0))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FOLLOW_NOT_ALLOWED");
        }
    }

    // ---- follows ----

    @Transactional
    public void follow(UUID actor, UUID target) {
        requireNotSelf(actor, target, "FOLLOW");
        requireTarget(target);
        requireNotBlocked(actor, target, "FOLLOW");
        requireFollowersAllowed(target);
        if (insertFollow(actor, target)) {
            // Same durable notification path every other module uses. The dedupe
            // key is per pair, so unfollow/refollow cycles cannot spam the target.
            String name = identity.profileSummary(actor)
                    .map(p -> p.displayName() != null ? p.displayName() : p.username())
                    .filter(n -> n != null && !n.isBlank())
                    .orElse("Someone");
            notifications.notifyFrom(actor, target, "FOLLOW", "New follower",
                    name + " started following you", "USER", actor,
                    "follow:" + actor + ":" + target);
        }
    }

    private boolean insertFollow(UUID follower, UUID followed) {
        // ON CONFLICT keeps the transaction healthy — a caught duplicate-key
        // error would abort the whole PostgreSQL transaction (25P02).
        return jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id)"
                + " VALUES(?,?) ON CONFLICT DO NOTHING", follower, followed) > 0;
    }

    public void unfollow(UUID actor, UUID target) {
        jdbc.update("DELETE FROM user_follows WHERE follower_user_id=?"
                + " AND followed_user_id=?", actor, target);
    }

    public boolean isFollowing(UUID a, UUID b) {
        return exists("SELECT 1 FROM user_follows WHERE follower_user_id=?"
                + " AND followed_user_id=?", a, b);
    }

    public List<UUID> followers(UUID userId, int page, int size) {
        return jdbc.queryForList("SELECT follower_user_id FROM user_follows WHERE"
                + " followed_user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?",
                UUID.class, userId, size, page * size);
    }

    public List<UUID> following(UUID userId, int page, int size) {
        return jdbc.queryForList("SELECT followed_user_id FROM user_follows WHERE"
                + " follower_user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?",
                UUID.class, userId, size, page * size);
    }

    public int followerCount(UUID userId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM user_follows WHERE"
                + " followed_user_id=?", Integer.class, userId);
        return n == null ? 0 : n;
    }

    public int followingCount(UUID userId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM user_follows WHERE"
                + " follower_user_id=?", Integer.class, userId);
        return n == null ? 0 : n;
    }

    // ---- durable friendships and independent mutual-follow state ----
    // Friendships are created only by matchmaking (a mutual match is the
    // consent); people-to-people connection is follow / follow back ("mutual").

    public boolean isFriend(UUID a, UUID b) {
        return exists("SELECT 1 FROM friendships WHERE user_a_id=least(?::uuid,?::uuid)"
                + " AND user_b_id=greatest(?::uuid,?::uuid)", a, b, a, b);
    }

    public List<UUID> friends(UUID userId, int page, int size) {
        return jdbc.queryForList("SELECT CASE WHEN user_a_id=? THEN user_b_id"
                + " ELSE user_a_id END FROM friendships"
                + " WHERE user_a_id=? OR user_b_id=? ORDER BY created_at DESC"
                + " LIMIT ? OFFSET ?",
                UUID.class, userId, userId, userId, size, page * size);
    }

    public int friendCount(UUID userId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM friendships"
                + " WHERE user_a_id=? OR user_b_id=?", Integer.class, userId, userId);
        return n == null ? 0 : n;
    }

    /** Creates exactly one durable pair without creating or removing follows. */
    @Transactional
    public void establishMatchmakingFriendship(UUID a, UUID b) {
        requireNotSelf(a, b, "FRIEND");
        requireTarget(a);
        requireTarget(b);
        requireNotBlocked(a, b, "FRIEND");
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended("
                + "least(?::text,?::text)||':'||greatest(?::text,?::text),0))", rs -> null,
                a.toString(), b.toString(), a.toString(), b.toString());
        jdbc.update("INSERT INTO friendships(user_a_id,user_b_id)"
                + " VALUES(least(?::uuid,?::uuid),greatest(?::uuid,?::uuid))"
                + " ON CONFLICT(user_a_id,user_b_id) DO NOTHING", a, b, a, b);
    }

    // ---- blocks ----

    @Transactional
    public void block(UUID actor, UUID target) {
        requireNotSelf(actor, target, "BLOCK");
        requireTarget(target);
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id)"
                + " VALUES(?,?) ON CONFLICT DO NOTHING", actor, target);
        // The database block trigger also severs follows and durable friendship.
        jdbc.update("DELETE FROM user_follows WHERE (follower_user_id=? AND"
                + " followed_user_id=?) OR (follower_user_id=? AND followed_user_id=?)",
                actor, target, target, actor);
    }

    /** Reason marking blocks made from anonymous dating; hidden from named block lists. */
    public static final String MATCHMAKING_BLOCK_REASON = "MATCHMAKING_ANONYMOUS";

    @Transactional
    public void blockFromMatchmaking(UUID actor, UUID target) {
        requireNotSelf(actor, target, "BLOCK");
        requireTarget(target);
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id,reason)"
                + " VALUES(?,?,?) ON CONFLICT DO NOTHING", actor, target, MATCHMAKING_BLOCK_REASON);
        jdbc.update("DELETE FROM user_follows WHERE (follower_user_id=? AND"
                + " followed_user_id=?) OR (follower_user_id=? AND followed_user_id=?)",
                actor, target, target, actor);
    }

    public List<UUID> matchmakingBlocked(UUID actor, int limit) {
        return jdbc.queryForList("SELECT blocked_user_id FROM user_blocks WHERE blocker_user_id=?"
                + " AND reason=? ORDER BY created_at DESC LIMIT ?", UUID.class, actor,
                MATCHMAKING_BLOCK_REASON, limit);
    }

    public void unblock(UUID actor, UUID target) {
        jdbc.update("DELETE FROM user_blocks WHERE blocker_user_id=?"
                + " AND blocked_user_id=?", actor, target);
    }

    public boolean isBlockedByMe(UUID viewer, UUID target) {
        return exists("SELECT 1 FROM user_blocks WHERE blocker_user_id=?"
                + " AND blocked_user_id=?", viewer, target);
    }

    public List<UUID> blocked(UUID userId, int page, int size) {
        // Dating blocks are excluded: this list is shown with names and avatars.
        return jdbc.queryForList("SELECT blocked_user_id FROM user_blocks WHERE"
                + " blocker_user_id=? AND reason IS DISTINCT FROM ?"
                + " ORDER BY created_at DESC LIMIT ? OFFSET ?",
                UUID.class, userId, MATCHMAKING_BLOCK_REASON, size, page * size);
    }

    // ---- queries ----

    public boolean canInteract(UUID a, UUID b) {
        return !blockedEither(a, b);
    }

    public java.util.Set<UUID> blockedWith(UUID viewer, java.util.Collection<UUID> candidates) {
        if (candidates == null || candidates.isEmpty()) {
            return java.util.Set.of();
        }
        String ph = String.join(",", java.util.Collections.nCopies(candidates.size(), "?::uuid"));
        var args = new java.util.ArrayList<Object>(candidates.size() * 2 + 3);
        args.add(viewer);
        args.add(viewer);
        args.add(viewer);
        args.addAll(candidates);
        args.addAll(candidates);
        return new java.util.HashSet<>(jdbc.queryForList(
                "SELECT DISTINCT CASE WHEN blocker_user_id=? THEN blocked_user_id"
                        + " ELSE blocker_user_id END AS other FROM user_blocks"
                        + " WHERE (blocker_user_id=? OR blocked_user_id=?)"
                        + " AND (blocker_user_id IN (" + ph + ") OR blocked_user_id IN (" + ph + "))",
                UUID.class, args.toArray()));
    }

    public java.util.List<UUID> followingIds(UUID viewer) {
        return following(viewer, 0, 1000);
    }

    public RelationshipView relationship(UUID viewer, UUID target) {
        boolean f = isFollowing(viewer, target);
        boolean fb = isFollowing(target, viewer);
        return new RelationshipView(f, fb, f && fb, isFriend(viewer, target),
                isBlockedByMe(viewer, target));
    }

    /** Upper bound on targets per batched relationship lookup (one list page). */
    public static final int MAX_RELATIONSHIP_BATCH = 100;

    /**
     * Batched relationship flags — four set queries regardless of the batch
     * size, mirroring {@link #blockedWith}. Blocked-BY stays undisclosed: a
     * target who blocked the viewer simply reports no edges (follow edges are
     * severed by the block anyway).
     */
    public java.util.Map<UUID, RelationshipView> relationships(UUID viewer,
            java.util.Collection<UUID> targets) {
        var ids = new java.util.LinkedHashSet<UUID>(targets == null ? List.of() : targets);
        ids.remove(viewer);
        if (ids.isEmpty()) {
            return java.util.Map.of();
        }
        if (ids.size() > MAX_RELATIONSHIP_BATCH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TOO_MANY_IDS");
        }
        String ph = String.join(",", java.util.Collections.nCopies(ids.size(), "?::uuid"));
        var following = idSet("SELECT followed_user_id FROM user_follows"
                + " WHERE follower_user_id=? AND followed_user_id IN (" + ph + ")", viewer, ids);
        var followedBy = idSet("SELECT follower_user_id FROM user_follows"
                + " WHERE followed_user_id=? AND follower_user_id IN (" + ph + ")", viewer, ids);
        var blockedByMe = idSet("SELECT blocked_user_id FROM user_blocks"
                + " WHERE blocker_user_id=? AND blocked_user_id IN (" + ph + ")", viewer, ids);
        var friendArgs = new java.util.ArrayList<Object>();
        friendArgs.add(viewer);
        friendArgs.add(viewer);
        friendArgs.addAll(ids);
        friendArgs.add(viewer);
        friendArgs.addAll(ids);
        var friends = new java.util.HashSet<>(jdbc.queryForList(
                "SELECT CASE WHEN user_a_id=? THEN user_b_id ELSE user_a_id END"
                        + " FROM friendships WHERE (user_a_id=? AND user_b_id IN (" + ph + "))"
                        + " OR (user_b_id=? AND user_a_id IN (" + ph + "))",
                UUID.class, friendArgs.toArray()));
        var out = new java.util.LinkedHashMap<UUID, RelationshipView>();
        for (UUID id : ids) {
            boolean f = following.contains(id);
            boolean fb = followedBy.contains(id);
            out.put(id, new RelationshipView(f, fb, f && fb, friends.contains(id),
                    blockedByMe.contains(id)));
        }
        return out;
    }

    private java.util.Set<UUID> idSet(String sql, UUID viewer, java.util.Collection<UUID> ids) {
        var args = new java.util.ArrayList<Object>(ids.size() + 1);
        args.add(viewer);
        args.addAll(ids);
        return new java.util.HashSet<>(jdbc.queryForList(sql, UUID.class, args.toArray()));
    }

    // ---- people views ----

    /** Another member's public profile card as the viewer may see it. */
    public record ProfileView(IdentityApi.ProfileSummary profile, int followerCount,
            int followingCount, RelationshipView relationship, boolean premiumBadge) {
    }

    /**
     * Profile card for {@code target}. A target who blocked the viewer — or an
     * inactive account — is indistinguishable from a missing one (404), so the
     * block is never disclosed; a target the viewer blocked stays visible so it
     * can be unblocked.
     */
    public ProfileView profileView(UUID viewer, UUID target) {
        var profile = identity.profileSummary(target)
                .filter(p -> "ACTIVE".equals(p.accountStatus()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "USER_NOT_FOUND"));
        if (!viewer.equals(target) && isBlockedByMe(target, viewer)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND");
        }
        var relationship = viewer.equals(target)
                ? new RelationshipView(false, false, false, false, false)
                : relationship(viewer, target);
        return new ProfileView(profile, followerCount(target), followingCount(target),
                relationship, billing.premiumBadgeHolders(List.of(target)).contains(target));
    }

    /** A suggested person: shared connections and whether they already follow the viewer. */
    public record Suggestion(IdentityApi.ProfileSummary profile, int mutualCount,
            boolean followsYou) {
    }

    /**
     * "People you may know" from the follow graph: users who follow the viewer
     * but are not followed back come first, then users followed by the people
     * the viewer follows, ranked by how many of them do. Already-followed users,
     * the viewer, blocked pairs (either direction) and inactive accounts are
     * excluded.
     */
    public List<Suggestion> suggestions(UUID viewer, int size) {
        int limit = size <= 0 ? 10 : Math.min(size, 30);
        var rows = jdbc.query("WITH mine AS (SELECT followed_user_id AS id FROM user_follows"
                        + " WHERE follower_user_id=?),"
                        + " cand AS ("
                        + "  SELECT f.followed_user_id AS id, 1 AS mutual, false AS follows_me"
                        + "  FROM user_follows f JOIN mine m ON m.id=f.follower_user_id"
                        + "  UNION ALL"
                        + "  SELECT follower_user_id, 0, true FROM user_follows"
                        + "  WHERE followed_user_id=?)"
                        + " SELECT c.id, sum(c.mutual)::int AS mutuals, bool_or(c.follows_me) AS fm"
                        + " FROM cand c WHERE c.id<>?"
                        + " AND NOT EXISTS (SELECT 1 FROM mine m WHERE m.id=c.id)"
                        + " AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE"
                        + "  (b.blocker_user_id=? AND b.blocked_user_id=c.id)"
                        + "  OR (b.blocker_user_id=c.id AND b.blocked_user_id=?))"
                        + " GROUP BY c.id ORDER BY bool_or(c.follows_me) DESC,"
                        + " sum(c.mutual) DESC, c.id LIMIT ?",
                (rs, i) -> new Object[]{rs.getObject("id", UUID.class),
                        rs.getInt("mutuals"), rs.getBoolean("fm")},
                viewer, viewer, viewer, viewer, viewer, limit * 2);
        if (rows.isEmpty()) {
            return List.of();
        }
        var profiles = new java.util.HashMap<UUID, IdentityApi.ProfileSummary>();
        identity.profileSummaries(rows.stream().map(r -> (UUID) r[0]).toList())
                .forEach(p -> profiles.put(p.id(), p));
        var out = new java.util.ArrayList<Suggestion>();
        for (Object[] r : rows) {
            var p = profiles.get((UUID) r[0]);
            if (p != null && "ACTIVE".equals(p.accountStatus()) && out.size() < limit) {
                out.add(new Suggestion(p, (Integer) r[1], (Boolean) r[2]));
            }
        }
        return out;
    }

    // ---- profile media ----

    /** Block-checked download URL for {@code target}'s avatar — the parent-
     * authorized path for profile photos (generic /media URLs are owner-only). */
    public String avatarDownloadUrl(UUID requester, UUID target) {
        requireNotBlocked(requester, target, "AVATAR");
        UUID avatarMediaId = identity.profileSummary(target)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "USER_NOT_FOUND"))
                .avatarMediaId();
        if (avatarMediaId == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "AVATAR_NOT_FOUND");
        }
        return media.authorizedDownloadUrl(avatarMediaId);
    }
}


