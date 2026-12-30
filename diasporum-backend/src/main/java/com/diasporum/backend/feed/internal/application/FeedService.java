package com.diasporum.backend.feed.internal.application;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.events.EventsApi;
import com.diasporum.backend.feed.internal.api.rest.PollResponses.PollOptionResponse;
import com.diasporum.backend.feed.internal.api.rest.PollResponses.PollResponse;
import com.diasporum.backend.feed.internal.api.rest.PollResponses.ResultsVisibility;
import com.diasporum.backend.feed.internal.domain.PollRules;
import com.diasporum.backend.identity.IdentityApi;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.diasporum.backend.media.MediaApi;
import com.diasporum.backend.moderation.ModerationApi;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.social.SocialApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Feed core: post lifecycle (GENERAL/ANNOUNCEMENT/REEL/COMMUNITY_HELP/POLL +
 * remaining feed_posts types), comments, reactions, saves, view tracking and
 * unified feed composition. External content categories stay with their
 * source modules — the feed item id is an opaque {@code TYPE:uuid} reference.
 */
@Service
public class FeedService {

    private static final Set<String> POST_TYPES = Set.of("GENERAL", "ANNOUNCEMENT",
            "RECOMMENDATION", "RESOURCE", "WARNING", "OPPORTUNITY", "EVENT_NOTICE",
            "POLL", "REEL", "COMMUNITY_HELP");
    private static final Set<String> VISIBILITIES = Set.of("COMMUNITY", "COUNTRY");
    private static final Set<String> REACTIONS = Set.of("LIKE", "LOVE", "HELPFUL",
            "SUPPORT", "THANKS");
    private static final Set<String> SHARE_TARGETS = Set.of("COPY_LINK",
            "IN_APP", "SYSTEM_SHARE");
    private static final Set<String> HELP_KINDS = Set.of("REQUEST", "OFFER");
    private static final Set<String> OPEN_HELP_TRANSITIONS = Set.of("PAUSED",
            "RESOLVED", "CLOSED");
    private static final Set<String> TARGET_MODES = Set.of("SINGLE_COMMUNITY",
            "SELECTED_COMMUNITIES", "ALL_SAME_ORIGIN", "ALL_SAME_CURRENT_COUNTRY");
    private static final java.util.regex.Pattern CTA_URL =
            java.util.regex.Pattern.compile("^https?://.*",
                    java.util.regex.Pattern.CASE_INSENSITIVE);
    private static final int DEFAULT_PAGE = 20;
    private static final int MAX_PAGE = 50;

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;
    private final CommunityApi community;
    private final SocialApi social;
    private final MediaApi media;
    private final TaxonomyApi taxonomy;
    private final ModerationApi moderation;
    private final BillingApi billing;
    private final NotificationsApi notifications;
    private final EventsApi eventsApi;
    private static final java.util.regex.Pattern HASHTAG =
            java.util.regex.Pattern.compile("#([\\p{L}\\p{N}_]{2,50})");
    private static final java.util.regex.Pattern TAG_KEY_OK =
            java.util.regex.Pattern.compile("[\\p{L}\\p{N}_]+");

    private final int pollCreatePerHour;
    private final int pollVotePerMinute;
    private final int tagMaxPerPost;
    private final int tagMaxLength;
    private final int tagCreatePerHour;
    private final int maxAttachments;

    public FeedService(JdbcTemplate jdbc, IdentityApi identity,
            CommunityApi community, SocialApi social, MediaApi media,
            TaxonomyApi taxonomy, ModerationApi moderation, BillingApi billing,
            NotificationsApi notifications, EventsApi eventsApi,
            @Value("${diasporum.feed.polls.create-per-hour:10}") int pollCreatePerHour,
            @Value("${diasporum.feed.polls.vote-per-minute:120}") int pollVotePerMinute,
            @Value("${diasporum.feed.tags.max-per-post:10}") int tagMaxPerPost,
            @Value("${diasporum.feed.tags.max-length:50}") int tagMaxLength,
            @Value("${diasporum.feed.tags.create-per-hour:60}") int tagCreatePerHour,
            @Value("${diasporum.feed.max-attachments:10}") int maxAttachments) {
        this.jdbc = jdbc;
        this.identity = identity;
        this.community = community;
        this.social = social;
        this.media = media;
        this.taxonomy = taxonomy;
        this.moderation = moderation;
        this.billing = billing;
        this.notifications = notifications;
        this.eventsApi = eventsApi;
        this.pollCreatePerHour = Math.max(1, pollCreatePerHour);
        this.pollVotePerMinute = Math.max(1, pollVotePerMinute);
        this.tagMaxPerPost = Math.max(1, tagMaxPerPost);
        this.tagMaxLength = Math.min(50, Math.max(2, tagMaxLength));
        this.tagCreatePerHour = Math.max(1, tagCreatePerHour);
        this.maxAttachments = Math.max(1, maxAttachments);
    }

    // =================== row types ===================

    public record PostRow(UUID id, UUID authorId, UUID communityId,
            UUID countryId, String postType, String status, String scope,
            String title, String body, String linkUrl, UUID categoryId,
            boolean commentsEnabled,
            int commentCount, int reactionCount, int shareCount,
            Instant publishedAt, Instant createdAt, String targetMode,
            UUID authorOriginCountryId, UUID authorCurrentCountryId,
            String ctaLabel, String ctaUrl, boolean sponsored) {
    }

    public record CommentRow(UUID id, UUID postId, UUID authorId,
            UUID parentId, String body, Instant createdAt) {
    }

    private static PostRow post(java.sql.ResultSet rs, int i)
            throws java.sql.SQLException {
        return new PostRow(rs.getObject("id", UUID.class),
                rs.getObject("author_id", UUID.class),
                rs.getObject("community_id", UUID.class),
                rs.getObject("country_id", UUID.class),
                rs.getString("post_type"), rs.getString("status"),
                rs.getString("visibility_scope"), rs.getString("title"),
                rs.getString("body"), rs.getString("link_url"),
                rs.getObject("category_id", UUID.class),
                rs.getBoolean("comments_enabled"),
                rs.getInt("comment_count"), rs.getInt("reaction_count"),
                rs.getInt("share_count"),
                ts(rs, "published_at"), ts(rs, "created_at"),
                rs.getString("target_mode"),
                rs.getObject("author_origin_country_id", UUID.class),
                rs.getObject("author_current_country_id", UUID.class),
                rs.getString("cta_label"), rs.getString("cta_url"),
                rs.getBoolean("is_sponsored"));
    }

    private static Instant ts(java.sql.ResultSet rs, String col)
            throws java.sql.SQLException {
        var t = rs.getTimestamp(col);
        return t == null ? null : t.toInstant();
    }

    /** Purposes attachable to ordinary posts. */
    private static final Set<String> FEED_PURPOSES = Set.of(
            "FEED_IMAGE", "FEED_VIDEO", "FEED_AUDIO", "DOCUMENT");
    /** Sponsored backing posts additionally accept AD_CREATIVE uploads. */
    private static final Set<String> AD_PURPOSES = Set.of(
            "FEED_IMAGE", "FEED_VIDEO", "FEED_AUDIO", "DOCUMENT", "AD_CREATIVE");

    private static final String POST_COLS = "id,author_id,community_id,country_id,"
            + "post_type,status::text,visibility_scope::text,title,body,link_url,"
            + "category_id,comments_enabled,comment_count,reaction_count,share_count,published_at,created_at,"
            + "target_mode,author_origin_country_id,author_current_country_id,cta_label,cta_url,is_sponsored";

    private PostRow requirePost(UUID id) {
        return jdbc.query("SELECT " + POST_COLS + " FROM feed_posts WHERE id=?",
                        FeedService::post, id).stream().findFirst()
                .filter(p -> !"DELETED".equals(p.status()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "POST_NOT_FOUND"));
    }

