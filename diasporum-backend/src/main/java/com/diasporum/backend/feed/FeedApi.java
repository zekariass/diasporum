package com.diasporum.backend.feed;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Public API of the feed module: post metadata, visibility checks, and
 * engagement counts for other modules. Never {@code feed.internal.*}.
 * Feed owns posts/reels/help/polls; external categories (events, jobs, etc.)
 * are referenced by their source modules — not duplicated here.
 */
public interface FeedApi {

    /** Public-safe post view — no internals. */
    Optional<PostView> post(UUID postId);

    List<PostView> posts(java.util.Collection<UUID> postIds);

    /** True if {@code viewer} may see the post (exists, published, visible,
     * not blocked/muted by viewer's relationship). */
    boolean canView(UUID viewerId, UUID postId);

    int commentCount(UUID postId);

    int reactionCount(UUID postId);

    /**
     * Lifecycle status of a Community Help post (OPEN/PAUSED/RESOLVED/CLOSED/
     * EXPIRED), applying the same lazy expiry as the feed endpoint. Empty when
     * the post does not exist or is not a COMMUNITY_HELP post. Used by the
     * messaging module to authorize COMMUNITY_HELP_POST conversations.
     */
    Optional<String> helpStatus(UUID postId);

    /**
     * Hidden backing post for a dedicated ad creative: {@code is_sponsored}
     * means it never appears in an organic listing, but it is still a real post
     * that viewers can open and engage with (reactions, comments, shares,
     * saves). Owned by the ads module — no posting billing, module gates or
     * moderation restrictions apply (ads is already paid and review-gated).
     *
     * @return the new post id — stored on {@code ad_creatives.feed_post_id}
     */
    UUID createSponsoredPost(UUID authorId, String title, String body,
            String linkUrl, List<UUID> mediaIds);

    /** Syncs a backing post after its creative was edited (text, link, media). */
    void updateSponsoredPost(UUID postId, String title, String body,
            String linkUrl, List<UUID> mediaIds);

    /** Soft-deletes a backing post when its creative is archived or removed. */
    void deleteSponsoredPost(UUID postId);

    record PostView(UUID id, UUID authorId, UUID communityId, UUID countryId,
            String postType, String status, String visibilityScope,
            String title, String body, java.time.Instant publishedAt) {
    }
}