    private static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }

    private static ResponseStatusException forbidden(String code) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, code);
    }

    private static ResponseStatusException conflict(String code) {
        return new ResponseStatusException(HttpStatus.CONFLICT, code);
    }

    private static ResponseStatusException tooMany(String code) {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, code);
    }

    private static <T> T validated(Supplier<T> validation) {
        try {
            return validation.get();
        } catch (IllegalArgumentException e) {
            throw bad(e.getMessage());
        }
    }

    // =================== post lifecycle ===================

    @Transactional
    public PostRow createPost(UUID authorId, UUID communityId, String type,
            String title, String body, String linkUrl, String scope,
            UUID categoryId, List<UUID> mediaIds) {
        return createPost(authorId, communityId, type, title, body, linkUrl,
                scope, categoryId, mediaIds, null, false);
    }

    @Transactional
    public PostRow createPost(UUID authorId, UUID communityId, String type,
            String title, String body, String linkUrl, String scope,
            UUID categoryId, List<UUID> mediaIds, List<String> tags) {
        return createPost(authorId, communityId, type, title, body, linkUrl,
                scope, categoryId, mediaIds, tags, false);
    }

    /** Full-featured overload — multi-community targeting + CTA. */
    @Transactional
    public PostRow createPost(UUID authorId, UUID communityId, String type,
            String title, String body, String linkUrl, String scope,
            UUID categoryId, List<UUID> mediaIds, List<String> tags,
            String targetMode, List<UUID> targetCommunityIds,
            String ctaLabel, String ctaUrl) {
        return createPost(authorId, communityId, type, title, body, linkUrl,
                scope, categoryId, mediaIds, tags, false, targetMode,
                targetCommunityIds, ctaLabel, ctaUrl);
    }

    private PostRow createPost(UUID authorId, UUID communityId, String type,
            String title, String body, String linkUrl, String scope,
            UUID categoryId, List<UUID> mediaIds, List<String> tags,
            boolean pollWorkflow) {
        return createPost(authorId, communityId, type, title, body, linkUrl,
                scope, categoryId, mediaIds, tags, pollWorkflow,
                "SINGLE_COMMUNITY", null, null, null);
    }

    private PostRow createPost(UUID authorId, UUID communityId, String type,
            String title, String body, String linkUrl, String scope,
            UUID categoryId, List<UUID> mediaIds, List<String> tags,
            boolean pollWorkflow, String targetMode, List<UUID> targetCommunityIds,
            String ctaLabel, String ctaUrl) {
        if (!POST_TYPES.contains(type)) {
            throw bad("INVALID_POST_TYPE");
        }
        if ("POLL".equals(type) && !pollWorkflow) {
            throw bad("POLL_USE_POLL_ENDPOINT");
        }
        if (!VISIBILITIES.contains(scope)) {
            throw bad("INVALID_VISIBILITY");
        }
        if ("ANNOUNCEMENT".equals(type)
                && !community.isModeratorOrAbove(authorId, communityId)) {
            throw forbidden("MODERATOR_REQUIRED");
        }
        String mode = targetMode == null ? "SINGLE_COMMUNITY" : targetMode;
        if (!TARGET_MODES.contains(mode)) {
            throw bad("INVALID_TARGET_MODE");
        }
        if ("SELECTED_COMMUNITIES".equals(mode)
                && (targetCommunityIds == null || targetCommunityIds.isEmpty())) {
            throw bad("SELECTED_COMMUNITIES_REQUIRES_TARGETS");
        }
        if (!"SELECTED_COMMUNITIES".equals(mode)
                && targetCommunityIds != null && !targetCommunityIds.isEmpty()) {
            throw bad("TARGET_COMMUNITIES_NOT_ALLOWED_FOR_MODE");
        }
        validateCta(ctaLabel, ctaUrl);
        String module = "COMMUNITY_HELP".equals(type) ? "COMMUNITY_HELP"
                : "REEL".equals(type) ? "REELS" : "FEED";
        community.requireModule(authorId, communityId, module);
        requireNotPostingRestricted(authorId, communityId);
        List<UUID> extendedTargets = requirePostingRight(authorId, communityId, mode,
                targetCommunityIds);
        var c = taxonomy.findCommunityById(communityId).orElseThrow(
                () -> bad("COMMUNITY_NOT_FOUND"));
        if (categoryId != null && !taxonomy.isCategoryActiveInCountry(categoryId,
                c.destinationCountryId(),
                "COMMUNITY_HELP".equals(type) ? "COMMUNITY_HELP" : "FEED")) {
            throw bad("INVALID_CATEGORY");
        }
        if ("REEL".equals(type) && (mediaIds == null || mediaIds.isEmpty())) {
            throw bad("REEL_REQUIRES_VIDEO");
        }
        var authorProfile = identity.profileSummary(authorId).orElseThrow(
                () -> bad("AUTHOR_PROFILE_NOT_FOUND"));
        UUID id = UUID.randomUUID();
        // POLL/COMMUNITY_HELP must start DRAFT: the publish trigger requires
        // their child rows (options / help metadata) to already exist. REEL
        // starts DRAFT for the same reason — the reel integrity trigger needs
        // the FEED_VIDEO attachment row, which can only exist after the post.
        boolean draftFirst = "POLL".equals(type) || "COMMUNITY_HELP".equals(type)
                || "REEL".equals(type);
        jdbc.update("INSERT INTO feed_posts(id,country_id,community_id,"
                        + "visibility_scope,author_id,category_id,post_type,title,"
                        + "body,link_url,status,published_at,target_mode,"
                        + "author_origin_country_id,author_current_country_id,"
                        + "cta_label,cta_url) VALUES(?,?,?,?::"
                        + "visibility_scope,?,?,?,?,?,?,?::content_status,?,?,?,?,?,?)",
                id, c.destinationCountryId(), communityId, scope, authorId,
                categoryId, type, title, body == null ? "" : body, linkUrl,
                draftFirst ? "DRAFT" : "PUBLISHED",
                draftFirst ? null : java.sql.Timestamp.from(Instant.now()),
                mode, authorProfile.originCountryId(),
                authorProfile.currentCountryId(), ctaLabel, ctaUrl);
        attachMedia(id, authorId, type, mediaIds);
        syncTags(id, authorId, tags, body);
        applyTargeting(authorId, id, communityId, mode, targetCommunityIds,
                authorProfile);
        consumeExtendedQuota(authorId, id, type, extendedTargets);
        if ("REEL".equals(type)) {
            publish(id);    // DRAFT -> PUBLISHED; the integrity trigger now
                            // sees the attached READY FEED_VIDEO asset
        }
        return requirePost(id);
    }

    // =================== sponsored (ad) backing posts ===================

    /**
     * Hidden backing post for a dedicated ad creative. The row is shaped like a
     * normal post but flagged {@code is_sponsored=true}, so every organic listing
     * excludes it while {@link #requireViewable} (COUNTRY scope) still lets any
     * non-blocking viewer see and engage with it — that is how an ad gets like,
     * reply, share and save for free. The ads module owns the lifecycle; module
     * gates, posting restrictions and publication billing deliberately do not
     * apply here (the campaign is already paid and review-gated).
     *
     * @return the new post id — stored on {@code ad_creatives.feed_post_id}
     */
    @Transactional
    public UUID createSponsoredPost(UUID authorId, String title, String body,
            String linkUrl, List<UUID> mediaIds) {
        // The post's home community is the author's own — the viewers'
        // communities never matter because engagement bypasses listing
        // visibility (requireViewable). Prefer the stable default community;
        // fall back through the active selection and memberships so an
        // advertiser with no persisted selection still gets a post.
        UUID communityId = identity.defaultCommunityId(authorId)
                .or(() -> community.activeCommunityId(authorId))
                .or(() -> community.membershipsOf(authorId).stream()
                        .filter(m -> "ACTIVE".equals(m.status()))
                        .filter(m -> "PRIMARY".equals(m.membershipType()))
                        .map(CommunityApi.MembershipView::communityId)
                        .findFirst())
                .or(() -> community.membershipsOf(authorId).stream()
                        .filter(m -> "ACTIVE".equals(m.status()))
                        .map(CommunityApi.MembershipView::communityId)
                        .findFirst())
                .orElseThrow(() -> bad("COMMUNITY_NOT_FOUND"));
        requireNotPostingRestricted(authorId, communityId);
        var c = taxonomy.findCommunityById(communityId)
                .orElseThrow(() -> bad("COMMUNITY_NOT_FOUND"));
        var authorProfile = identity.profileSummary(authorId)
                .orElseThrow(() -> bad("AUTHOR_PROFILE_NOT_FOUND"));
        String postBody = body == null ? "" : body;
        if (postBody.trim().isEmpty() || postBody.length() > 20000) {
            throw bad("AD_POST_BODY_INVALID");
        }
        String postTitle = title == null || title.isBlank() ? null : title.trim();
        if (postTitle != null && postTitle.length() > 200) {
            postTitle = postTitle.substring(0, 200);
        }
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO feed_posts(id,country_id,community_id,"
                        + "visibility_scope,author_id,category_id,post_type,title,"
                        + "body,link_url,status,published_at,is_sponsored,target_mode,"
                        + "author_origin_country_id,author_current_country_id)"
                        + " VALUES(?,?,?,'COUNTRY',?,NULL,'GENERAL',?,?,?,'DRAFT',?,true,"
                        + "'SINGLE_COMMUNITY',?,?)",
                id, c.destinationCountryId(), communityId, authorId, postTitle, postBody,
                linkUrl, java.sql.Timestamp.from(Instant.now()),
                authorProfile.originCountryId(), authorProfile.currentCountryId());
        attachMedia(id, authorId, "GENERAL", mediaIds, AD_PURPOSES);
        return id;
    }

    /** Syncs a backing post after its creative was edited (text, link, media). */
    @Transactional
    public void updateSponsoredPost(UUID postId, String title, String body,
            String linkUrl, List<UUID> mediaIds) {
        var p = jdbc.query("SELECT author_id,community_id FROM feed_posts WHERE id=? AND is_sponsored",
                (rs, i) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}, postId)
                .stream().findFirst().orElseThrow(() -> notFound("POST_NOT_FOUND"));
        requireNotPostingRestricted(p[0], p[1]);
        String postBody = body == null ? "" : body;
        if (postBody.trim().isEmpty() || postBody.length() > 20000) {
            throw bad("AD_POST_BODY_INVALID");
        }
        String postTitle = title == null || title.isBlank() ? null : title.trim();
        if (postTitle != null && postTitle.length() > 200) {
            postTitle = postTitle.substring(0, 200);
        }
        // Edited content is unreviewed: hide it until the creative is approved again.
        jdbc.update("UPDATE feed_posts SET title=?,body=?,link_url=?,"
                + "status=CASE WHEN status='PUBLISHED' THEN 'DRAFT'::content_status ELSE status END,"
                + "updated_at=now() WHERE id=?", postTitle, postBody, linkUrl, postId);
        jdbc.update("DELETE FROM feed_post_media WHERE post_id=?", postId);
        attachMedia(postId, p[0], "GENERAL", mediaIds, AD_PURPOSES);
    }

    /** Publishes a reviewed backing post; a post moderators removed stays removed. */
    @Transactional
    public void publishSponsoredPost(UUID postId) {
        jdbc.update("UPDATE feed_posts SET status='PUBLISHED',published_at=now(),updated_at=now()"
                + " WHERE id=? AND is_sponsored AND status='DRAFT' AND deleted_at IS NULL", postId);
    }

    /** Soft-deletes a backing post when its creative is archived or removed. */
    @Transactional
    public void deleteSponsoredPost(UUID postId) {
        jdbc.update("UPDATE feed_posts SET status='DELETED',deleted_at=now(),updated_at=now()"
                + " WHERE id=? AND is_sponsored AND deleted_at IS NULL", postId);
    }

    private static ResponseStatusException notFound(String code) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, code);
    }

    /** Moderator POSTING/ALL mutes and bans apply to posts, polls, help requests,
     * reels and comments alike (messaging enforces DIRECT_MESSAGES the same way). */
    private void requireNotPostingRestricted(UUID userId, UUID communityId) {
        if (moderation.isRestricted(userId, "POSTING", communityId)) {
            throw forbidden("POSTING_RESTRICTED");
        }
    }

    private static void validateCta(String label, String url) {
        boolean hasLabel = label != null && !label.isBlank();
        boolean hasUrl = url != null && !url.isBlank();
        if (hasLabel != hasUrl) {
            throw bad("CTA_LABEL_AND_URL_REQUIRED_TOGETHER");
        }
        if (hasLabel && label.length() > 60) {
            throw bad("CTA_LABEL_TOO_LONG");
        }
        if (hasUrl && !CTA_URL.matcher(url).matches()) {
            throw bad("INVALID_CTA_URL");
        }
    }

    /**
     * SINGLE_COMMUNITY: no-op — the existing EXTENDED_* charge above already
     * covers posting into a secondary community. SELECTED_COMMUNITIES:
     * validates membership and charges POST_IN_SAME_ORIGIN_COMMUNITY /
     * POST_IN_DIFF_ORIGIN_COMMUNITY per non-primary target, then records
     * feed_post_communities rows. ALL_SAME_ORIGIN / ALL_SAME_CURRENT_COUNTRY:
     * one broadcast charge against the posting community, no stored rows —
     * the audience is resolved dynamically at read time.
     */
    /**
     * The single posting-rights check for every feed write path (posts, polls,
     * help posts, reels, audience edits). Publishing anywhere other than the
     * author's default community requires an active premium subscription; so do
     * the broadcast modes, which reach communities beyond the default one.
     * There is no per-post purchase.
     */
    private List<UUID> requirePostingRight(UUID authorId, UUID homeCommunityId,
            String mode, List<UUID> targetCommunityIds) {
        var extended = new java.util.LinkedHashSet<UUID>();
        boolean broadcast = "ALL_SAME_ORIGIN".equals(mode) || "ALL_SAME_CURRENT_COUNTRY".equals(mode);
        if (!isDefaultMembership(authorId, homeCommunityId)) {
            extended.add(homeCommunityId);
        }
        if ("SELECTED_COMMUNITIES".equals(mode) && targetCommunityIds != null) {
            for (UUID targetId : targetCommunityIds) {
                if (!isDefaultMembership(authorId, targetId)) {
                    extended.add(targetId);
                }
            }
        }
        if ((broadcast || !extended.isEmpty()) && !billing.hasActivePremium(authorId)) {
            throw forbidden("PREMIUM_REQUIRED");
        }
        return List.copyOf(extended);
    }

    /**
     * Premium members still have a posting allowance per non-default community (owner
     * decision Q4), configured per plan in billing_plan_entitlements for
     * EXTENDED_FEED_POST_PUBLISH / EXTENDED_REEL_PUBLISH (quantity, reset period, and the
     * feature's quota scope — per community by default). One unit per post per community,
     * idempotent per post, so a retarget never charges twice. Fails closed when a paid
     * plan has no allowance configured.
     */
    private void consumeExtendedQuota(UUID authorId, UUID postId, String postType,
            List<UUID> extendedTargets) {
        String featureKey = "REEL".equals(postType) ? "EXTENDED_REEL_PUBLISH" : "EXTENDED_FEED_POST_PUBLISH";
        for (UUID communityId : extendedTargets) {
            billing.consume(new BillingApi.ConsumptionCommand(authorId, null, featureKey, 1,
                    "COMMUNITY", communityId, "extended-post:" + postId + ":" + communityId));
        }
    }

    private boolean isDefaultMembership(UUID userId, UUID communityId) {
        return community.membershipOf(userId, communityId)
                .map(m -> "PRIMARY".equals(m.membershipType())
                        && "ACTIVE".equals(m.status()))
                .orElse(false);
    }

    private void applyTargeting(UUID authorId, UUID postId, UUID homeCommunityId,
            String mode, List<UUID> targetCommunityIds,
            IdentityApi.ProfileSummary authorProfile) {
        switch (mode) {
            case "SINGLE_COMMUNITY" -> { }
            case "SELECTED_COMMUNITIES" -> {
                for (UUID targetId : new java.util.LinkedHashSet<>(targetCommunityIds)) {
                    if (!community.isActiveMember(authorId, targetId)) {
                        throw forbidden("NOT_A_MEMBER");
                    }
                    // Premium for non-default targets is enforced up front by
                    // requirePostingRight; there is no per-target charge.
                    jdbc.update("INSERT INTO feed_post_communities(post_id,community_id)"
                            + " VALUES(?,?) ON CONFLICT DO NOTHING", postId, targetId);
                }
            }
            case "ALL_SAME_ORIGIN" -> billing.consume(new BillingApi.ConsumptionCommand(
                    authorId, null, "TARGET_ALL_SAME_ORIGIN_COMMUNITIES", 1,
                    "COMMUNITY", homeCommunityId, "target-all-origin:" + postId));
            case "ALL_SAME_CURRENT_COUNTRY" -> billing.consume(new BillingApi.ConsumptionCommand(
                    authorId, null, "TARGET_ALL_SAME_CURRENT_COUNTRY_COMMUNITIES", 1,
                    "COMMUNITY", homeCommunityId,
                    "target-all-current-country:" + postId));
            default -> throw bad("INVALID_TARGET_MODE");
        }
    }

    private void attachMedia(UUID postId, UUID ownerId, String postType,
            List<UUID> mediaIds) {
        attachMedia(postId, ownerId, postType, mediaIds, FEED_PURPOSES);
    }

    private void attachMedia(UUID postId, UUID ownerId, String postType,
            List<UUID> mediaIds, Set<String> purposes) {
        if (mediaIds == null || mediaIds.isEmpty()) {
            return;
        }
        var seen = new java.util.HashSet<UUID>();
        int order = 0;
        for (UUID mid : mediaIds) {
            if (!seen.add(mid)) {
                continue;
            }
            var asset = media.asset(mid).orElseThrow(
                    () -> bad("MEDIA_NOT_FOUND"));
            if (!asset.ownerId().equals(ownerId)) {
                throw forbidden("MEDIA_NOT_OWNED");
            }
            if (!"READY".equals(asset.status())) {
                throw bad("MEDIA_NOT_READY");
            }
            boolean ok = "REEL".equals(postType)
                    ? "FEED_VIDEO".equals(asset.purpose())
                    : purposes.contains(asset.purpose());
            if (!ok) {
                throw bad("MEDIA_WRONG_PURPOSE");
            }
            if (order >= maxAttachments) {
                throw bad("TOO_MANY_ATTACHMENTS");
            }
            jdbc.update("INSERT INTO feed_post_media(post_id,media_id,sort_order)"
                    + " VALUES(?,?,?)", postId, mid, order++);
        }
    }

    public List<UUID> mediaIds(UUID postId) {
        return jdbc.queryForList("SELECT media_id FROM feed_post_media"
                + " WHERE post_id=? ORDER BY sort_order", UUID.class, postId);
    }

    @Transactional
    public PostRow updatePost(UUID actor, UUID postId, String title,
            String body, String linkUrl) {
        return updatePost(actor, postId, title, body, linkUrl, null, null);
    }

    @Transactional
    public PostRow updatePost(UUID actor, UUID postId, String title,
            String body, String linkUrl, UUID categoryId, List<String> tags) {
        return updatePost(actor, postId, title, body, linkUrl, categoryId, tags,
                null, null, null, null);
    }

    /** Full-featured overload — target_mode/CTA editing included. */
    @Transactional
    public PostRow updatePost(UUID actor, UUID postId, String title,
            String body, String linkUrl, UUID categoryId, List<String> tags,
            String targetMode, List<UUID> targetCommunityIds,
            String ctaLabel, String ctaUrl) {
        var p = requirePost(postId);
        // Content and audience belong to the author. Moderators take content down
        // through the moderation queue; they never rewrite or re-target it.
        if (!p.authorId().equals(actor)) {
            throw forbidden("NOT_AUTHOR");
        }
        String normalizedBody = body != null && "POLL".equals(p.postType())
                ? validated(() -> PollRules.question(body)) : body;
        if (categoryId != null && !taxonomy.isCategoryActiveInCountry(categoryId,
                p.countryId(),
                "COMMUNITY_HELP".equals(p.postType()) ? "COMMUNITY_HELP" : "FEED")) {
            throw bad("INVALID_CATEGORY");
        }
        if (ctaLabel != null || ctaUrl != null) {
            validateCta(ctaLabel != null ? ctaLabel : p.ctaLabel(),
                    ctaUrl != null ? ctaUrl : p.ctaUrl());
        }
        jdbc.update("UPDATE feed_posts SET title=COALESCE(?,title),"
                + " body=COALESCE(?,body), link_url=COALESCE(?,link_url),"
                + " category_id=COALESCE(?,category_id),"
                + " cta_label=COALESCE(?,cta_label), cta_url=COALESCE(?,cta_url),"
                + " updated_at=now() WHERE id=?", title, normalizedBody, linkUrl,
                categoryId, ctaLabel, ctaUrl, postId);
        if (tags != null || normalizedBody != null) {
            syncTags(postId, actor, tags,
                    normalizedBody != null ? normalizedBody : p.body());
        }
        if (targetMode != null) {
            if (!TARGET_MODES.contains(targetMode)) {
                throw bad("INVALID_TARGET_MODE");
            }
            if ("SELECTED_COMMUNITIES".equals(targetMode)
                    && (targetCommunityIds == null || targetCommunityIds.isEmpty())) {
                throw bad("SELECTED_COMMUNITIES_REQUIRES_TARGETS");
            }
            List<UUID> extendedTargets = requirePostingRight(p.authorId(), p.communityId(),
                    targetMode, targetCommunityIds);
            consumeExtendedQuota(p.authorId(), postId, p.postType(), extendedTargets);
            var authorProfile = identity.profileSummary(p.authorId()).orElseThrow(
                    () -> bad("AUTHOR_PROFILE_NOT_FOUND"));
            // Atomic replace: clear any prior SELECTED_COMMUNITIES rows before
            // re-applying targeting for the new mode/target list.
            jdbc.update("DELETE FROM feed_post_communities WHERE post_id=?", postId);
            jdbc.update("UPDATE feed_posts SET target_mode=?, updated_at=now()"
                    + " WHERE id=?", targetMode, postId);
            applyTargeting(p.authorId(), postId, p.communityId(), targetMode,
                    targetCommunityIds, authorProfile);
        }
        return requirePost(postId);
    }

    @Transactional
    public void deletePost(UUID actor, UUID postId) {
        var p = requirePost(postId);
        if (!p.authorId().equals(actor)
                && !community.isModeratorOrAbove(actor, p.communityId())) {
            throw forbidden("NOT_AUTHOR");
        }
        jdbc.update("UPDATE feed_tags ft SET post_count=GREATEST(ft.post_count-1,0)"
                + " FROM feed_post_tags fpt WHERE fpt.tag_id=ft.id"
                + " AND fpt.post_id=?", postId);
        jdbc.update("UPDATE feed_posts SET status='DELETED', deleted_at=now(),"
                + " updated_at=now() WHERE id=?", postId);
    }

    // =================== hashtags ===================

    /** Strip '#', trim, lowercase — null when outside the documented rules. */
    private String normalizeTag(String raw) {
        if (raw == null) {
            return null;
        }
        String t = raw.trim();
        while (t.startsWith("#")) {
            t = t.substring(1).trim();
        }
        String key = t.toLowerCase(java.util.Locale.ROOT);
        return key.length() >= 2 && key.length() <= tagMaxLength
                && TAG_KEY_OK.matcher(key).matches() ? key : null;
    }

    private void checkTagCreateRate(UUID author) {
        lockActor("diasporum.feed.tags.create.", author);
        int created = Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM feed_tags WHERE created_by=?"
                        + " AND created_at > now() - interval '1 hour'",
                Integer.class, author)).orElse(0);
        if (created >= tagCreatePerHour) {
            throw tooMany("TAG_CREATE_RATE_LIMIT");
        }
    }

    private UUID tagIdFor(String key, String display, UUID author) {
        var found = jdbc.query("SELECT id FROM feed_tags WHERE tag_key=?",
                (rs, i) -> rs.getObject(1, UUID.class), key)
                .stream().findFirst();
        if (found.isPresent()) {
            return found.get();
        }
        checkTagCreateRate(author);
        jdbc.update("INSERT INTO feed_tags(id,tag_key,display_name,created_by)"
                        + " VALUES(?,?,?,?) ON CONFLICT(tag_key) DO NOTHING",
                UUID.randomUUID(), key, display, author);
        return jdbc.queryForObject("SELECT id FROM feed_tags WHERE tag_key=?",
                UUID.class, key);
    }

    /**
     * Reconcile a post's tag set: explicit tags (null = keep existing) merged
     * with '#tag' tokens parsed from the effective body. Caps at
     * {@code tagMaxPerPost}; maintains feed_tags.post_count.
     */
    private void syncTags(UUID postId, UUID author, List<String> explicit,
            String body) {
        var keys = new java.util.LinkedHashSet<String>();
        var displays = new java.util.HashMap<String, String>();
        if (explicit != null) {
            for (String raw : explicit) {
                String key = normalizeTag(raw);
                if (key == null) {
                    throw bad("INVALID_TAG");
                }
                keys.add(key);
                String d = raw.trim();
                while (d.startsWith("#")) {
                    d = d.substring(1).trim();
                }
                displays.putIfAbsent(key, d);
            }
        }
        if (body != null) {
            var m = HASHTAG.matcher(body);
            while (m.find()) {
                String key = m.group(1).toLowerCase(java.util.Locale.ROOT);
                keys.add(key);
                displays.putIfAbsent(key, m.group(1)); // keep author's casing
            }
        }
        var existing = jdbc.queryForList("SELECT tag_id FROM feed_post_tags"
                + " WHERE post_id=? ORDER BY sort_order", UUID.class, postId);
        if (explicit == null && keys.isEmpty()) {
            return;                                     // nothing to reconcile
        }
        var desired = new ArrayList<UUID>();
        for (String key : keys) {
            desired.add(tagIdFor(key, displays.getOrDefault(key, key), author));
        }
        if (explicit == null) {
            // Body-only edit: keep existing explicit tags, union new tokens.
            for (UUID id : existing) {
                if (!desired.contains(id)) {
                    desired.add(id);
                }
            }
        }
        if (desired.size() > tagMaxPerPost) {
            throw bad("TOO_MANY_TAGS");
        }
        for (UUID id : existing) {
            if (!desired.contains(id)) {
                jdbc.update("UPDATE feed_tags SET post_count=GREATEST("
                        + "post_count-1,0) WHERE id=?", id);
            }
        }
        for (UUID id : desired) {
            if (!existing.contains(id)) {
                jdbc.update("UPDATE feed_tags SET post_count=post_count+1,"
                        + "last_used_at=now() WHERE id=?", id);
            }
        }
        // Rebuild join rows wholesale — UNIQUE(post_id,sort_order) can't be
        // updated in place when rows swap positions.
        jdbc.update("DELETE FROM feed_post_tags WHERE post_id=?", postId);
        int order = 0;
        for (UUID id : desired) {
            jdbc.update("INSERT INTO feed_post_tags(post_id,tag_id,sort_order)"
                    + " VALUES(?,?,?)", postId, id, order++);
        }
    }

    public record TagView(String tagKey, String displayName, long postCount) {
    }

    /** Prefix suggestions ordered by usage — powers composer autocomplete. */
    public List<TagView> suggestTags(String q, int size) {
        String key = q == null ? "" : q.trim()
                .toLowerCase(java.util.Locale.ROOT);
        while (key.startsWith("#")) {
            key = key.substring(1);
        }
        if (key.isBlank()) {
            return List.of();
        }
        String like = key.replace("\\", "\\\\").replace("%", "\\%")
                .replace("_", "\\_");
        return jdbc.query("SELECT tag_key,display_name,post_count FROM feed_tags"
                        + " WHERE tag_key LIKE ? || '%' ESCAPE '\\'"
                        + " ORDER BY post_count DESC,tag_key LIMIT ?",
                (rs, i) -> new TagView(rs.getString(1), rs.getString(2),
                        rs.getLong(3)),
                like, Math.min(Math.max(size, 1), 20));
    }

    /** Community-scoped hashtag feed — same visibility rules as communityFeed. */
    public FeedPage tagFeed(UUID viewer, UUID communityId, String tagKey,
            String cursor, int size) {
        String key = normalizeTag(tagKey);
        if (key == null) {
            throw bad("INVALID_TAG");
        }
        return communityFeed(viewer, communityId, "LATEST", null, key, cursor,
                size);
    }

    // =================== eligibility + feeds ===================

    /**
     * Eligible = published + audience match through a community the viewer may
     * read (membership, module rollout and the Extended view entitlement).
     * When {@code viewedCommunityId} is non-null (communityFeed) the SQL already
     * proved the post targets that community, and the community itself was
     * authorized for FEED; only the post's own module (REELS/COMMUNITY_HELP) is
     * re-checked there. Without a single community context (followingFeed/
     * myPosts) the shared {@link #inAudience} rule is the sole gate, so lists
     * never show a post whose detail/interactions would then be denied.
     */
    private boolean eligible(ReadGate gate, PostRow p, UUID viewedCommunityId,
            java.util.Collection<UUID> targets) {
        if (!"PUBLISHED".equals(p.status())) {
            return false;
        }
        if ("COUNTRY".equals(p.scope())) {
            return true;
        }
        if (viewedCommunityId != null) {
            return gate.readable(viewedCommunityId, moduleFor(p)).isPresent();
        }
        return inAudience(gate, p, targets);
    }

    public record MediaAttachment(UUID id, String purpose, String mimeType,
            Long durationMs, Long sizeBytes) {
    }

    public record FeedItem(String itemId, String contentType, String sourceModule,
            UUID sourceId, Object author, UUID communityId, Instant publishedAt,
            String title, String body, List<UUID> mediaIds,
            List<MediaAttachment> media, List<String> tags, int commentCount,
            int reactionCount, int shareCount, String viewerReaction,
            boolean viewed, boolean saved, Map<String, Object> payload,
            String targetMode, List<UUID> targetCommunityIds,
            String ctaLabel, String ctaUrl) {
    }

    /**
     * @param viewedCommunityId the single community whose feed is being
     *     listed (communityFeed), or null when there is no single community
     *     context (followingFeed/myPosts) — see {@link #eligible}.
     */
    private List<FeedItem> toItems(UUID viewer, List<PostRow> posts,
            UUID viewedCommunityId) {
        if (posts.isEmpty()) {
            return List.of();
        }
        var authorIds = posts.stream().map(p -> p.authorId()).toList();
        var hidden = social.blockedWith(viewer, authorIds);
        var postIds = posts.stream().map(p -> p.id()).toList();
        var postPh = String.join(",", java.util.Collections.nCopies(
                postIds.size(), "?::uuid"));
        var reactions = jdbc.query("SELECT post_id,reaction_key"
                        + " FROM feed_post_reactions WHERE user_id=? AND post_id IN ("
                        + postPh + ")",
                (rs, i) -> Map.of("p", rs.getObject(1, UUID.class),
                        "r", rs.getString(2)),
                concat(viewer, postIds));
        var viewed = new java.util.HashSet<>(jdbc.queryForList(
                "SELECT content_id FROM user_content_views WHERE user_id=?"
                        + " AND content_type='FEED_POST' AND content_id IN ("
                        + postPh + ")",
                UUID.class, concat(viewer, postIds)));
        var saved = new java.util.HashSet<>(jdbc.queryForList(
                "SELECT post_id FROM post_saves WHERE user_id=? AND post_id IN ("
                        + postPh + ")",
                UUID.class, concat(viewer, postIds)));
        var authors = new java.util.HashMap<UUID, Object>();
        authors(authorIds).forEach(a -> authors.put(a.profile().id(), a));
        // Batch-resolve category names — one query per page, not per post.
        var catIds = posts.stream().map(PostRow::categoryId)
                .filter(java.util.Objects::nonNull).distinct().toList();
        var catNames = new java.util.HashMap<UUID, String>();
        if (!catIds.isEmpty()) {
            var catPh = String.join(",", java.util.Collections.nCopies(
                    catIds.size(), "?::uuid"));
            jdbc.query("SELECT id,name FROM country_categories WHERE id IN ("
                            + catPh + ")",
                    (rs, i) -> Map.entry(rs.getObject("id", UUID.class),
                            rs.getString("name")), catIds.toArray())
                    .forEach(e -> catNames.put(e.getKey(), e.getValue()));
        }
        var pollIds = posts.stream().filter(p -> "POLL".equals(p.postType()))
                .map(PostRow::id).toList();
        var polls = pollResponses(viewer, pollIds);
        // Batch media + tags — one query per page, not per post.
        var mediaRows = jdbc.query("SELECT post_id,media_id FROM feed_post_media"
                        + " WHERE post_id IN (" + postPh + ")"
                        + " ORDER BY post_id,sort_order",
                (rs, i) -> Map.of("p", rs.getObject(1, UUID.class),
                        "m", rs.getObject(2, UUID.class)), postIds.toArray());
        var mediaIdsByPost = new LinkedHashMap<UUID, List<UUID>>();
        var allMediaIds = new ArrayList<UUID>();
        for (var r : mediaRows) {
            mediaIdsByPost.computeIfAbsent((UUID) r.get("p"),
                    k -> new ArrayList<>()).add((UUID) r.get("m"));
            allMediaIds.add((UUID) r.get("m"));
        }
        var assetById = new java.util.HashMap<UUID, MediaApi.AssetView>();
        media.assets(allMediaIds).forEach(a -> assetById.put(a.id(), a));
        var tagsByPost = new LinkedHashMap<UUID, List<String>>();
        jdbc.query("SELECT fpt.post_id,ft.display_name FROM feed_post_tags fpt"
                        + " JOIN feed_tags ft ON ft.id=fpt.tag_id"
                        + " WHERE fpt.post_id IN (" + postPh + ")"
                        + " ORDER BY fpt.post_id,fpt.sort_order",
                (rs, i) -> Map.of("p", rs.getObject(1, UUID.class),
                        "t", rs.getString(2)), postIds.toArray())
                .forEach(r -> tagsByPost.computeIfAbsent((UUID) r.get("p"),
                        k -> new ArrayList<>()).add((String) r.get("t")));
        // Batch-resolve SELECTED_COMMUNITIES target lists — needed both to
        // expose them on FeedItem and (when there's no single viewed
        // community) to decide eligibility.
        var selectedModePosts = posts.stream()
                .filter(p -> "SELECTED_COMMUNITIES".equals(p.targetMode()))
                .map(PostRow::id).toList();
        var targetCommunitiesByPost = new LinkedHashMap<UUID, List<UUID>>();
        if (!selectedModePosts.isEmpty()) {
            var selPh = String.join(",", java.util.Collections.nCopies(
                    selectedModePosts.size(), "?::uuid"));
            jdbc.query("SELECT post_id,community_id FROM feed_post_communities"
                            + " WHERE post_id IN (" + selPh + ")",
                    (rs, i) -> Map.of("p", rs.getObject(1, UUID.class),
                            "c", rs.getObject(2, UUID.class)),
                    selectedModePosts.toArray())
                    .forEach(r -> targetCommunitiesByPost.computeIfAbsent(
                            (UUID) r.get("p"), k -> new ArrayList<>())
                            .add((UUID) r.get("c")));
        }
        var gate = new ReadGate(viewer);
        var out = new ArrayList<FeedItem>();
        for (var p : posts) {
            if (hidden.contains(p.authorId()) || !eligible(gate, p, viewedCommunityId,
                    targetCommunitiesByPost.getOrDefault(p.id(), List.of()))) {
                continue;
            }
            var reaction = reactions.stream()
                    .filter(r -> p.id().equals(r.get("p"))).findFirst()
                    .map(r -> (String) r.get("r")).orElse(null);
            var payload = new java.util.HashMap<String, Object>();
            if (p.categoryId() != null) {
                payload.put("categoryId", p.categoryId().toString());
                var cn = catNames.get(p.categoryId());
                if (cn != null) {
                    payload.put("categoryName", cn);
                }
            }
            if ("POLL".equals(p.postType()) && polls.containsKey(p.id())) {
                payload.put("poll", polls.get(p.id()));
            }
            var ids = mediaIdsByPost.getOrDefault(p.id(), List.of());
            var attachments = ids.stream().map(assetById::get)
                    .filter(java.util.Objects::nonNull)
                    .map(a -> new MediaAttachment(a.id(), a.purpose(),
                            a.mimeType(), a.durationMs(), a.sizeBytes()))
                    .toList();
            out.add(new FeedItem("FEED_POST:" + p.id(), p.postType(), "feed",
                    p.id(), authors.get(p.authorId()), p.communityId(),
                    p.publishedAt(), p.title(), p.body(), ids, attachments,
                    tagsByPost.getOrDefault(p.id(), List.of()),
                    p.commentCount(), p.reactionCount(), p.shareCount(), reaction,
                    viewed.contains(p.id()), saved.contains(p.id()), payload,
                    p.targetMode(), targetCommunitiesByPost.getOrDefault(
                            p.id(), List.of()), p.ctaLabel(), p.ctaUrl()));
        }
        return out;
    }

    private static Object[] concat(UUID first, List<UUID> rest) {
        var a = new ArrayList<Object>(rest.size() + 1);
        a.add(first);
        a.addAll(rest);
        return a.toArray();
    }

    /** Cursor "ts|id" → base64; orders unviewed first then newest. */
    public record FeedPage(List<FeedItem> items, String nextCursor) {
    }

    /** Own-posts page — FeedPage plus a total count for profile stats. */
    public record MinePage(List<FeedItem> items, String nextCursor,
            long total) {
    }

    /**
     * Lightweight bootstrap payload — community name and destination country
     * id. Returned in a single call so the client can start the category fetch
     * in parallel with the first feed page instead of chaining them serially.
     */
    public record CommunityContext(UUID communityId, String name,
            UUID destinationCountryId) {
    }

    /**
     * Returns the feed-bootstrap context for the given community. Verifies
     * that the viewer can read the community's FEED module so the endpoint
     * cannot be used to enumerate communities the viewer has no access to.
     */
    public CommunityContext communityContext(UUID viewer, UUID communityId) {
        community.requireReadableModule(viewer, communityId, "FEED");
        var c = taxonomy.findCommunityById(communityId)
                .orElseThrow(() -> bad("COMMUNITY_NOT_FOUND"));
        return new CommunityContext(communityId, c.name(), c.destinationCountryId());
    }

    /**
     * Community feed. mode=FOR_YOU: eligible unseen first, then seen, each
     * ordered by {@link #RANK_TS}. mode=LATEST: strict
     * reverse-chronological, never reordered by view status. Optional
     * categoryId filters to a country practical category.
     */
    public FeedPage communityFeed(UUID viewer, UUID communityId, String mode,
            UUID categoryId, String cursor, int size) {
        return communityFeed(viewer, communityId, mode, categoryId, null,
                cursor, size);
    }

    public FeedPage communityFeed(UUID viewer, UUID communityId, String mode,
            UUID categoryId, String tag, String cursor, int size) {
        return communityFeed(viewer, communityId, mode, categoryId, tag, null,
                "FEED", cursor, size);
    }

    /**
     * Community feed narrowed to one content experience — the Help and Polls
     * tabs. Only POLL and COMMUNITY_HELP are filterable here (REEL has its own
     * reels feed); help posts are gated by the COMMUNITY_HELP module rollout.
     */
    public FeedPage communityFeed(UUID viewer, UUID communityId, String mode,
            UUID categoryId, String tag, String postType, String cursor,
            int size) {
        if (postType == null || postType.isBlank()) {
            return communityFeed(viewer, communityId, mode, categoryId, tag,
                    cursor, size);
        }
        String type = postType.trim().toUpperCase(java.util.Locale.ROOT);
        if (!FILTERABLE_POST_TYPES.contains(type)) {
            throw bad("INVALID_POST_TYPE");
        }
        return communityFeed(viewer, communityId, mode, categoryId, tag, type,
                "COMMUNITY_HELP".equals(type) ? "COMMUNITY_HELP" : "FEED",
                cursor, size);
    }

    private static final Set<String> FILTERABLE_POST_TYPES =
            Set.of("POLL", "COMMUNITY_HELP");

    private FeedPage communityFeed(UUID viewer, UUID communityId, String mode,
            UUID categoryId, String tag, String postType, String module,
            String cursor, int size) {
        // Same read gate as post detail: membership, module rollout and — for
        // an Extended (SECONDARY) community — the view entitlement, which an
        // explicit communityId must not bypass.
        community.requireReadableModule(viewer, communityId, module);
        var viewedCommunity = taxonomy.findCommunityById(communityId)
                .orElseThrow(() -> bad("COMMUNITY_NOT_FOUND"));
        return audienceFeed(viewer, List.of(viewedCommunity), communityId, mode,
                categoryId, tag, postType, module, cursor, size);
    }

    /**
     * For-you position of a post, as a timestamp: when it was published, moved
     * later for authors the viewer follows and for replies and likes. Because
     * it is an offset from the publish time, old posts still sink. The viewer's
     * own post gets both offsets in full, so nothing published before it can
     * sit above it. Parameters: viewer, followed author ids (uuid[] literal).
     */
    private static final String RANK_TS = "fp.published_at"
            + " + CASE WHEN fp.author_id=? THEN interval '72 hours' ELSE"
            + " (CASE WHEN fp.author_id = ANY(?::uuid[])"
            + "   THEN interval '48 hours' ELSE interval '0' END)"
            + " + LEAST(interval '24 hours', interval '6 hours'"
            + "   * log(2, 1 + fp.reaction_count + 2*fp.comment_count)::float8)"
            + " END";

    /** Most communities one merged feed covers. */
    private static final int MERGED_FEED_COMMUNITY_CAP = 50;

    /**
     * One stream across every community the viewer belongs to and can read.
     * Categories and tags are community-specific, so it takes no facets. Each
     * item names the community it reached the viewer through.
     */
    public FeedPage allCommunitiesFeed(UUID viewer, String mode, String cursor, int size) {
        var gate = new ReadGate(viewer);
        var viewed = gate.memberships().stream()
                .filter(id -> gate.readable(id, "FEED").isPresent())
                .limit(MERGED_FEED_COMMUNITY_CAP)
                .map(taxonomy::findCommunityById)
                .flatMap(Optional::stream)
                .toList();
        if (viewed.isEmpty()) {
            return new FeedPage(List.of(), null);
        }
        return audienceFeed(viewer, viewed, null, mode, null, null, null, "FEED",
                cursor, size);
    }

    /**
     * The posts and events addressed to any of {@code viewed}, which the caller
     * has already authorized.
     *
     * @param singleCommunityId the community being listed, or null for the
     *     merged feed
     */
    private FeedPage audienceFeed(UUID viewer, List<TaxonomyApi.CommunityView> viewed,
            UUID singleCommunityId, String mode, UUID categoryId, String tag,
            String postType, String module, String cursor, int size) {
        boolean latest = "LATEST".equalsIgnoreCase(mode);
        int limit = clamp(size);
        var communityIds = viewed.stream().map(TaxonomyApi.CommunityView::id).toList();
        var args = new ArrayList<Object>();
        args.add(viewer);                                   // ucv.user_id=?
        // Reels keep their own newest-first order.
        boolean ranked = !latest && !"REEL".equals(postType);
        if (ranked) {
            args.add(viewer);
            args.add(social.followingIds(viewer).stream().map(UUID::toString)
                    .collect(java.util.stream.Collectors.joining(",", "{", "}")));
        }
        args.addAll(audienceArgs(viewed));
        // CAST(0 AS int) — a constant for LATEST; a bare "0" is read by
        // Postgres as ORDER-BY column position and is invalid SQL.
        String flag = latest ? "CAST(0 AS int)"
                : "CASE WHEN ucv.user_id IS NULL THEN 0 ELSE 1 END";
        String extra = "";
        if (postType != null) {
            extra += " AND fp.post_type=?";
            args.add(postType);
        } else if ("FEED".equals(module)) {
            // Reels have their own endpoint; exclude them from the standard
            // community feed so the client never receives items it discards.
            extra += " AND fp.post_type <> 'REEL'";
        }
        if (categoryId != null) {
            extra += " AND fp.category_id=?";
            args.add(categoryId);
        }
        if (tag != null) {
            extra += " AND EXISTS (SELECT 1 FROM feed_post_tags fpt"
                    + " JOIN feed_tags ft ON ft.id=fpt.tag_id"
                    + " WHERE fpt.post_id=fp.id AND ft.tag_key=?)";
            args.add(tag.toLowerCase(java.util.Locale.ROOT));
        }
        CursorParts cur = cursor != null ? decode(cursor) : null;
        if (cur != null) {
            // Keyset: flag ASC, then sort_ts DESC, then id DESC.
            extra += " AND (" + flag + " > ?"
                    + " OR (" + flag + " = ? AND r.sort_ts < ?)"
                    + " OR (" + flag + " = ? AND r.sort_ts = ?"
                    + "      AND fp.id < ?))";
            args.add(cur.flag());
            args.add(cur.flag());
            args.add(java.sql.Timestamp.from(cur.ts()));
            args.add(cur.flag());
            args.add(java.sql.Timestamp.from(cur.ts()));
            args.add(cur.id());
        }
        args.add(limit + 1);
        var rows = jdbc.query("SELECT " + prefix(POST_COLS) + ", " + flag + " AS flag, r.sort_ts"
                        + " FROM feed_posts fp"
                        + " LEFT JOIN user_content_views ucv ON ucv.user_id=?"
                        + " AND ucv.content_type='FEED_POST' AND ucv.content_id=fp.id"
                        + " CROSS JOIN LATERAL (SELECT "
                        + (ranked ? RANK_TS : "fp.published_at") + " AS sort_ts) r"
                        + " WHERE fp.status='PUBLISHED' AND fp.deleted_at IS NULL"
                        + " AND NOT fp.is_sponsored AND " + audienceSql(viewed) + extra
                        + " ORDER BY " + flag + ", r.sort_ts DESC,"
                        + " fp.id DESC LIMIT ?",
                (rs, i) -> new Ranked(post(rs, i), rs.getInt("flag"),
                        rs.getTimestamp("sort_ts").toInstant()),
                args.toArray());

        // Merge event references into the stream. Events stay outside the
        // category/tag/post-type facets, so any active facet filter drops
        // them from the page. The eligible event set is small and bounded
        // (upcoming/recent events per community), so the merge happens in
        // memory: posts arrive keyset-filtered from SQL, events are filtered
        // against the same cursor key here, and both streams — sharing the
        // (flag ASC, ts DESC, id DESC) ordering — merge into one sequence.
        boolean includeEvents = categoryId == null && tag == null
                && postType == null;
        var merged = new ArrayList<MergeEntry>(rows.size());
        for (var r : rows) {
            merged.add(new MergeEntry(r.flag(), r.sortTs(),
                    r.post().id(), r.post(), null));
        }
        var viewedEvents = new java.util.HashSet<UUID>();
        // The community each event was found through (first one that lists it).
        var eventCommunity = new LinkedHashMap<UUID, UUID>();
        if (includeEvents) {
            var found = new LinkedHashMap<UUID, EventsApi.EventFeedRef>();
            for (UUID id : communityIds) {
                for (var ref : eventsApi.communityFeedEvents(viewer, id,
                        EVENT_FEED_SCAN_LIMIT)) {
                    found.putIfAbsent(ref.eventId(), ref);
                    eventCommunity.putIfAbsent(ref.eventId(), id);
                }
            }
            var eventRefs = List.copyOf(found.values());
            if (!eventRefs.isEmpty()) {
                var eventIds = eventRefs.stream()
                        .map(EventsApi.EventFeedRef::eventId).toList();
                var evPh = String.join(",", java.util.Collections.nCopies(
                        eventIds.size(), "?::uuid"));
                viewedEvents.addAll(jdbc.queryForList(
                        "SELECT content_id FROM user_content_views"
                                + " WHERE user_id=? AND content_type='EVENT'"
                                + " AND content_id IN (" + evPh + ")",
                        UUID.class, concat(viewer, eventIds)));
                for (var ref : eventRefs) {
                    int eflag = latest ? 0
                            : (viewedEvents.contains(ref.eventId()) ? 1 : 0);
                    if (cur != null && !afterCursor(eflag, ref.sortTimestamp(),
                            ref.eventId(), cur)) {
                        continue;
                    }
                    merged.add(new MergeEntry(eflag, ref.sortTimestamp(),
                            ref.eventId(), null, ref.eventId()));
                }
            }
        }
        merged.sort(MergeEntry.ORDER);

        String next = null;
        List<MergeEntry> page = merged;
        if (merged.size() > limit) {
            page = new ArrayList<>(merged.subList(0, limit));
            // Cursor from the LAST DISPLAYED entry — regardless of whether
            // it is a post or an event; both share the same key shape.
            var tail = page.get(page.size() - 1);
            next = encode(tail.flag(), tail.ts(), tail.id());
        }

        var pagePosts = page.stream().filter(e -> e.post() != null)
                .map(MergeEntry::post).toList();
        var postItems = new java.util.HashMap<UUID, FeedItem>();
        toItems(viewer, pagePosts, singleCommunityId)
                .forEach(it -> postItems.put(it.sourceId(), it));
        var pageEvents = page.stream().filter(e -> e.eventId() != null)
                .toList();
        var eventItems = toEventItems(viewer, pageEvents, singleCommunityId,
                viewedEvents);

        var items = new ArrayList<FeedItem>(page.size());
        for (var e : page) {
            FeedItem item = e.post() != null ? postItems.get(e.id())
                    : eventItems.get(e.id());
            if (item != null) {
                items.add(item);
            }
        }
        var reachedThrough = new LinkedHashMap<UUID, TaxonomyApi.CommunityView>();
        for (var post : pagePosts) {
            reachedThrough.put(post.id(),
                    reachedThrough(post, postItems.get(post.id()), viewed));
        }
        if (singleCommunityId == null) {
            for (var item : items) {
                var through = item.payload() == null ? null
                        : "feed".equals(item.sourceModule())
                        ? reachedThrough.get(item.sourceId())
                        : byId(viewed, eventCommunity.get(item.sourceId()));
                if (through != null) {
                    item.payload().put("viaCommunity",
                            Map.of("id", through.id(), "name", through.name()));
                }
            }
        }
        // Seeing your own post in the feed is not a view.
        var ownPosts = pagePosts.stream().filter(p -> viewer.equals(p.authorId()))
                .map(PostRow::id).collect(java.util.stream.Collectors.toSet());
        items.stream().filter(it -> "feed".equals(it.sourceModule())
                        && !ownPosts.contains(it.sourceId()))
                .collect(java.util.stream.Collectors.groupingBy(
                        it -> reachedThrough.get(it.sourceId()).id()))
                .forEach((id, group) -> recordImpressions(id,
                        group.stream().map(FeedItem::sourceId).toList()));
        return new FeedPage(items, next);
    }

    private static List<UUID> origins(List<TaxonomyApi.CommunityView> viewed) {
        return viewed.stream().map(TaxonomyApi.CommunityView::originCountryId)
                .distinct().toList();
    }

    private static List<UUID> destinations(List<TaxonomyApi.CommunityView> viewed) {
        return viewed.stream().map(TaxonomyApi.CommunityView::destinationCountryId)
                .distinct().toList();
    }

    /** Posts addressed to any of {@code viewed}, one branch per target mode.
     * Takes the parameters {@link #audienceArgs} returns. */
    private static String audienceSql(List<TaxonomyApi.CommunityView> viewed) {
        String inCommunities = placeholders(viewed.size());
        return "((fp.target_mode='SINGLE_COMMUNITY' AND fp.community_id IN ("
                + inCommunities + "))"
                + " OR (fp.target_mode='SELECTED_COMMUNITIES' AND EXISTS ("
                + "     SELECT 1 FROM feed_post_communities fpc"
                + "     WHERE fpc.post_id=fp.id AND fpc.community_id IN ("
                + inCommunities + ")))"
                + " OR (fp.target_mode='ALL_SAME_ORIGIN'"
                + "     AND fp.author_origin_country_id IN ("
                + placeholders(origins(viewed).size()) + "))"
                + " OR (fp.target_mode='ALL_SAME_CURRENT_COUNTRY'"
                + "     AND fp.author_current_country_id IN ("
                + placeholders(destinations(viewed).size()) + ")))";
    }

    private static List<Object> audienceArgs(List<TaxonomyApi.CommunityView> viewed) {
        var ids = viewed.stream().map(TaxonomyApi.CommunityView::id).toList();
        var args = new ArrayList<Object>(ids);
        args.addAll(ids);
        args.addAll(origins(viewed));
        args.addAll(destinations(viewed));
        return args;
    }

    private static final String POST_TEXT = "coalesce(fp.title,'') || ' ' || fp.body";
    private static final int SEARCH_MAX_WORDS = 8;
    private static final int SEARCH_MAX_WORD_LENGTH = 50;

    /**
     * Published posts in one community's feed that contain every word of
     * {@code q}, newest first. English matching finds other forms of a word
     * ("visas" for "visa"); plain matching finds words still being typed and
     * other languages. Reels are left out, as in the standard feed.
     */
    public FeedPage searchPosts(UUID viewer, UUID communityId, String q,
            String cursor, int size) {
        community.requireReadableModule(viewer, communityId, "FEED");
        var viewed = List.of(taxonomy.findCommunityById(communityId)
                .orElseThrow(() -> bad("COMMUNITY_NOT_FOUND")));
        String words = prefixQuery(q);
        if (words.isEmpty()) {
            return new FeedPage(List.of(), null);
        }
        int limit = clamp(size);
        var args = new ArrayList<Object>(List.of(words, words));
        args.addAll(audienceArgs(viewed));
        String after = "";
        if (cursor != null) {
            var c = decode(cursor);
            after = " AND (fp.published_at, fp.id) < (?, ?)";
            args.add(java.sql.Timestamp.from(c.ts()));
            args.add(c.id());
        }
        // The two to_tsvector expressions must stay as indexed
        // (ix_feed_posts_search, ix_feed_posts_search_plain).
        var rows = jdbc.query("SELECT " + prefix(POST_COLS) + " FROM feed_posts fp"
                        + " WHERE (to_tsvector('english'," + POST_TEXT
                        + ") @@ to_tsquery('english',?)"
                        + " OR to_tsvector('simple'," + POST_TEXT
                        + ") @@ to_tsquery('simple',?))"
                        + " AND fp.status='PUBLISHED' AND fp.deleted_at IS NULL"
                        + " AND NOT fp.is_sponsored AND fp.post_type<>'REEL'"
                        + " AND " + audienceSql(viewed) + after
                        + " ORDER BY fp.published_at DESC, fp.id DESC LIMIT ?",
                FeedService::post, append(args, limit + 1));
        return page(viewer, rows, limit, 0, communityId);
    }

    /** "visa Lawyer!" becomes "visa:* & lawyer:*"; empty when there is nothing
     * to search for. Keeping letters and digits only makes it valid tsquery. */
    private static String prefixQuery(String q) {
        var words = java.util.Arrays.stream((q == null ? "" : q)
                        .toLowerCase(java.util.Locale.ROOT)
                        .split("[^\\p{L}\\p{M}\\p{N}]+"))
                .filter(w -> !w.isEmpty())
                .limit(SEARCH_MAX_WORDS)
                .map(w -> w.length() > SEARCH_MAX_WORD_LENGTH
                        ? w.substring(0, SEARCH_MAX_WORD_LENGTH) : w)
                .toList();
        if (words.stream().mapToInt(String::length).sum() < 2) {
            return "";
        }
        return String.join(" & ", words.stream().map(w -> w + ":*").toList());
    }

    private static String placeholders(int count) {
        return String.join(",", java.util.Collections.nCopies(count, "?::uuid"));
    }

    private static TaxonomyApi.CommunityView byId(List<TaxonomyApi.CommunityView> viewed,
            UUID id) {
        return viewed.stream().filter(c -> c.id().equals(id)).findFirst().orElse(null);
    }

    /** Which of the listed communities a post was matched through: the one it
     * was written in if listed, otherwise the first in its audience. */
    private static TaxonomyApi.CommunityView reachedThrough(PostRow post, FeedItem item,
            List<TaxonomyApi.CommunityView> viewed) {
        var own = byId(viewed, post.communityId());
        if (own != null) {
            return own;
        }
        return viewed.stream().filter(c -> switch (post.targetMode()) {
            case "SELECTED_COMMUNITIES" -> item != null
                    && item.targetCommunityIds().contains(c.id());
            case "ALL_SAME_ORIGIN" -> c.originCountryId().equals(post.authorOriginCountryId());
            case "ALL_SAME_CURRENT_COUNTRY" ->
                    c.destinationCountryId().equals(post.authorCurrentCountryId());
            default -> false;
        }).findFirst().orElse(viewed.get(0));
    }

    /** Keyset test mirroring the SQL cursor predicate: ordering is flag ASC,
     *  ts DESC, id DESC — an entry sits after the cursor when it sorts later
     *  under that ordering. */
    private static boolean afterCursor(int flag, Instant ts, UUID id,
            CursorParts c) {
        if (flag != c.flag()) {
            return flag > c.flag();
        }
        int tsCmp = ts.compareTo(c.ts());
        if (tsCmp != 0) {
            return tsCmp < 0;
        }
        return compareUuidPg(id, c.id()) < 0;
    }

    /** UUID ordering identical to Postgres (unsigned byte-wise memcmp), so
     *  in-memory ordering/filtering matches the SQL keyset exactly. Java's
     *  UUID.compareTo uses signed longs and would disagree. */
    private static int compareUuidPg(UUID a, UUID b) {
        int c = Long.compareUnsigned(a.getMostSignificantBits(),
                b.getMostSignificantBits());
        return c != 0 ? c : Long.compareUnsigned(a.getLeastSignificantBits(),
                b.getLeastSignificantBits());
    }

    /** Upper bound on the eligible events scanned for one feed page merge. */
    /** Upper bound on events scanned per feed page. 50 covers any realistic
     *  community calendar while keeping the cross-module call cheap. */
    private static final int EVENT_FEED_SCAN_LIMIT = 50;

    /** One position in the merged post/event stream — exactly one of
     *  {@code post}/{@code eventId} is set. */
    private record MergeEntry(int flag, Instant ts, UUID id, PostRow post,
            UUID eventId) {
        static final java.util.Comparator<MergeEntry> ORDER =
                java.util.Comparator.comparingInt(MergeEntry::flag)
                        .thenComparing(MergeEntry::ts,
                                java.util.Comparator.reverseOrder())
                        .thenComparing((a, b) -> compareUuidPg(b.id(), a.id()));
    }

    /** Feed-item assembly for event references — batch-hydrated through the
     *  events module API, covers resolved like post media. The author field
     *  carries a small organizer map rather than a full profile summary. */
    private Map<UUID, FeedItem> toEventItems(UUID viewer,
            List<MergeEntry> pageEvents, UUID viewedCommunityId,
            Set<UUID> viewedEvents) {
        if (pageEvents.isEmpty()) {
            return Map.of();
        }
        var eventIds = pageEvents.stream().map(MergeEntry::eventId).toList();
        var summaries = eventsApi.eventSummaries(eventIds);
        var rsvps = eventsApi.myRsvps(viewer, eventIds);
        var coverIds = summaries.stream()
                .map(EventsApi.EventSummary::coverMediaId)
                .filter(java.util.Objects::nonNull).toList();
        var assetById = new java.util.HashMap<UUID, MediaApi.AssetView>();
        if (!coverIds.isEmpty()) {
            media.assets(coverIds).forEach(a -> assetById.put(a.id(), a));
        }
        var tsByEvent = new java.util.HashMap<UUID, Instant>();
        pageEvents.forEach(e -> tsByEvent.put(e.eventId(), e.ts()));
        var out = new java.util.HashMap<UUID, FeedItem>();
        for (var s : summaries) {
            var payload = new java.util.HashMap<String, Object>();
            payload.put("event", s);
            payload.put("myRsvp", rsvps.get(s.eventId()));
            var ids = s.coverMediaId() == null ? List.<UUID>of()
                    : List.of(s.coverMediaId());
            var attachments = ids.stream().map(assetById::get)
                    .filter(java.util.Objects::nonNull)
                    .map(a -> new MediaAttachment(a.id(), a.purpose(),
                            a.mimeType(), a.durationMs(), a.sizeBytes()))
                    .toList();
            var organizer = new java.util.HashMap<String, Object>();
            if (s.organizerDisplayName() != null) {
                organizer.put("displayName", s.organizerDisplayName());
            }
            if (s.organizerAvatarMediaId() != null) {
                organizer.put("avatarMediaId",
                        s.organizerAvatarMediaId().toString());
            }
            out.put(s.eventId(), new FeedItem("EVENT_REFERENCE:" + s.eventId(),
                    "EVENT_REFERENCE", "events", s.eventId(), organizer,
                    s.communityId() != null ? s.communityId()
                            : viewedCommunityId,
                    tsByEvent.getOrDefault(s.eventId(), s.startsAt()),
                    s.title(), s.description(), ids, attachments,
                    List.of(), 0, 0, 0, null,
                    viewedEvents.contains(s.eventId()), false, payload,
                    null, List.of(), null, null));
        }
        return out;
    }

    /**
     * Batched impressions upsert — fired asynchronously on a virtual thread so
     * it never adds latency to the feed response. Analytics loss on JVM restart
     * is acceptable; impression counts are not business-critical counters.
     */
    private void recordImpressions(UUID communityId, List<UUID> postIds) {
        if (postIds.isEmpty()) {
            return;
        }
        var batch = postIds.stream()
                .map(id -> new Object[]{id, communityId})
                .toList();
        Thread.ofVirtual().name("feed-impressions").start(() -> {
            try {
                jdbc.batchUpdate("INSERT INTO feed_post_community_stats"
                        + "(post_id,community_id,metric_date,impressions_count)"
                        + " VALUES(?,?,CURRENT_DATE,1)"
                        + " ON CONFLICT (post_id,community_id,metric_date) DO UPDATE"
                        + " SET impressions_count=feed_post_community_stats.impressions_count+1,"
                        + " updated_at=now()", batch);
            } catch (Exception ignored) {
                // Impression loss is acceptable; never let analytics fail reads.
            }
        });
    }

    private record Ranked(PostRow post, int flag, Instant sortTs) {
    }

    public FeedPage followingFeed(UUID viewer, String cursor, int size) {
        var followingAll = social.followingIds(viewer);
        if (followingAll.isEmpty()) {
            return new FeedPage(List.of(), null);
        }
        // Cap the IN-clause at 500 — beyond this Postgres tends to abandon
        // index scans on ix_feed_posts_author_published in favour of seqscans.
        var following = followingAll.size() > 500
                ? followingAll.subList(0, 500) : followingAll;
        int limit = clamp(size);
        var params = new ArrayList<Object>();
        params.addAll(following);
        String ph = String.join(",", java.util.Collections.nCopies(
                following.size(), "?::uuid"));
        String extra = "";
        if (cursor != null) {
            var c = decode(cursor);
            extra = " AND (fp.published_at, fp.id) < (?, ?)";
            params.add(java.sql.Timestamp.from(c.ts()));
            params.add(c.id());
        }
        var rows = jdbc.query("SELECT " + POST_COLS + " FROM feed_posts fp"
                        + " WHERE fp.author_id IN (" + ph + ")"
                        + " AND fp.status='PUBLISHED' AND fp.deleted_at IS NULL"
                        + " AND NOT fp.is_sponsored"
                        + extra
                        + " ORDER BY fp.published_at DESC, fp.id DESC LIMIT ?",
                FeedService::post, append(params, limit + 1));
        return page(viewer, rows, limit, 0);
    }

    /**
     * One author's published timeline as the viewer may see it — powers other
     * members' profile screens. Newest-first keyset on (published_at, id) over
     * the author timeline index; each row passes the same audience gate as the
     * following feed, and a blocked pair (either direction) yields nothing.
     */
    public FeedPage authorFeed(UUID viewer, UUID authorId, String cursor, int size) {
        if (!viewer.equals(authorId) && !social.canInteract(viewer, authorId)) {
            return new FeedPage(List.of(), null);
        }
        int limit = clamp(size);
        var params = new ArrayList<Object>();
        params.add(authorId);
        String extra = "";
        if (cursor != null) {
            var c = decode(cursor);
            extra = " AND (fp.published_at, fp.id) < (?, ?)";
            params.add(java.sql.Timestamp.from(c.ts()));
            params.add(c.id());
        }
        var rows = jdbc.query("SELECT " + POST_COLS + " FROM feed_posts fp"
                        + " WHERE fp.author_id=?"
                        + " AND fp.status='PUBLISHED' AND fp.deleted_at IS NULL"
                        + " AND NOT fp.is_sponsored"
                        + " AND fp.post_type<>'REEL'"
                        + extra
                        + " ORDER BY fp.published_at DESC, fp.id DESC LIMIT ?",
                FeedService::post, append(params, limit + 1));
        return page(viewer, rows, limit, 0);
    }

    /**
     * Own posts across all communities — powers the profile Posts/Polls/Media
     * tabs. Optional postType and hasMedia filters; strict newest-first
     * keyset on (published_at, id). {@code total} counts the filtered set
     * (cursor excluded) for the profile stats row.
     */
    public MinePage myPosts(UUID viewer, String postType, boolean hasMedia,
            String cursor, int size) {
        if (postType != null && !POST_TYPES.contains(postType)) {
            throw bad("INVALID_POST_TYPE");
        }
        int limit = clamp(size);
        var filterParams = new ArrayList<Object>();
        filterParams.add(viewer);
        String filters = "";
        if (postType != null) {
            filters += " AND fp.post_type=?";
            filterParams.add(postType);
        }
        if (hasMedia) {
            filters += " AND EXISTS (SELECT 1 FROM feed_post_media fpm"
                    + " WHERE fpm.post_id=fp.id)";
        }
        // COUNT is only needed on the first page — the client caches it after
        // that. Subsequent pages pass a cursor so we skip the scan entirely.
        long total = cursor == null
                ? Optional.ofNullable(jdbc.queryForObject(
                        "SELECT count(*) FROM feed_posts fp WHERE fp.author_id=?"
                                + " AND fp.status='PUBLISHED' AND fp.deleted_at IS NULL"
                                + " AND NOT fp.is_sponsored"
                                + filters, Long.class, filterParams.toArray()))
                        .orElse(0L)
                : -1L; // -1 signals "not recomputed — use the value from the first page"
        var params = new ArrayList<>(filterParams);
        String page = filters;
        if (cursor != null) {
            var c = decode(cursor);
            page += " AND (fp.published_at, fp.id) < (?, ?)";
            params.add(java.sql.Timestamp.from(c.ts()));
            params.add(c.id());
        }
        var rows = jdbc.query("SELECT " + POST_COLS + " FROM feed_posts fp"
                        + " WHERE fp.author_id=? AND fp.status='PUBLISHED'"
                        + " AND fp.deleted_at IS NULL AND NOT fp.is_sponsored" + page
                        + " ORDER BY fp.published_at DESC, fp.id DESC LIMIT ?",
                FeedService::post, append(params, limit + 1));
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            var last = rows.get(rows.size() - 1);
            next = encode(0, last.publishedAt(), last.id());
        }
        return new MinePage(toItems(viewer, rows, null), next, total);
    }

    private static final int EXCERPT_LENGTH = 140;

    /** The post a reply sits under, only while the replier may still read it. */
    public record ReplyContext(String authorName, String excerpt) {
    }

    public record Reply(UUID id, UUID postId, String body, Instant createdAt,
            ReplyContext post) {
    }

    public record ReplyPage(List<Reply> items, String nextCursor) {
    }

    /**
     * The viewer's own comments, newest first. A reply stays listed when its
     * post has since become unreadable (removed, blocked, community left), but
     * then carries nothing of that post.
     */
    public ReplyPage myReplies(UUID viewer, String cursor, int size) {
        int limit = clamp(size);
        var params = new ArrayList<Object>();
        params.add(viewer);
        String extra = "";
        if (cursor != null) {
            var c = decode(cursor);
            extra = " AND (fc.created_at, fc.id) < (?, ?)";
            params.add(java.sql.Timestamp.from(c.ts()));
            params.add(c.id());
        }
        params.add(limit + 1);
        var rows = jdbc.query("SELECT id,post_id,author_id,parent_comment_id,body,"
                        + "created_at FROM feed_post_comments fc WHERE fc.author_id=?"
                        + " AND fc.deleted_at IS NULL AND fc.status='PUBLISHED'" + extra
                        + " ORDER BY fc.created_at DESC,fc.id DESC LIMIT ?",
                (rs, i) -> new CommentRow(rs.getObject("id", UUID.class),
                        rs.getObject("post_id", UUID.class),
                        rs.getObject("author_id", UUID.class),
                        rs.getObject("parent_comment_id", UUID.class),
                        rs.getString("body"), ts(rs, "created_at")),
                params.toArray());
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            var last = rows.get(rows.size() - 1);
            next = encode(0, last.createdAt(), last.id());
        }
        var contexts = replyContexts(viewer,
                rows.stream().map(CommentRow::postId).distinct().toList());
        return new ReplyPage(rows.stream().map(r -> new Reply(r.id(), r.postId(), r.body(),
                r.createdAt(), contexts.get(r.postId()))).toList(), next);
    }

    private Map<UUID, ReplyContext> replyContexts(UUID viewer, List<UUID> postIds) {
        if (postIds.isEmpty()) {
            return Map.of();
        }
        var ph = String.join(",", java.util.Collections.nCopies(postIds.size(), "?::uuid"));
        var readable = jdbc.query("SELECT " + POST_COLS + " FROM feed_posts fp WHERE fp.id IN ("
                        + ph + ") AND fp.status='PUBLISHED' AND fp.deleted_at IS NULL",
                FeedService::post, postIds.toArray()).stream()
                .filter(p -> canView(viewer, p)).toList();
        var names = new java.util.HashMap<UUID, String>();
        identity.profileSummaries(readable.stream().map(PostRow::authorId).toList())
                .forEach(a -> names.put(a.id(), a.displayName()));
        var out = new java.util.HashMap<UUID, ReplyContext>();
        for (var p : readable) {
            String text = p.title() != null && !p.title().isBlank() ? p.title() : p.body();
            if (text != null && text.length() > EXCERPT_LENGTH) {
                text = text.substring(0, EXCERPT_LENGTH).stripTrailing() + "…";
            }
            out.put(p.id(), new ReplyContext(names.get(p.authorId()), text));
        }
        return out;
    }

    private boolean canView(UUID viewer, PostRow p) {
        try {
            requireViewable(viewer, p);
            return true;
        } catch (ResponseStatusException denied) {
            return false;
        }
    }

    /** Reels — same feed modes, post_type filter. Nearby deferred (no geo col). */
    public FeedPage reelsFeed(UUID viewer, UUID communityId, String mode,
            String cursor, int size) {
        // Filter in SQL (ix_feed_posts_reel_community_published) — filtering a
        // mixed page afterwards returned short/empty pages with a live cursor.
        return communityFeed(viewer, communityId, "FOR_YOU", null, null, "REEL",
                "REELS", cursor, size);
    }

    private static Object[] append(List<Object> params, int limit) {
        var a = new ArrayList<>(params);
        a.add(limit);
        return a.toArray();
    }

    private static String prefix(String cols) {
        return "fp." + cols.replace(",", ",fp.");
    }

    private static int clamp(int size) {
        return size <= 0 ? DEFAULT_PAGE : Math.min(size, MAX_PAGE);
    }

    private FeedPage page(UUID viewer, List<PostRow> rows, int limit, int flag) {
        return page(viewer, rows, limit, flag, null);
    }

    private FeedPage page(UUID viewer, List<PostRow> rows, int limit, int flag,
            UUID viewedCommunityId) {
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            var last = rows.get(rows.size() - 1);
            next = encode(flag, last.publishedAt(), last.id());
        }
        return new FeedPage(toItems(viewer, rows, viewedCommunityId), next);
    }

    private static String encode(int flag, Instant ts, UUID id) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(
                (flag + "|" + ts + "|" + id).getBytes());
    }

    private record CursorParts(int flag, Instant ts, UUID id) {
    }

    private static CursorParts decode(String cursor) {
        try {
            var parts = new String(Base64.getUrlDecoder().decode(cursor))
                    .split("\\|");
            if (parts.length != 3) {
                throw bad("INVALID_CURSOR");
            }
            return new CursorParts(Integer.parseInt(parts[0]),
                    Instant.parse(parts[1]), UUID.fromString(parts[2]));
        } catch (IllegalArgumentException | NullPointerException e) {
            throw bad("INVALID_CURSOR");
        }
    }

    private void publish(UUID postId) {
        jdbc.update("UPDATE feed_posts SET status='PUBLISHED',"
                + " published_at=now(), updated_at=now() WHERE id=?", postId);
    }

    // =================== view tracking ===================

    @Transactional
    public void recordView(UUID userId, String contentType, UUID contentId) {
        if ("FEED_POST".equals(contentType)) {
            // Existence AND accessibility — a user cannot record views on
            // content they are not allowed to see (view-tracking abuse).
            requireViewable(userId, requirePost(contentId));
        }
        jdbc.update("INSERT INTO user_content_views(user_id,content_type,"
                        + "content_id) VALUES(?,?::content_reference_type,?)"
                        + " ON CONFLICT (user_id,content_type,content_id) DO UPDATE"
                        + " SET last_viewed_at=now(), view_count=user_content_views"
                        + ".view_count+1", userId, contentType, contentId);
    }

    // =================== reactions + saves ===================

    @Transactional
    public void react(UUID userId, UUID postId, String reaction) {
        var p = requirePost(postId);
        if (!REACTIONS.contains(reaction)) {
            throw bad("INVALID_REACTION");
        }
        requireViewable(userId, p);
        // xmax=0 only on a fresh insert: switching reactions never re-notifies.
        Boolean inserted = jdbc.queryForObject(
                "INSERT INTO feed_post_reactions(post_id,user_id,reaction_key)"
                        + " VALUES(?,?,?) ON CONFLICT (post_id,user_id) DO UPDATE"
                        + " SET reaction_key=EXCLUDED.reaction_key RETURNING (xmax=0)",
                Boolean.class, postId, userId, reaction);
        if (Boolean.TRUE.equals(inserted)) {
            notifyReaction(userId, p, reaction);
        }
    }

    /**
     * REACTION to the post author, deduplicated per (post, actor) so an
     * unreact/react cycle cannot spam them. Never self, never across a block.
     */
    private void notifyReaction(UUID actor, PostRow post, String reaction) {
        if (post.authorId().equals(actor) || !social.canInteract(actor, post.authorId())) {
            return;
        }
        String name = identity.profileSummary(actor)
                .map(a -> a.displayName() != null ? a.displayName() : a.username())
                .filter(n -> n != null && !n.isBlank())
                .map(n -> n.length() > 100 ? n.substring(0, 100) : n)
                .orElse("Someone");
        String verb = switch (reaction) {
            case "LIKE" -> " liked your post";
            case "LOVE" -> " loved your post";
            default -> " reacted to your post";
        };
        String text = post.title() != null && !post.title().isBlank() ? post.title() : post.body();
        String preview = text == null ? null
                : text.length() > 140 ? text.substring(0, 140) + "…" : text;
        notifications.notifyFrom(actor, post.authorId(), "REACTION", name + verb, preview,
                "FEED_POST", post.id(), "feed-reaction:" + post.id() + ":" + actor);
    }

    @Transactional
    public void unreact(UUID userId, UUID postId) {
        requirePost(postId);
        jdbc.update("DELETE FROM feed_post_reactions WHERE post_id=? AND user_id=?",
                postId, userId);
    }

    @Transactional
    public void save(UUID userId, UUID postId) {
        requireViewable(userId, requirePost(postId));
        jdbc.update("INSERT INTO post_saves(user_id,post_id) VALUES(?,?)"
                + " ON CONFLICT DO NOTHING", userId, postId);
    }

    @Transactional
    public void unsave(UUID userId, UUID postId) {
        jdbc.update("DELETE FROM post_saves WHERE user_id=? AND post_id=?",
                userId, postId);
    }

    /** Record a share event; each share inserts a post_shares row and the
     * share_count trigger keeps feed_posts.share_count in step. Returns the
     * updated count for immediate client display. */
    @Transactional
    public int share(UUID userId, UUID postId, String target) {
        var p = requirePost(postId);
        if (target != null && !SHARE_TARGETS.contains(target)) {
            throw bad("INVALID_SHARE_TARGET");
        }
        requireViewable(userId, p);
        jdbc.update("INSERT INTO post_shares(post_id,user_id,share_target)"
                        + " VALUES(?,?,?)", postId, userId, target);
        Integer count = jdbc.queryForObject(
                "SELECT share_count FROM feed_posts WHERE id=?",
                Integer.class, postId);
        return count == null ? 0 : count;
    }

    private void requireViewable(UUID viewer, PostRow p) {
        // Non-published content is only visible to its author and community
        // moderators — direct lookup must not leak drafts/deleted items.
        if (!"PUBLISHED".equals(p.status())) {
            if (!p.authorId().equals(viewer)
                    && !community.isModeratorOrAbove(viewer, p.communityId())) {
                throw forbidden("POST_NOT_VISIBLE");
            }
        }
        if (social.blockedWith(viewer, List.of(p.authorId())).contains(p.authorId())) {
            throw forbidden("BLOCKED");
        }
        if (!"COUNTRY".equals(p.scope())) {
            try {
                community.requireReadableModule(viewer, p.communityId(), moduleFor(p));
            } catch (ResponseStatusException denied) {
                // Not readable via the home community: a targeted post is still
                // visible through any community in its audience — exactly the
                // audience communityFeed lists it in.
                if (!inAudience(new ReadGate(viewer), p, null) && !boostedTo(viewer, p.id())) {
                    throw denied;
                }
            }
        }
    }

    /** People who are shown a running boost can open and answer the post like any other. */
    private boolean boostedTo(UUID viewer, UUID postId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT ad_feed_post_boosted_to(?,?)",
                Boolean.class, postId, viewer));
    }

    /** A post or comment author as others see them. */
    public record AuthorView(@JsonUnwrapped IdentityApi.ProfileSummary profile, boolean premiumBadge) {
    }

    public List<AuthorView> authors(java.util.Collection<UUID> ids) {
        var badges = billing.premiumBadgeHolders(ids);
        return identity.profileSummaries(ids).stream()
                .map(p -> new AuthorView(p, badges.contains(p.id()))).toList();
    }

    /** {@code breakdownIncluded} false means the rows are withheld, not that there are none. */
    public record PostStats(UUID postId, long views, long boostViews, int reactions, int comments,
            int shares, boolean breakdownIncluded, List<ViewsIn> communities, List<ViewsIn> countries) {
    }

    public record ViewsIn(UUID id, String name, long views) {
    }

    /** How far the author's own post reached; where it was seen needs POST_STATS_BREAKDOWN. */
    public PostStats stats(UUID author, UUID postId) {
        var p = requirePost(postId);
        if (!p.authorId().equals(author)) {
            throw forbidden("NOT_POST_AUTHOR");
        }
        record Row(ViewsIn community, UUID countryId, String country, long boosted) {
        }
        var rows = jdbc.query("SELECT v.community_id,c.name,v.feed_views+v.boost_views AS views,v.boost_views,"
                        + "co.id AS country_id,co.name AS country"
                        + " FROM feed_post_views(?) v LEFT JOIN communities c ON c.id=v.community_id"
                        + " LEFT JOIN countries co ON co.id=c.destination_country_id ORDER BY 3 DESC,2",
                (rs, i) -> new Row(new ViewsIn(rs.getObject("community_id", UUID.class),
                        rs.getString("name"), rs.getLong("views")), rs.getObject("country_id", UUID.class),
                        rs.getString("country"), rs.getLong("boost_views")), postId);
        boolean breakdown = billing.personalAccess(author, "POST_STATS_BREAKDOWN").included();
        var countries = new LinkedHashMap<UUID, ViewsIn>();
        rows.stream().filter(r -> r.countryId() != null).forEach(r -> countries.merge(r.countryId(),
                new ViewsIn(r.countryId(), r.country(), r.community().views()),
                (a, b) -> new ViewsIn(a.id(), a.name(), a.views() + b.views())));
        return new PostStats(postId, rows.stream().mapToLong(r -> r.community().views()).sum(),
                rows.stream().mapToLong(Row::boosted).sum(), p.reactionCount(), p.commentCount(),
                p.shareCount(), breakdown,
                breakdown ? rows.stream().map(Row::community).filter(c -> c.id() != null && c.views() > 0)
                        .toList() : List.of(),
                breakdown ? countries.values().stream().filter(c -> c.views() > 0)
                        .sorted(java.util.Comparator.comparingLong(ViewsIn::views).reversed()).toList()
                        : List.of());
    }

    private static String moduleFor(PostRow p) {
        return "COMMUNITY_HELP".equals(p.postType()) ? "COMMUNITY_HELP"
                : "REEL".equals(p.postType()) ? "REELS" : "FEED";
    }

    /**
     * Per-request memo of the viewer's community read decisions
     * ({@link CommunityApi#requireReadableModule}: membership, module rollout
     * and the Extended-community view entitlement).
     */
    private final class ReadGate {
        private final UUID viewer;
        private final Map<String, Optional<CommunityApi.CommunityContext>> decisions =
                new java.util.HashMap<>();
        private List<UUID> memberships;

        ReadGate(UUID viewer) {
            this.viewer = viewer;
        }

        Optional<CommunityApi.CommunityContext> readable(UUID communityId, String module) {
            return decisions.computeIfAbsent(communityId + "|" + module, k -> {
                try {
                    return Optional.of(community.requireReadableModule(viewer,
                            communityId, module));
                } catch (ResponseStatusException e) {
                    return Optional.empty();
                }
            });
        }

        List<UUID> memberships() {
            if (memberships == null) {
                memberships = community.membershipsOf(viewer).stream()
                        .map(CommunityApi.MembershipView::communityId).toList();
            }
            return memberships;
        }
    }

    /**
     * Single audience rule shared by detail/interaction checks and the
     * cross-community lists (following feed, my posts): the post is visible if
     * the viewer can read some community in its audience — the home community,
     * or, per target mode, a selected target / any same-origin community / any
     * community in the author's current country. Mirrors communityFeed's SQL.
     *
     * @param targets SELECTED_COMMUNITIES targets if already loaded, else null
     */
    private boolean inAudience(ReadGate gate, PostRow p, java.util.Collection<UUID> targets) {
        String module = moduleFor(p);
        if (gate.readable(p.communityId(), module).isPresent()) {
            return true;
        }
        String mode = p.targetMode();
        if ("SINGLE_COMMUNITY".equals(mode)) {
            return false;
        }
        java.util.Collection<UUID> selected = !"SELECTED_COMMUNITIES".equals(mode) ? null
                : targets != null ? targets
                : jdbc.queryForList("SELECT community_id FROM feed_post_communities"
                        + " WHERE post_id=?", UUID.class, p.id());
        for (UUID candidate : gate.memberships()) {
            if (candidate.equals(p.communityId())
                    || (selected != null && !selected.contains(candidate))) {
                continue;
            }
            var context = gate.readable(candidate, module);
            if (context.isEmpty()) {
                continue;
            }
            if (selected != null
                    || ("ALL_SAME_ORIGIN".equals(mode) && java.util.Objects.equals(
                            context.get().originCountryId(), p.authorOriginCountryId()))
                    || ("ALL_SAME_CURRENT_COUNTRY".equals(mode) && java.util.Objects.equals(
                            context.get().destinationCountryId(), p.authorCurrentCountryId()))) {
                return true;
            }
        }
        return false;
    }

    // =================== comments ===================

    @Transactional
    public CommentRow comment(UUID author, UUID postId, UUID parentId,
            String body) {
        var p = requirePost(postId);
        if (!p.commentsEnabled()) {
            throw bad("COMMENTS_DISABLED");
        }
        requireViewable(author, p);
        requireNotPostingRestricted(author, p.communityId());
        if (body == null || body.isBlank() || body.length() > 5000) {
            throw bad("INVALID_COMMENT");
        }
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO feed_post_comments(id,post_id,author_id,"
                        + "parent_comment_id,body) VALUES(?,?,?,?,?)",
                id, postId, author, parentId, body.trim());
        notifyComment(author, p, id, parentId, body.trim());
        return new CommentRow(id, postId, author, parentId, body.trim(),
                Instant.now());
    }

    /**
     * COMMENT to the post author and REPLY to the parent comment's author, via
     * the shared NotificationsApi (deduplicated per comment). Never notifies the
     * actor themself or a user blocked with the actor.
     */
    private void notifyComment(UUID actor, PostRow post, UUID commentId, UUID parentId,
            String body) {
        String preview = body.length() > 140 ? body.substring(0, 140) + "…" : body;
        String name = identity.profileSummary(actor)
                .map(a -> a.displayName() != null ? a.displayName() : a.username())
                .filter(n -> n != null && !n.isBlank())
                .map(n -> n.length() > 100 ? n.substring(0, 100) : n)   // title <= 180
                .orElse("Someone");
        UUID replyTo = parentId == null ? null : jdbc.query(
                "SELECT author_id FROM feed_post_comments WHERE id=? AND deleted_at IS NULL",
                (rs, i) -> rs.getObject(1, UUID.class), parentId).stream()
                .findFirst().orElse(null);
        if (replyTo != null && !replyTo.equals(actor) && social.canInteract(actor, replyTo)) {
            notifications.notifyFrom(actor, replyTo, "REPLY", name + " replied to your comment",
                    preview, "FEED_POST", post.id(), "feed-reply:" + commentId);
        }
        if (!post.authorId().equals(actor) && !post.authorId().equals(replyTo)) {
            notifications.notifyFrom(actor, post.authorId(), "COMMENT", name + " commented on your post",
                    preview, "FEED_POST", post.id(), "feed-comment:" + commentId);
        }
    }

    public record CommentPage(List<CommentRow> items, String nextCursor) {
    }

    /**
     * Comment page — keyset pagination on (created_at ASC, id ASC) using the
     * existing ix_feed_comments_post_created index. Replaces the old OFFSET
     * approach which scanned and discarded rows on every subsequent page.
     */
    public CommentPage comments(UUID viewer, UUID postId, String cursor, int size) {
        var p = requirePost(postId);
        requireViewable(viewer, p);
        int limit = clamp(size);
        var params = new ArrayList<Object>();
        params.add(postId);
        String extra = "";
        if (cursor != null) {
            var c = decode(cursor);
            extra = " AND (fc.created_at > ? OR (fc.created_at = ? AND fc.id > ?))";
            params.add(java.sql.Timestamp.from(c.ts()));
            params.add(java.sql.Timestamp.from(c.ts()));
            params.add(c.id());
        }
        params.add(limit + 1);
        var rows = jdbc.query("SELECT id,post_id,author_id,parent_comment_id,body,"
                        + "created_at FROM feed_post_comments fc WHERE fc.post_id=?"
                        + " AND fc.deleted_at IS NULL AND fc.status='PUBLISHED'"
                        + extra
                        + " ORDER BY fc.created_at ASC,fc.id ASC LIMIT ?",
                (rs, i) -> new CommentRow(rs.getObject("id", UUID.class),
                        rs.getObject("post_id", UUID.class),
                        rs.getObject("author_id", UUID.class),
                        rs.getObject("parent_comment_id", UUID.class),
                        rs.getString("body"), ts(rs, "created_at")),
                params.toArray());
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            var last = rows.get(rows.size() - 1);
            next = encode(0, last.createdAt(), last.id());
        }
        return new CommentPage(rows, next);
    }

    @Transactional
    public CommentRow updateComment(UUID actor, UUID commentId, String body) {
        var c = requireComment(commentId);
        if (!c.authorId().equals(actor)) {
            throw forbidden("NOT_AUTHOR");
        }
        jdbc.update("UPDATE feed_post_comments SET body=?, updated_at=now()"
                + " WHERE id=?", body.trim(), commentId);
        return new CommentRow(c.id(), c.postId(), c.authorId(), c.parentId(),
                body.trim(), c.createdAt());
    }

    @Transactional
    public void deleteComment(UUID actor, UUID commentId) {
        var c = requireComment(commentId);
        var p = requirePost(c.postId());
        if (!c.authorId().equals(actor)
                && !community.isModeratorOrAbove(actor, p.communityId())) {
            throw forbidden("NOT_AUTHOR");
        }
        jdbc.update("UPDATE feed_post_comments SET status='DELETED',"
                + " deleted_at=now(), updated_at=now() WHERE id=?", commentId);
    }

    private CommentRow requireComment(UUID id) {
        return jdbc.query("SELECT id,post_id,author_id,parent_comment_id,body,"
                        + "created_at FROM feed_post_comments WHERE id=?"
                        + " AND deleted_at IS NULL",
                (rs, i) -> new CommentRow(rs.getObject("id", UUID.class),
                        rs.getObject("post_id", UUID.class),
                        rs.getObject("author_id", UUID.class),
                        rs.getObject("parent_comment_id", UUID.class),
                        rs.getString("body"), ts(rs, "created_at")), id)
                .stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "COMMENT_NOT_FOUND"));
    }

    // =================== community help ===================

    @Transactional
    public Map<String, Object> createHelpPost(UUID author, UUID communityId,
            UUID categoryId, String kind, String title, String body,
            Instant expiresAt) {
        return createHelpPost(author, communityId, categoryId, kind, title,
                body, expiresAt, null, null);
    }

    @Transactional
    public Map<String, Object> createHelpPost(UUID author, UUID communityId,
            UUID categoryId, String kind, String title, String body,
            Instant expiresAt, List<UUID> mediaIds, List<String> tags) {
        if (!HELP_KINDS.contains(kind)) {
            throw bad("INVALID_HELP_KIND");
        }
        var p = createPost(author, communityId, "COMMUNITY_HELP", title, body,
                null, "COMMUNITY", categoryId, mediaIds, tags);
        jdbc.update("INSERT INTO community_help_posts(post_id,help_kind,"
                        + "expires_at) VALUES(?,?,?)", p.id(), kind,
                expiresAt == null ? null : java.sql.Timestamp.from(expiresAt));
        publish(p.id());
        return Map.of("post", requirePost(p.id()), "helpKind", kind,
                "helpStatus", "OPEN");
    }

    public Map<String, Object> helpStatus(UUID postId) {
        // Lazy expiry: an OPEN post past expires_at transitions to EXPIRED on
        // first read — avoids a scheduler for now (documented in the report).
        jdbc.update("UPDATE community_help_posts SET help_status='EXPIRED',"
                + " expired_at=now(), updated_at=now() WHERE post_id=?"
                + " AND help_status='OPEN' AND expires_at IS NOT NULL"
                + " AND expires_at < now()", postId);
        return jdbc.query("SELECT help_kind,help_status,expires_at,resolved_at,"
                        + "closed_at,expired_at FROM community_help_posts"
                        + " WHERE post_id=?", (rs, i) -> Map.<String,Object>of(
                        "helpKind", rs.getString("help_kind"),
                        "helpStatus", rs.getString("help_status"),
                        "expiresAt", rs.getTimestamp("expires_at") == null ? ""
                                : rs.getTimestamp("expires_at").toInstant().toString()),
                postId).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "HELP_POST_NOT_FOUND"));
    }

    @Transactional
    public Map<String, Object> setHelpStatus(UUID actor, UUID postId,
            String status) {
        var p = requirePost(postId);
        var cur = helpStatus(postId);
        var current = (String) cur.get("helpStatus");
        if (!p.authorId().equals(actor)
                && !community.isModeratorOrAbove(actor, p.communityId())) {
            throw forbidden("NOT_AUTHOR");
        }
        boolean valid = switch (current) {
            case "OPEN" -> OPEN_HELP_TRANSITIONS.contains(status);
            case "PAUSED" -> Set.of("OPEN", "RESOLVED", "CLOSED").contains(status);
            default -> false;                       // terminal states
        };
        if (!valid) {
            throw bad("INVALID_STATUS_TRANSITION");
        }
        String ts = switch (status) {
            case "RESOLVED" -> "resolved_at";
            case "CLOSED" -> "closed_at";
            case "EXPIRED" -> "expired_at";
            default -> null;
        };
        jdbc.update("UPDATE community_help_posts SET help_status=?,"
                        + (ts == null ? "" : ts + "=now(),")
                        + " updated_at=now() WHERE post_id=?", status, postId);
        return helpStatus(postId);
    }

    // =================== polls ===================

    private record LockedPoll(Instant closesAt, Instant closedAt,
            boolean allowMultiple, boolean allowVoteChange,
            boolean allowVoteWithdraw, boolean anonymousVoting,
            String resultsVisibility, int maxOptions, Instant databaseNow,
            PollRules.Status status) {
    }

    private record PollOptionSnapshot(UUID id, String text, int sortOrder,
            long voteCount, boolean myVote) {
    }

    private static final class PollBuilder {
        private UUID postId;
        private String question;
        private Instant closesAt;
        private Instant closedAt;
        private boolean allowMultiple;
        private boolean allowVoteChange;
        private boolean allowVoteWithdraw;
        private boolean anonymousVoting;
        private int maxOptions;
        private String visibility;
        private long totalVoters;
        private long totalVotes;
        private PollRules.Status status;
        private final List<PollOptionSnapshot> options = new ArrayList<>();

        private PollResponse build() {
            var myVotes = options.stream().filter(PollOptionSnapshot::myVote)
                    .map(PollOptionSnapshot::id).toList();
            boolean visible = PollRules.resultsVisible(visibility,
                    !myVotes.isEmpty(), status);
            var responseOptions = options.stream().map(o ->
                    new PollOptionResponse(o.id(), o.text(), o.sortOrder(),
                            visible ? o.voteCount() : null,
                            visible ? PollRules.percentage(o.voteCount(), totalVoters)
                                    : null)).toList();
            return new PollResponse(postId, question, status, closesAt, closedAt,
                    allowMultiple, allowVoteChange, allowVoteWithdraw,
                    anonymousVoting, maxOptions, ResultsVisibility.valueOf(visibility),
                    visible, visible ? totalVoters : null,
                    visible ? totalVotes : null, myVotes, responseOptions);
        }
    }

    private Instant databaseNow() {
        return jdbc.queryForObject("SELECT now()", Instant.class);
    }

    private void lockActor(String namespace, UUID actor) {
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended("
                + "? || ?::text, 0))", Object.class, namespace, actor);
    }

    private void checkCreateRate(UUID author) {
        lockActor("diasporum.feed.polls.create.", author);
        int created = Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM feed_posts WHERE author_id=?"
                        + " AND post_type='POLL'"
                        + " AND created_at > now() - interval '1 hour'",
                Integer.class, author)).orElse(0);
        if (created >= pollCreatePerHour) {
            throw tooMany("POLL_CREATE_RATE_LIMIT");
        }
    }

    private void checkVoteRate(UUID voter) {
        lockActor("diasporum.feed.polls.vote.", voter);
        int votes = Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM feed_poll_votes WHERE user_id=?"
                        + " AND created_at > now() - interval '1 minute'",
                Integer.class, voter)).orElse(0);
        if (votes >= pollVotePerMinute) {
            throw tooMany("POLL_VOTE_RATE_LIMIT");
        }
    }

    @Transactional
    public PollResponse createPoll(UUID author, UUID communityId, UUID categoryId,
            String question, List<String> options, Instant closesAt) {
        return createPoll(author, communityId, categoryId, question, options, null,
                closesAt, false, false, false, false, "AFTER_VOTING");
    }

    @Transactional
    public PollResponse createPoll(UUID author, UUID communityId, UUID categoryId,
            String question, List<String> options, Integer maxOptions,
            Instant closesAt, boolean allowMultiple, boolean allowVoteChange,
            boolean allowVoteWithdraw, boolean anonymousVoting,
            String resultsVisibility) {
        checkCreateRate(author);
        String normalizedQuestion = validated(() -> PollRules.question(question));
        var normalizedOptions = validated(
                () -> PollRules.options(options, maxOptions));
        Instant deadline = validated(
                () -> PollRules.futureDeadline(closesAt, databaseNow()));
        String visibility = validated(() -> ResultsVisibility.valueOf(
                resultsVisibility == null ? "AFTER_VOTING" : resultsVisibility).name());
        var parent = createPost(author, communityId, "POLL", null,
                normalizedQuestion, null, "COMMUNITY", categoryId, null, null, true);
        jdbc.update("INSERT INTO feed_polls(post_id,closes_at,max_options,"
                        + "allow_multiple,allow_vote_change,allow_vote_withdraw,"
                        + "anonymous_voting,results_visibility) VALUES(?,?,?,?,?,?,?,?)",
                parent.id(), deadline == null ? null : java.sql.Timestamp.from(deadline),
                normalizedOptions.maxOptions(), allowMultiple, allowVoteChange,
                allowVoteWithdraw, anonymousVoting, visibility);
        int order = 0;
        for (String option : normalizedOptions.values()) {
            jdbc.update("INSERT INTO feed_poll_options(id,post_id,option_text,"
                    + "sort_order) VALUES(?,?,?,?)", UUID.randomUUID(), parent.id(),
                    option, order++);
        }
        publish(parent.id());
        return poll(parent.id(), author);
    }

    public PollResponse poll(UUID postId, UUID viewer) {
        requireViewable(viewer, requirePost(postId));
        var response = pollResponses(viewer, List.of(postId)).get(postId);
        if (response == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "POLL_NOT_FOUND");
        }
        return response;
    }

    /** One statement provides a consistent metadata/vote snapshot for every Poll. */
    private Map<UUID, PollResponse> pollResponses(UUID viewer, List<UUID> postIds) {
        if (postIds.isEmpty()) {
            return Map.of();
        }
        String placeholders = String.join(",", java.util.Collections.nCopies(
                postIds.size(), "?::uuid"));
        String sql = "WITH current_votes AS MATERIALIZED ("
                + " SELECT v.option_id,v.user_id,o.post_id FROM feed_poll_votes v"
                + " JOIN feed_poll_options o ON o.id=v.option_id"
                + " WHERE o.post_id IN (" + placeholders + ")),"
                + " totals AS (SELECT post_id,count(DISTINCT user_id) total_voters,"
                + " count(*) total_votes FROM current_votes GROUP BY post_id)"
                + " SELECT p.post_id,f.body question,p.closes_at,p.closed_at,"
                + " p.allow_multiple,p.allow_vote_change,p.allow_vote_withdraw,"
                + " p.anonymous_voting,p.max_options,p.results_visibility,now() db_now,"
                + " o.id option_id,o.option_text,o.sort_order,"
                + " (SELECT count(*) FROM current_votes cv WHERE cv.option_id=o.id) vote_count,"
                + " COALESCE(t.total_voters,0) total_voters,"
                + " COALESCE(t.total_votes,0) total_votes,"
                + " EXISTS(SELECT 1 FROM current_votes cv WHERE cv.option_id=o.id"
                + " AND cv.user_id=?) my_vote"
                + " FROM feed_polls p JOIN feed_posts f ON f.id=p.post_id"
                + " LEFT JOIN feed_poll_options o ON o.post_id=p.post_id"
                + " LEFT JOIN totals t ON t.post_id=p.post_id"
                + " WHERE p.post_id IN (" + placeholders + ")"
                + " ORDER BY p.post_id,o.sort_order";
        var args = new ArrayList<>();
        args.addAll(postIds);
        args.add(viewer);
        args.addAll(postIds);
        Map<UUID, PollBuilder> builders = jdbc.query(sql, rs -> {
            Map<UUID, PollBuilder> result = new LinkedHashMap<>();
            while (rs.next()) {
                UUID postId = rs.getObject("post_id", UUID.class);
                var b = result.computeIfAbsent(postId, ignored -> new PollBuilder());
                if (b.postId == null) {
                    b.postId = postId;
                    b.question = rs.getString("question");
                    b.closesAt = ts(rs, "closes_at");
                    b.closedAt = ts(rs, "closed_at");
                    b.allowMultiple = rs.getBoolean("allow_multiple");
                    b.allowVoteChange = rs.getBoolean("allow_vote_change");
                    b.allowVoteWithdraw = rs.getBoolean("allow_vote_withdraw");
                    b.anonymousVoting = rs.getBoolean("anonymous_voting");
                    b.maxOptions = rs.getInt("max_options");
                    b.visibility = rs.getString("results_visibility");
                    b.totalVoters = rs.getLong("total_voters");
                    b.totalVotes = rs.getLong("total_votes");
                    b.status = PollRules.status(b.closesAt, b.closedAt,
                            ts(rs, "db_now"));
                }
                UUID optionId = rs.getObject("option_id", UUID.class);
                if (optionId != null) {
                    b.options.add(new PollOptionSnapshot(optionId,
                            rs.getString("option_text"), rs.getInt("sort_order"),
                            rs.getLong("vote_count"), rs.getBoolean("my_vote")));
                }
            }
            return result;
        }, args.toArray());
        Map<UUID, PollResponse> responses = new LinkedHashMap<>();
        builders.forEach((id, builder) -> responses.put(id, builder.build()));
        return responses;
    }

    private LockedPoll lockPoll(UUID postId) {
        return jdbc.query("SELECT closes_at,closed_at,allow_multiple,"
                        + "allow_vote_change,allow_vote_withdraw,anonymous_voting,"
                        + "results_visibility,max_options,now() db_now"
                        + " FROM feed_polls WHERE post_id=? FOR UPDATE",
                (rs, i) -> {
                    Instant closesAt = ts(rs, "closes_at");
                    Instant closedAt = ts(rs, "closed_at");
                    Instant now = ts(rs, "db_now");
                    return new LockedPoll(closesAt, closedAt,
                            rs.getBoolean("allow_multiple"),
                            rs.getBoolean("allow_vote_change"),
                            rs.getBoolean("allow_vote_withdraw"),
                            rs.getBoolean("anonymous_voting"),
                            rs.getString("results_visibility"), rs.getInt("max_options"),
                            now, PollRules.status(closesAt, closedAt, now));
                }, postId).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "POLL_NOT_FOUND"));
    }

    private void requirePollManager(UUID actor, PostRow post) {
        if (!post.authorId().equals(actor)
                && !community.isModeratorOrAbove(actor, post.communityId())) {
            throw forbidden("NOT_POLL_MANAGER");
        }
    }

    private boolean hasVotes(UUID postId) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM feed_poll_votes v"
                        + " JOIN feed_poll_options o ON o.id=v.option_id"
                        + " WHERE o.post_id=?)", Boolean.class, postId));
    }

    private List<UUID> currentVotes(UUID postId, UUID voter) {
        return jdbc.queryForList("SELECT v.option_id FROM feed_poll_votes v"
                + " JOIN feed_poll_options o ON o.id=v.option_id"
                + " WHERE o.post_id=? AND v.user_id=? ORDER BY o.sort_order",
                UUID.class, postId, voter);
    }

    @Transactional
    public PollResponse updatePoll(UUID actor, UUID postId, String question,
            List<String> options, Integer maxOptions, Instant closesAt,
            Boolean allowMultiple, Boolean allowVoteChange,
            Boolean allowVoteWithdraw, Boolean anonymousVoting,
            String resultsVisibility) {
        var parent = requirePost(postId);
        requirePollManager(actor, parent);
        var current = lockPoll(postId);
        boolean voted = hasVotes(postId);
        boolean policyChange = maxOptions != null || allowMultiple != null
                || allowVoteChange != null || allowVoteWithdraw != null
                || anonymousVoting != null || resultsVisibility != null;
        if (voted && options != null) {
            throw conflict("POLL_OPTIONS_LOCKED");
        }
        if (voted && policyChange) {
            throw conflict("POLL_POLICY_LOCKED");
        }
        if (closesAt != null && current.status() != PollRules.Status.ACTIVE) {
            throw conflict("POLL_NOT_ACTIVE");
        }
        String normalizedQuestion = question == null ? null
                : validated(() -> PollRules.question(question));
        int targetMax = maxOptions == null ? current.maxOptions() : maxOptions;
        PollRules.ValidatedOptions normalizedOptions = null;
        if (options != null) {
            normalizedOptions = validated(() -> PollRules.options(options, targetMax));
        } else {
            int optionCount = jdbc.queryForObject("SELECT count(*) FROM"
                    + " feed_poll_options WHERE post_id=?", Integer.class, postId);
            validated(() -> {
                PollRules.validateMaxOptions(targetMax, optionCount);
                return null;
            });
        }
        Instant deadline = closesAt == null ? null : validated(
                () -> PollRules.futureDeadline(closesAt, current.databaseNow()));
        String visibility = resultsVisibility == null ? null : validated(
                () -> ResultsVisibility.valueOf(resultsVisibility).name());
        if (normalizedQuestion != null) {
            jdbc.update("UPDATE feed_posts SET body=?,updated_at=now() WHERE id=?",
                    normalizedQuestion, postId);
        }
        List<UUID> existingIds = options == null ? List.of() : jdbc.queryForList(
                "SELECT id FROM feed_poll_options WHERE post_id=? ORDER BY sort_order",
                UUID.class, postId);
        if (normalizedOptions != null) {
            int common = Math.min(existingIds.size(), normalizedOptions.values().size());
            for (int i = 0; i < common; i++) {
                jdbc.update("UPDATE feed_poll_options SET option_text=? WHERE id=?",
                        normalizedOptions.values().get(i), existingIds.get(i));
            }
            for (int i = existingIds.size() - 1;
                    i >= normalizedOptions.values().size(); i--) {
                jdbc.update("DELETE FROM feed_poll_options WHERE id=?", existingIds.get(i));
            }
        }
        jdbc.update("UPDATE feed_polls SET max_options=?,"
                + "allow_multiple=COALESCE(?,allow_multiple),"
                + "allow_vote_change=COALESCE(?,allow_vote_change),"
                + "allow_vote_withdraw=COALESCE(?,allow_vote_withdraw),"
                + "anonymous_voting=COALESCE(?,anonymous_voting),"
                + "results_visibility=COALESCE(?,results_visibility),"
                + "closes_at=COALESCE(?::timestamptz,closes_at) WHERE post_id=?",
                targetMax, allowMultiple, allowVoteChange, allowVoteWithdraw,
                anonymousVoting, visibility,
                deadline == null ? null : java.sql.Timestamp.from(deadline), postId);
        if (normalizedOptions != null) {
            for (int i = existingIds.size(); i < normalizedOptions.values().size(); i++) {
                jdbc.update("INSERT INTO feed_poll_options(id,post_id,option_text,"
                        + "sort_order) VALUES(?,?,?,?)", UUID.randomUUID(), postId,
                        normalizedOptions.values().get(i), i);
            }
        }
        return poll(postId, actor);
    }

    @Transactional
    public PollResponse vote(UUID voter, UUID optionId, boolean withdraw) {
        UUID postId = jdbc.query("SELECT post_id FROM feed_poll_options WHERE id=?",
                (rs, i) -> rs.getObject(1, UUID.class), optionId).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "OPTION_NOT_FOUND"));
        requireViewable(voter, requirePost(postId));
        var current = lockPoll(postId);
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended("
                + "?::text || ':' || ?::text, 0))", Object.class, postId, voter);
        if (current.status() != PollRules.Status.ACTIVE) {
            throw conflict("POLL_CLOSED");
        }
        var myVotes = currentVotes(postId, voter);
        if (withdraw) {
            if (!myVotes.contains(optionId)) {
                return poll(postId, voter);
            }
            jdbc.update("DELETE FROM feed_poll_votes WHERE option_id=? AND user_id=?",
                    optionId, voter);
            return poll(postId, voter);
        }
        if (myVotes.contains(optionId)) {
            return poll(postId, voter);
        }
        try {
            if (!current.allowMultiple() && !myVotes.isEmpty()) {
                jdbc.update("UPDATE feed_poll_votes SET option_id=?"
                        + " WHERE option_id=? AND user_id=?", optionId,
                        myVotes.get(0), voter);
            } else {
                checkVoteRate(voter);
                jdbc.update("INSERT INTO feed_poll_votes(option_id,user_id) VALUES(?,?)",
                        optionId, voter);
            }
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            throw conflict("VOTE_CONFLICT");
        }
        return poll(postId, voter);
    }

    @Transactional
    public PollResponse closePoll(UUID actor, UUID postId) {
        var parent = requirePost(postId);
        requirePollManager(actor, parent);
        var current = lockPoll(postId);
        if (current.closedAt() != null) {
            return poll(postId, actor);
        }
        if (current.status() != PollRules.Status.ACTIVE) {
            throw conflict("POLL_NOT_ACTIVE");
        }
        jdbc.update("UPDATE feed_polls SET closed_at=now(),closed_by=? WHERE post_id=?",
                actor, postId);
        return poll(postId, actor);
    }

    public UUID reportPost(UUID actor, UUID postId, String reason, String details) {
        var post = requirePost(postId);
        requireViewable(actor, post);
        return moderation.createReport(new ModerationApi.CreateReportCommand(actor,
                post.countryId(), post.communityId(), "FEED_POST", postId,
                reason, details));
    }

    public UUID reportComment(UUID actor, UUID commentId, String reason, String details) {
        var c = requireComment(commentId);
        var post = requirePost(c.postId());
        requireViewable(actor, post);
        return moderation.createReport(new ModerationApi.CreateReportCommand(actor,
                post.countryId(), post.communityId(), "FEED_COMMENT", commentId,
                reason, details));
    }

    // =================== FeedApi surface ===================

    public PostRow getPost(UUID viewer, UUID id) {
        var p = requirePost(id);
        requireViewable(viewer, p);
        return p;
    }

    /**
     * Post detail plus its hashtags and attachment metadata. categoryName is
     * the practical category's display name (null when uncategorised), the
     * same label the feed card shows.
     */
    public record PostDetail(PostRow post, List<String> tags,
            List<MediaAttachment> media, String viewerReaction, boolean saved,
            String categoryName) {
    }

    public PostDetail postDetail(UUID viewer, UUID id) {
        var p = requirePost(id);
        requireViewable(viewer, p);
        var tags = jdbc.queryForList("SELECT ft.display_name FROM feed_post_tags"
                + " fpt JOIN feed_tags ft ON ft.id=fpt.tag_id"
                + " WHERE fpt.post_id=? ORDER BY fpt.sort_order",
                String.class, id);
        var ids = mediaIds(id);
        var byId = new java.util.HashMap<UUID, MediaApi.AssetView>();
        media.assets(ids).forEach(a -> byId.put(a.id(), a));
        var attachments = ids.stream().map(byId::get)
                .filter(java.util.Objects::nonNull)
                .map(a -> new MediaAttachment(a.id(), a.purpose(), a.mimeType(),
                        a.durationMs(), a.sizeBytes()))
                .toList();
        var viewerReaction = jdbc.query("SELECT reaction_key FROM feed_post_reactions"
                        + " WHERE user_id=? AND post_id=?",
                (rs, i) -> rs.getString(1), viewer, id).stream().findFirst().orElse(null);
        var saved = !jdbc.queryForList("SELECT 1 FROM post_saves"
                + " WHERE user_id=? AND post_id=?", Integer.class, viewer, id).isEmpty();
        var categoryName = p.categoryId() == null ? null
                : jdbc.queryForList("SELECT name FROM country_categories WHERE id=?",
                        String.class, p.categoryId()).stream().findFirst().orElse(null);
        return new PostDetail(p, tags, attachments, viewerReaction, saved, categoryName);
    }

    /**
     * Parent-authorized feed media delivery: the media must be attached to a
     * feed post the viewer can see (publication, membership, block,
     * moderation), then a short-lived URL is issued by the media module.
     */
    public String mediaDownloadUrl(UUID viewer, UUID mediaId) {
        var postIds = jdbc.query("SELECT post_id FROM feed_post_media WHERE media_id=?",
                (rs, i) -> rs.getObject(1, UUID.class), mediaId);
        if (postIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "MEDIA_NOT_FOUND");
        }
        // The same owned video may be attached to several posts. A deleted or
        // inaccessible parent must not mask another parent the viewer can see.
        if (postIds.stream().noneMatch(id -> canView(viewer, id))) {
            throw forbidden("MEDIA_NOT_ACCESSIBLE");
        }
        return media.authorizedDownloadUrl(mediaId);
    }

    public boolean canView(UUID viewer, UUID id) {
        try {
            requireViewable(viewer, requirePost(id));
            return true;
        } catch (ResponseStatusException e) {
            return false;
        }
    }

    public int commentCount(UUID postId) {
        Integer n = jdbc.queryForObject("SELECT comment_count FROM feed_posts"
                + " WHERE id=?", Integer.class, postId);
        return n == null ? 0 : n;
    }

    public int reactionCount(UUID postId) {
        Integer n = jdbc.queryForObject("SELECT reaction_count FROM feed_posts"
                + " WHERE id=?", Integer.class, postId);
        return n == null ? 0 : n;
    }

    public java.util.List<com.diasporum.backend.feed.FeedApi.PostView> apiPosts(
            java.util.Collection<UUID> ids) {
        if (ids == null || ids.isEmpty()) {
            return java.util.List.of();
        }
        String ph = String.join(",", java.util.Collections.nCopies(
                ids.size(), "?::uuid"));
        return jdbc.query("SELECT " + POST_COLS + " FROM feed_posts"
                        + " WHERE id IN (" + ph + ") AND status<>'DELETED'",
                FeedService::post, ids.toArray()).stream()
                .map(p -> new com.diasporum.backend.feed.FeedApi.PostView(p.id(),
                        p.authorId(), p.communityId(), p.countryId(),
                        p.postType(), p.status(), p.scope(), p.title(), p.body(),
                        p.publishedAt()))
                .toList();
    }

    public Optional<com.diasporum.backend.feed.FeedApi.PostView> apiPost(UUID id) {
        return jdbc.query("SELECT " + POST_COLS + " FROM feed_posts WHERE id=?",
                        FeedService::post, id).stream().findFirst()
                .filter(p -> !"DELETED".equals(p.status()))
                .map(p -> new com.diasporum.backend.feed.FeedApi.PostView(p.id(),
                        p.authorId(), p.communityId(), p.countryId(),
                        p.postType(), p.status(), p.scope(), p.title(), p.body(),
                        p.publishedAt()));
    }
}
