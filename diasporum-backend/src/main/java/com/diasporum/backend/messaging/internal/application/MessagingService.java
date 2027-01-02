package com.diasporum.backend.messaging.internal.application;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.feed.FeedApi;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.media.MediaApi;
import com.diasporum.backend.messaging.MatchIdentityProvider;
import com.diasporum.backend.moderation.ModerationApi;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.shopmarketplace.ShopMarketplaceApi;
import com.diasporum.backend.social.SocialApi;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Direct-messaging core (v10.12 §9.2–9.4): canonical context-aware
 * conversations, message requests, sequence-scoped history and read cursors.
 *
 * <p>The database owns ordering/uniqueness invariants (canonical participant
 * ordering, context validation, sequence allocation, preview maintenance,
 * read-cursor monotonicity, single-initial-message enforcement). This service
 * owns authorization: participant membership (re-checked per request,
 * including live Business Account membership), account status, privacy
 * ({@code dm_permission}/{@code allow_message_requests}), blocks, DM mutes
 * and message-request policy.
 */
@Service
public class MessagingService {

    /**
     * Context types a new conversation may use. Retired marketplace contexts (property,
     * vehicle, job, spare bag, service request — owner decision Q1) are gone for new
     * threads; existing threads with those contexts remain readable by their participants.
     */
    static final Set<String> CONTEXT_TYPES = Set.of("GENERAL", "BUSINESS_PROFILE", "EVENT",
            "COMMUNITY_HELP_POST", "SHOP", "SHOP_PRODUCT", "SHOP_ORDER");

    /**
     * Context types the schema allows but whose DB trigger performs no
     * resource/participant validation. They are accepted only through the
     * module API ({@link #ensureContextConversation}), where the owning module
     * has already authorised the pair; REST callers get INVALID_CONTEXT_TYPE so
     * an invented context id can never open an ACCEPTED thread.
     */
    static final Set<String> MODULE_CONTEXT_TYPES = Set.of();

    /** M4: purposes valid for direct-message attachments. */
    private static final Set<String> ATTACHMENT_PURPOSES =
            Set.of("MESSAGE_IMAGE", "MESSAGE_DOCUMENT");

    private static final int DEFAULT_PAGE = 20;
    private static final int MAX_PAGE = 50;
    private static final int MAX_BODY = 10_000;

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;
    private final SocialApi social;
    private final CommunityApi community;
    private final BusinessAccountsApi businesses;
    private final FeedApi feed;
    private final MediaApi media;
    private final ShopMarketplaceApi shopMarketplace;
    private final MessagingProperties props;
    private final ModerationApi moderation;
    private final NotificationsApi notifications;
    private final ConversationIdentityResolver identityResolver;
    private final MatchIdentityProvider matchIdentities;
    private final org.springframework.context.ApplicationEventPublisher events;

    public MessagingService(JdbcTemplate jdbc, IdentityApi identity,
            SocialApi social, CommunityApi community,
            BusinessAccountsApi businesses, FeedApi feed, MediaApi media,
            ShopMarketplaceApi shopMarketplace,
            MessagingProperties props, ModerationApi moderation,
            NotificationsApi notifications,
            ConversationIdentityResolver identityResolver,
            MatchIdentityProvider matchIdentities,
            org.springframework.context.ApplicationEventPublisher events) {
        this.matchIdentities = matchIdentities;
        this.events = events;
        this.moderation = moderation;
        this.notifications = notifications;
        this.jdbc = jdbc;
        this.identity = identity;
        this.social = social;
        this.community = community;
        this.businesses = businesses;
        this.feed = feed;
        this.media = media;
        this.shopMarketplace = shopMarketplace;
        this.props = props;
        this.identityResolver = identityResolver;
    }

    // =================== endpoints ===================

    /** A conversation endpoint identity: a personal user, or a Business
     * Account whose canonical representative user id is stored alongside. */
    record Endpoint(UUID userId, UUID businessAccountId) {
        /** Canonical identity key - mirrors the schema ordering expression. */
        String key() {
            return businessAccountId != null
                    ? "B:" + businessAccountId : "U:" + userId;
        }

        boolean business() {
            return businessAccountId != null;
        }
    }

    private static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }

    private static ResponseStatusException forbidden(String code) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, code);
    }

    private static ResponseStatusException notFound(String code) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, code);
    }

    private static ResponseStatusException tooMany(String code) {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, code);
    }

    // =================== abuse protection ===================

    /**
     * Transaction-scoped advisory lock serialising quota checks per acting
     * user - concurrent creates/sends by the same actor are evaluated
     * one-at-a-time so count-then-insert cannot overshoot a limit. Device and
     * session independent, and identical for business acting since quotas key
     * on the acting user id.
     */
    private void lockActor(UUID actor) {
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended("
                + "'diasporum.messaging.' || ?::text, 0))", Object.class, actor);
    }

    private void checkCreateQuota(UUID actor) {
        int hourly = Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM direct_conversations"
                        + " WHERE created_by=?"
                        + " AND created_at > now() - interval '1 hour'",
                Integer.class, actor)).orElse(0);
        if (hourly >= props.createPerHour()) {
            throw tooMany("CONVERSATION_CREATE_RATE_LIMIT");
        }
        int daily = Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM direct_conversations"
                        + " WHERE created_by=?"
                        + " AND created_at > now() - interval '1 day'",
                Integer.class, actor)).orElse(0);
        if (daily >= props.createPerDay()) {
            throw tooMany("CONVERSATION_DAILY_QUOTA_EXCEEDED");
        }
    }

    private void checkSendRate(UUID actor) {
        int sent = Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM direct_messages"
                        + " WHERE sender_id=?"
                        + " AND created_at > now() - interval '1 minute'",
                Integer.class, actor)).orElse(0);
        if (sent >= props.sendPerMinute()) {
            throw tooMany("MESSAGE_SEND_RATE_LIMIT");
        }
    }

    /** Caps outstanding outbound REQUESTED requests per acting user -
     * request spam is bounded regardless of how many recipients are tried. */
    private void checkPendingRequestCap(UUID actor) {
        int pending = Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM message_requests"
                        + " WHERE sender_id=? AND status='REQUESTED'",
                Integer.class, actor)).orElse(0);
        if (pending >= props.maxPendingRequests()) {
            throw tooMany("MESSAGE_REQUEST_LIMIT");
        }
    }

    /**
     * Maps trigger-level rejections to stable codes without leaking whether a
     * resource exists - existence/publication/OPEN failures all surface as
     * {@code CONTEXT_NOT_AVAILABLE} so unauthorized callers cannot probe ids.
     */
    private ResponseStatusException conversationRejected(
            DataIntegrityViolationException e) {
        String m = String.valueOf(e.getMostSpecificCause().getMessage());
        if (m.contains("must be a conversation participant")
                || m.contains("contact request participants")
                || m.contains("customer/provider identities")) {
            return bad("CONTEXT_RECIPIENT_MISMATCH");
        }
        if (m.contains("not authorised to act")) {
            return forbidden("NOT_AUTHORIZED_ACTOR");
        }
        if (m.contains("message-request acceptance")) {
            return bad("CONTEXT_REQUEST_UNSUPPORTED");
        }
        return forbidden("CONTEXT_NOT_AVAILABLE");
    }

    private void requireActiveUser(UUID userId, String code) {
        var p = identity.profileSummary(userId)
                .orElseThrow(() -> notFound("USER_NOT_FOUND"));
        if (!"ACTIVE".equals(p.accountStatus())) {
            throw forbidden(code);
        }
    }

    /** Resolves the endpoint the authenticated actor speaks for. */
    private Endpoint actorEndpoint(UUID actor, UUID actingBusinessAccountId) {
        requireActiveUser(actor, "ACCOUNT_NOT_ACTIVE");
        if (actingBusinessAccountId == null) {
            return new Endpoint(actor, null);
        }
        var biz = businesses.accountSummary(actingBusinessAccountId)
                .orElseThrow(() -> notFound("BUSINESS_ACCOUNT_NOT_FOUND"));
        if (!"ACTIVE".equals(biz.status())) {
            throw forbidden("BUSINESS_ACCOUNT_NOT_ACTIVE");
        }
        if (!businesses.isActiveMember(actor, actingBusinessAccountId)) {
            throw forbidden("NOT_BUSINESS_MEMBER");
        }
        if (!businesses.canMessageAs(actor, actingBusinessAccountId)) {
            // Member, but their role carries no messaging capability.
            throw forbidden("BUSINESS_ROLE_NO_MESSAGING");
        }
        UUID rep = businesses.representativeUserId(actingBusinessAccountId)
                .orElseThrow(() -> bad("BUSINESS_ACCOUNT_NO_REPRESENTATIVE"));
        return new Endpoint(rep, actingBusinessAccountId);
    }

    /** Resolves the recipient endpoint for a requested conversation. */
    private Endpoint recipientEndpoint(String contextType, UUID contextId,
            UUID recipientUserId, UUID recipientBusinessAccountId,
            Endpoint actorEndpoint, UUID actor) {
        if ("COMMUNITY_HELP_POST".equals(contextType)) {
            // Counterparty is the post author - derived server-side, never
            // trusted from the client.
            var post = feed.post(contextId)
                    .orElseThrow(() -> notFound("CONTEXT_NOT_FOUND"));
            if (!"COMMUNITY_HELP".equals(post.postType())) {
                throw bad("CONTEXT_TYPE_MISMATCH");
            }
            if (!feed.canView(actor, contextId)) {
                throw forbidden("CONTEXT_NOT_VISIBLE");
            }
            if (!"OPEN".equals(feed.helpStatus(contextId).orElse(""))) {
                throw bad("HELP_POST_NOT_OPEN");
            }
            return new Endpoint(post.authorId(), null);
        }
        if (isShopContext(contextType)) {
            // Counterparty is the shop seller (or order customer for seller-side
            // actors) - derived server-side, never trusted from the client.
            var cp = shopMarketplace.conversationCounterparty(actor,
                    actorEndpoint.businessAccountId(), contextType, contextId)
                    .orElseThrow(() -> notFound("CONTEXT_NOT_FOUND"));
            return new Endpoint(cp.userId(), cp.businessAccountId());
        }
        if ((recipientUserId == null) == (recipientBusinessAccountId == null)) {
            throw bad("RECIPIENT_REQUIRED");
        }
        if (recipientBusinessAccountId != null) {
            var biz = businesses.accountSummary(recipientBusinessAccountId)
                    .orElseThrow(() -> notFound("BUSINESS_ACCOUNT_NOT_FOUND"));
            if (!"ACTIVE".equals(biz.status())) {
                throw bad("BUSINESS_ACCOUNT_NOT_ACTIVE");
            }
            UUID rep = businesses.representativeUserId(recipientBusinessAccountId)
                    .orElseThrow(() -> bad("BUSINESS_ACCOUNT_NO_REPRESENTATIVE"));
            return new Endpoint(rep, recipientBusinessAccountId);
        }
        return new Endpoint(recipientUserId, null);
    }

    private void requireEndpointReachable(Endpoint e) {
        if (e.business()) {
            // already validated ACTIVE at resolution time
            return;
        }
        requireActiveUser(e.userId(), "RECIPIENT_NOT_ACTIVE");
    }

    // =================== row types ===================

    public record ConversationRow(UUID id, UUID participantAId,
            UUID participantBId, UUID participantABizId,
            UUID participantBBizId, String contextType, UUID contextId,
            String status, UUID createdBy, long lastMessageSeq,
            Instant lastMessageAt, String lastMessagePreview,
            Instant createdAt) {

        /** The chat of a dating match, where the other side is pseudonymous. */
        boolean dating() {
            return ConversationSections.DATING_CONTEXT.equals(contextType);
        }

        /** Side ('A'/'B') this endpoint occupies, or null. */
        String sideOf(Endpoint e) {
            if (e.userId().equals(participantAId)
                    && java.util.Objects.equals(e.businessAccountId(), participantABizId)) {
                return "A";
            }
            if (e.userId().equals(participantBId)
                    && java.util.Objects.equals(e.businessAccountId(), participantBBizId)) {
                return "B";
            }
            // member acting for a business side: identity match on the biz key
            if (e.businessAccountId() != null) {
                if (e.businessAccountId().equals(participantABizId)) {
                    return "A";
                }
                if (e.businessAccountId().equals(participantBBizId)) {
                    return "B";
                }
            }
            return null;
        }

        Endpoint endpointA() {
            return new Endpoint(participantAId, participantABizId);
        }

        Endpoint endpointB() {
            return new Endpoint(participantBId, participantBBizId);
        }
    }

    private static ConversationRow conv(java.sql.ResultSet rs, int i)
            throws java.sql.SQLException {
        return new ConversationRow(rs.getObject("id", UUID.class),
                rs.getObject("participant_a_id", UUID.class),
                rs.getObject("participant_b_id", UUID.class),
                rs.getObject("participant_a_business_account_id", UUID.class),
                rs.getObject("participant_b_business_account_id", UUID.class),
                rs.getString("context_type"),
                rs.getObject("context_id", UUID.class),
                rs.getString("status"), rs.getObject("created_by", UUID.class),
                rs.getLong("last_message_seq"),
                ts(rs, "last_message_at"), rs.getString("last_message_preview"),
                ts(rs, "created_at"));
    }

    private static final String CONV_COLS = "id,participant_a_id,participant_b_id,"
            + "participant_a_business_account_id,participant_b_business_account_id,"
            + "context_type,context_id,status::text,created_by,last_message_seq,"
            + "last_message_at,last_message_preview,created_at";

    private static Instant ts(java.sql.ResultSet rs, String col)
            throws java.sql.SQLException {
        var t = rs.getTimestamp(col);
        return t == null ? null : t.toInstant();
    }

    /**
     * One conversation side as the viewer should render it. For a business
     * side {@code userId} is the canonical representative (not a staff
     * member), {@code displayName}/{@code avatarMediaId}/{@code avatarUrl}
     * resolve to the public business surface (listing/shop/provider or the
     * account itself), {@code verified} is the platform verification flag and
     * {@code publicProfileType}/{@code publicProfileId} point at the
     * navigable public surface (BUSINESS_LISTING, SHOP, SERVICE_PROVIDER,
     * ACCOUNT) or USER for personal sides. An INDIVIDUAL marketplace
     * seller's side is stored as a personal endpoint but still renders as a
     * business surface — {@code business=true} with
     * {@code businessAccountId=null}; name/avatar/verified/public profile
     * resolve to the shop.
     *
     * <p>In a dating chat the other side is pseudonymous: {@code userId} is the
     * viewer's dating handle for them, the name is their nickname (or real name
     * if they show it), {@code avatarUrl} is null unless their photos are visible
     * to the viewer, {@code avatarKey} names their platform avatar, and the
     * profile link is the match ({@code MATCHMAKING_MATCH}).
     */
    public record ParticipantView(String side, UUID userId,
            UUID businessAccountId, String displayName, boolean business,
            UUID avatarMediaId, String avatarUrl, boolean verified,
            String publicProfileType, UUID publicProfileId, String avatarKey) {

        ParticipantView(String side, UUID userId, UUID businessAccountId, String displayName,
                boolean business, UUID avatarMediaId, String avatarUrl, boolean verified,
                String publicProfileType, UUID publicProfileId) {
            this(side, userId, businessAccountId, displayName, business, avatarMediaId,
                    avatarUrl, verified, publicProfileType, publicProfileId, null);
        }
    }

    public record ConversationView(UUID id, String contextType, UUID contextId,
            String status, ParticipantView self, ParticipantView other,
            long lastMessageSeq, Instant lastMessageAt,
            String lastMessagePreview, long unreadCount, Instant archivedAt,
            Instant mutedUntil, UUID pendingRequestId,
            String pendingRequestDirection, Instant createdAt,
            String section, String marketplaceKind, String contextTitle,
            String contextSubtitle) {
    }

    /** M4: metadata for one attachment (no download URL embedded - use the
     * dedicated download-url endpoint with per-request authorization). */
    public record AttachmentView(UUID assetId, String purpose, String mimeType,
            Long sizeBytes) {
    }

    /**
     * One message. {@code senderId} is the canonical identity the message was
     * sent under — the acting user for personal sends, the business side's
     * representative user for business sends (so it never leaks which staff
     * member wrote it). {@code senderDisplayName} is the public sender name
     * (business display name or personal name). The actual staff actor is
     * disclosed only when authorised: {@code actorUserId} to members of the
     * sending business; {@code actorDisplayName}/{@code actorRole}
     * additionally to counterparties when the business enabled staff
     * attribution. All three stay null otherwise — history remains readable
     * but the writer stays internal.
     */
    public record MessageView(UUID id, UUID conversationId, long sequenceNo,
            UUID senderId, UUID senderBusinessAccountId,
            String senderDisplayName, UUID actorUserId,
            String actorDisplayName, String actorRole, String body,
            String messageType, UUID replyToMessageId, Instant createdAt,
            Instant editedAt, List<AttachmentView> attachments) {
    }

    /**
     * Compact card describing the resource a contextual conversation is
     * about. {@code available=false} marks a deleted/inaccessible target —
     * the thread still opens.
     */
    public record ContextView(String title, String subtitle, UUID imageMediaId,
            String imageUrl, String status, boolean available) {
    }

    public record MessageRequestView(UUID id, UUID conversationId,
            String status, ParticipantView sender, ParticipantView recipient,
            String initialMessage, Instant createdAt, Instant respondedAt) {
    }

    public record ConversationPage(List<ConversationView> items,
            String nextCursor) {
    }

    public record MessagePage(List<MessageView> items, String nextCursor) {
    }

    public record UnreadCountView(long messages, long pendingRequests,
            long total) {
    }

    /**
     * Derived conversation "mailbox" buckets for inbox filtering. Every
     * conversation maps to exactly one mailbox: the thread of a match is
     * DATING, GENERAL threads are DIRECT, and each other context type maps
     * to its own mailbox.
     * Values are WHERE fragments on the direct_conversations alias every
     * filtered query uses ({@code dc}).
     */
    static final Map<String, String> MAILBOX_SQL = Map.ofEntries(
            Map.entry("DIRECT", "dc.context_type='GENERAL'"),
            Map.entry("DATING", "dc.context_type='MATCHMAKING_MATCH'"),
            Map.entry("SHOP",
                    "dc.context_type IN ('SHOP','SHOP_PRODUCT','SHOP_ORDER')"),
            Map.entry("PROPERTY", "dc.context_type='PROPERTY_LISTING'"),
            Map.entry("VEHICLE", "dc.context_type='VEHICLE_LISTING'"),
            Map.entry("JOB", "dc.context_type='JOB_LISTING'"),
            Map.entry("SERVICE", "dc.context_type='SERVICE_REQUEST'"),
            Map.entry("EVENT", "dc.context_type='EVENT'"),
            Map.entry("BUSINESS", "dc.context_type='BUSINESS_PROFILE'"),
            Map.entry("COMMUNITY", "dc.context_type='COMMUNITY_HELP_POST'"),
            Map.entry("SPARE_BAG",
                    "dc.context_type IN ('SPARE_BAG_CONTACT','SPARE_BAG_SENDER_REQUEST')"));

    /**
     * Parsed {@code mailbox}/{@code excludeMailbox}/{@code section} filter —
     * normalized, deduplicated mailbox names. {@link #NONE} when nothing was
     * supplied. Unknown names are rejected with INVALID_MAILBOX /
     * INVALID_SECTION so a client typo can never silently widen the inbox.
     * {@code section} (SOCIAL|MARKETPLACE) expands to the mailboxes of that
     * section via {@link ConversationSections}.
     */
    public record MailboxFilter(List<String> mailbox,
            List<String> excludeMailbox, String section) {
        public static final MailboxFilter NONE =
                new MailboxFilter(List.of(), List.of(), null);

        /** Parses the CSV query params into a validated filter. */
        public static MailboxFilter of(String mailbox, String excludeMailbox) {
            return of(mailbox, excludeMailbox, null);
        }

        public static MailboxFilter of(String mailbox, String excludeMailbox,
                String section) {
            var include = names(mailbox);
            var exclude = names(excludeMailbox);
            String sec = null;
            if (section != null && !section.isBlank()) {
                sec = section.trim().toUpperCase();
                if (!ConversationSections.isSection(sec)) {
                    throw bad("INVALID_SECTION");
                }
            }
            return include.isEmpty() && exclude.isEmpty() && sec == null
                    ? NONE : new MailboxFilter(include, exclude, sec);
        }

        private static List<String> names(String csv) {
            if (csv == null || csv.isBlank()) {
                return List.of();
            }
            var out = new ArrayList<String>();
            for (String part : csv.split(",")) {
                var name = part.trim().toUpperCase();
                if (name.isEmpty()) {
                    continue;
                }
                if (!MAILBOX_SQL.containsKey(name)) {
                    throw bad("INVALID_MAILBOX");
                }
                if (!out.contains(name)) {
                    out.add(name);
                }
            }
            return out;
        }

        /** WHERE fragment: union of included mailboxes, minus excluded, within the section. */
        String clause() {
            var sb = new StringBuilder();
            if (!mailbox.isEmpty()) {
                sb.append(" AND (").append(orGroup(mailbox)).append(')');
            }
            if (!excludeMailbox.isEmpty()) {
                sb.append(" AND NOT (").append(orGroup(excludeMailbox)).append(')');
            }
            if (section != null) {
                sb.append(" AND (").append(orGroup(ConversationSections
                        .mailboxesOf(section, MAILBOX_SQL.keySet()))).append(')');
            }
            return sb.toString();
        }

        private static String orGroup(List<String> names) {
            return names.stream()
                    .map(n -> "(" + MAILBOX_SQL.get(n) + ")")
                    .collect(java.util.stream.Collectors.joining(" OR "));
        }
    }

    // =================== access ===================

    /**
     * Loads a conversation and proves the actor currently occupies one of its
     * participant sides. Returns the actor's endpoint. Membership in a
     * business side is re-validated against live
     * {@code business_account_members} state on every call - revocation
     * removes access without deleting history.
     */
    private Endpoint requireSide(ConversationRow c, UUID actor) {
        Endpoint self = null;
        // Personal sides: the endpoint user id itself must match. Business
        // sides: only a member whose role can message occupies the side —
        // e.g. a BILLING_MANAGER still can't open the business inbox.
        if (c.participantABizId() == null && actor.equals(c.participantAId())) {
            self = c.endpointA();
        } else if (c.participantBBizId() == null && actor.equals(c.participantBId())) {
            self = c.endpointB();
        } else if (c.participantABizId() != null
                && businesses.canMessageAs(actor, c.participantABizId())) {
            self = c.endpointA();
        } else if (c.participantBBizId() != null
                && businesses.canMessageAs(actor, c.participantBBizId())) {
            self = c.endpointB();
        }
        if (self == null || !serviceConversationAccessible(actor, c)
                || !shopConversationAccessible(actor, c) || !matchConversationAccessible(c)) {
            throw notFound("CONVERSATION_NOT_FOUND");
        }
        return self;
    }

    private boolean matchConversationAccessible(ConversationRow c) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT matchmaking_chat_is_accessible(matchmaking_match_id)"
                        + " FROM direct_conversations WHERE id=?", Boolean.class, c.id()));
    }

    /** The service marketplace is retired: existing service threads stay with their participants. */
    private boolean serviceConversationAccessible(UUID actor, ConversationRow c) {
        return true;
    }

    private boolean shopConversationAccessible(UUID actor, ConversationRow c) {
        return !isShopContext(c.contextType())
                || shopMarketplace.canAccessShopConversation(actor, c.contextType(), c.contextId());
    }

    private static boolean isShopContext(String contextType) {
        return "SHOP".equals(contextType) || "SHOP_PRODUCT".equals(contextType)
                || "SHOP_ORDER".equals(contextType);
    }

    private void requireShopContext(UUID actor, String contextType, UUID contextId) {
        if (isShopContext(contextType)
                && !shopMarketplace.canAccessShopConversation(actor, contextType, contextId)) {
            throw forbidden("SHOP_CONVERSATION_ACCESS_REQUIRED");
        }
    }

    private ConversationRow requireConversation(UUID id) {
        return jdbc.query("SELECT " + CONV_COLS + " FROM direct_conversations"
                        + " WHERE id=?", MessagingService::conv, id)
                .stream().findFirst()
                .orElseThrow(() -> notFound("CONVERSATION_NOT_FOUND"));
    }

    /** Conversation access used by the public module API. */
    public boolean canAccess(UUID viewer, UUID conversationId) {
        try {
            requireSide(requireConversation(conversationId), viewer);
            return true;
        } catch (ResponseStatusException e) {
            return false;
        }
    }

    private void requireNotBlocked(Endpoint a, Endpoint b) {
        if (!social.canInteract(a.userId(), b.userId())) {
            throw forbidden("BLOCKED");
        }
    }

    private void requireNotDmMuted(UUID userId) {
        if (moderation.isRestricted(userId, "DIRECT_MESSAGES", null)) {
            throw forbidden("DIRECT_MESSAGES_MUTED");
        }
    }

    // =================== privacy policy (GENERAL) ===================

    private record DmPolicy(boolean directAllowed, boolean requestAllowed) {
    }

    /**
     * Evaluates the recipient's DM privacy for a GENERAL conversation.
     * Relationship checks only make sense between personal users - a business
     * actor cannot satisfy MUTUAL_FOLLOWERS/COMMUNITY_MEMBERS and therefore
     * only qualifies for a message request (or direct under EVERYONE).
     */
    private DmPolicy dmPolicy(Endpoint actor, Endpoint recipient, UUID actorUser) {
        if (recipient.business()) {
            // Business endpoints have no personal privacy settings - they are
            // contactable entities and receive direct conversations.
            return new DmPolicy(true, true);
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT dm_permission,allow_message_requests"
                        + " FROM user_privacy_settings WHERE user_id=?",
                recipient.userId());
        // Missing row → schema defaults (INTERACTED_USERS + requests allowed).
        String permission = rows.isEmpty()
                ? "INTERACTED_USERS" : (String) rows.get(0).get("dm_permission");
        boolean requestsAllowed = rows.isEmpty()
                || Boolean.TRUE.equals(rows.get(0).get("allow_message_requests"));
        if ("NONE".equals(permission)) {
            return new DmPolicy(false, false);
        }
        boolean direct = switch (permission) {
            case "EVERYONE" -> true;
            case "MUTUAL_FOLLOWERS" -> !actor.business()
                    && social.isFollowing(actorUser, recipient.userId())
                    && social.isFollowing(recipient.userId(), actorUser);
            case "COMMUNITY_MEMBERS" -> !actor.business()
                    && shareCommunity(actorUser, recipient.userId());
            case "INTERACTED_USERS" -> !actor.business()
                    && interacted(actorUser, recipient.userId());
            default -> false;
        };
        return new DmPolicy(direct, requestsAllowed);
    }

    /** {@link com.diasporum.backend.messaging.MessagingApi#dmReach}: personal to personal. */
    public com.diasporum.backend.messaging.MessagingApi.DmReach dmReach(UUID actor, UUID target) {
        var policy = dmPolicy(new Endpoint(actor, null), new Endpoint(target, null), actor);
        return new com.diasporum.backend.messaging.MessagingApi.DmReach(
                policy.directAllowed(), policy.requestAllowed());
    }

    /**
     * {@link com.diasporum.backend.messaging.MessagingApi#recentConversationPartnerIds}:
     * the other side of each accepted personal-to-personal thread, newest first.
     */
    public List<UUID> recentPersonalPartnerIds(UUID userId, int limit) {
        List<UUID> partners = jdbc.queryForList("SELECT partner FROM ("
                        + " SELECT CASE WHEN participant_a_id=? THEN participant_b_id"
                        + "   ELSE participant_a_id END AS partner,"
                        + "   max(COALESCE(last_message_at,created_at)) AS active_at"
                        + " FROM direct_conversations"
                        + " WHERE status='ACCEPTED' AND context_type<>'MATCHMAKING_MATCH'"
                        + "   AND participant_a_business_account_id IS NULL"
                        + "   AND participant_b_business_account_id IS NULL"
                        + "   AND (participant_a_id=? OR participant_b_id=?)"
                        + " GROUP BY 1) p WHERE partner<>?"
                        + " ORDER BY active_at DESC NULLS LAST, partner LIMIT ?",
                UUID.class, userId, userId, userId, userId, Math.max(0, limit));
        if (partners.isEmpty()) {
            return partners;
        }
        var blocked = social.blockedWith(userId, partners);
        return partners.stream().filter(p -> !blocked.contains(p)).toList();
    }

    /**
     * A community both belong to counts only if it shares an origin or residence
     * country with each of them: joining an unrelated one, which anyone can,
     * must not open a direct line to its members.
     */
    private boolean shareCommunity(UUID a, UUID b) {
        var mine = community.membershipsOf(a).stream()
                .filter(m -> "ACTIVE".equals(m.status()))
                .map(CommunityApi.MembershipView::communityId)
                .collect(java.util.stream.Collectors.toSet());
        return community.membershipsOf(b).stream()
                .filter(m -> "ACTIVE".equals(m.status()))
                .map(CommunityApi.MembershipView::communityId)
                .anyMatch(id -> mine.contains(id) && community.sharesCountry(a, id)
                        && community.sharesCountry(b, id));
    }

    /**
     * INTERACTED_USERS approximation: mutual follow, durable friendship, or an already-accepted
     * prior conversation between the same personal users. Shared community
     * membership is deliberately NOT counted - that is the separate
     * {@code COMMUNITY_MEMBERS} permission.
     */
    private boolean interacted(UUID a, UUID b) {
        if ((social.isFollowing(a, b) && social.isFollowing(b, a))
                || social.isFriend(a, b)) {
            return true;
        }
        UUID lo = a.compareTo(b) < 0 ? a : b;
        UUID hi = a.compareTo(b) < 0 ? b : a;
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM direct_conversations"
                        + " WHERE participant_a_id=? AND participant_b_id=?"
                        + " AND participant_a_business_account_id IS NULL"
                        + " AND participant_b_business_account_id IS NULL"
                        + " AND status='ACCEPTED')",
                Boolean.class, lo, hi));
    }

    // =================== create / reuse ===================

    public record CreateConversationCommand(String contextType, UUID contextId,
            UUID recipientUserId, UUID recipientBusinessAccountId,
            UUID actingBusinessAccountId, String initialMessage,
            String clientMessageId) {
    }

    /**
     * Creates or reuses the canonical conversation. GENERAL evaluates the
     * recipient's privacy and may open as REQUESTED + a pending message
     * request; context conversations open ACCEPTED after context/block checks.
     */
    @Transactional
    public ConversationView createConversation(UUID actor,
            CreateConversationCommand cmd) {
        return createConversation(actor, cmd, false);
    }

    private ConversationView createConversation(UUID actor,
            CreateConversationCommand cmd, boolean moduleCall) {
        String contextType = cmd.contextType() == null
                ? "GENERAL" : cmd.contextType().trim().toUpperCase();
        if (!CONTEXT_TYPES.contains(contextType)
                && !(moduleCall && MODULE_CONTEXT_TYPES.contains(contextType))) {
            throw bad("INVALID_CONTEXT_TYPE");
        }
        boolean general = "GENERAL".equals(contextType);
        if (general && cmd.contextId() != null) {
            throw bad("GENERAL_HAS_NO_CONTEXT_ID");
        }
        if (!general && cmd.contextId() == null) {
            throw bad("CONTEXT_ID_REQUIRED");
        }

        Endpoint self = actorEndpoint(actor, cmd.actingBusinessAccountId());
        Endpoint other = recipientEndpoint(contextType, cmd.contextId(),
                cmd.recipientUserId(), cmd.recipientBusinessAccountId(),
                self, actor);
        requireEndpointReachable(other);
        if (self.key().equals(other.key())) {
            throw bad("CONVERSATION_SELF");
        }
        requireNotBlocked(self, other);
        requireNotDmMuted(actor);

        // Canonical ordering - same expression as the schema CHECK.
        boolean swap = self.key().compareTo(other.key()) > 0;
        Endpoint a = swap ? other : self;
        Endpoint b = swap ? self : other;
        requireShopContext(actor, contextType, cmd.contextId());

        var existing = findConversation(a, b, contextType, cmd.contextId());
        if (existing.isPresent()) {
            requireSide(existing.get(), actor);
            return reuseConversation(existing.get(), actor, self, cmd);
        }

        // Quota applies to genuinely new conversations only - retrieving an
        // existing one is free. The advisory lock serialises this actor's
        // creates so the count-then-insert below is race-safe.
        lockActor(actor);
        checkCreateQuota(actor);

        boolean accepted;
        if (general) {
            var policy = dmPolicy(self, other, actor);
            accepted = policy.directAllowed();
            if (!accepted && !policy.requestAllowed()) {
                throw forbidden("MESSAGE_REQUESTS_NOT_ALLOWED");
            }
        } else {
            // Contextual contact: the resource owner opted in by publishing -
            // dm_permission governs GENERAL only per v10.12. Deployments can
            // tighten this via context-respects-dm-permission.
            accepted = true;
            if (props.contextRespectsDmPermission() && !other.business()
                    && !dmPolicy(self, other, actor).directAllowed()) {
                throw forbidden("CONTEXT_DM_NOT_PERMITTED");
            }
        }

        UUID id = UUID.randomUUID();
        UUID convId;
        try {
            convId = jdbc.queryForObject(
                    "INSERT INTO direct_conversations(id,participant_a_id,"
                            + "participant_b_id,"
                            + "participant_a_business_account_id,"
                            + "participant_b_business_account_id,context_type,"
                            + "context_id,status,created_by)"
                            + " VALUES(?,?,?,?,?,?,?,?::dm_status,?)"
                            + " ON CONFLICT (participant_a_id,participant_b_id,"
                            + "participant_a_business_account_id,"
                            + "participant_b_business_account_id,context_type,"
                            + "context_id) DO NOTHING RETURNING id",
                    UUID.class, id, a.userId(), b.userId(),
                    a.businessAccountId(), b.businessAccountId(),
                    contextType, cmd.contextId(),
                    accepted ? "ACCEPTED" : "REQUESTED", actor);
        } catch (DataIntegrityViolationException e) {
            throw conversationRejected(e);
        }
        if (convId == null) {
            // Concurrent create lost the race - reuse the winner's row.
            var won = findConversation(a, b, contextType, cmd.contextId())
                    .orElseThrow(() -> bad("CONVERSATION_CONFLICT"));
            return reuseConversation(won, actor, self, cmd);
        }

        UUID requestId = null;
        if (!accepted) {
            checkPendingRequestCap(actor);
            requestId = insertMessageRequest(convId, actor, self, other);
            enqueueConversationStatus(convId, "REQUESTED",
                    "conv-requested:" + convId + ":" + requestId);
        }
        if (cmd.initialMessage() != null && !cmd.initialMessage().isBlank()) {
            sendInternal(actor, requireConversation(convId), self,
                    cmd.initialMessage(), cmd.clientMessageId(), null,
                    requestId, List.of());
        } else if (requestId != null) {
            // A request without an opening message still reaches the recipient.
            notifyRecipient(requireConversation(convId), self, actor, null, requestId);
        }
        return toView(requireConversation(convId), actor, self);
    }

    /**
     * {@code sender_id}/{@code recipient_id} are acting users: for a business
     * side the schema trigger requires them to be active members of that
     * business - so the sender is the acting member and the recipient the
     * business's representative user.
     */
    private UUID insertMessageRequest(UUID convId, UUID actor, Endpoint sender,
            Endpoint recipient) {
        try {
            return jdbc.queryForObject(
                    "INSERT INTO message_requests(id,conversation_id,sender_id,"
                            + "recipient_id,sender_business_account_id,"
                            + "recipient_business_account_id,status)"
                            + " VALUES(?,?,?,?,?,?,'REQUESTED') RETURNING id",
                    UUID.class, UUID.randomUUID(), convId, actor,
                    recipient.userId(), sender.businessAccountId(),
                    recipient.businessAccountId());
        } catch (DataIntegrityViolationException e) {
            throw bad("MESSAGE_REQUEST_REJECTED");
        }
    }

    private ConversationView reuseConversation(ConversationRow c, UUID actor,
            Endpoint self, CreateConversationCommand cmd) {
        if ("DECLINED".equals(c.status()) && "GENERAL".equals(c.contextType())) {
            return handleDeclinedReuse(c, actor, self, cmd);
        }
        if (cmd.initialMessage() != null && !cmd.initialMessage().isBlank()) {
            sendInternal(actor, c, self, cmd.initialMessage(),
                    cmd.clientMessageId(), null, null, List.of());
        }
        return toView(c, actor, self);
    }

    /**
     * Re-opening a declined GENERAL conversation. The declined requester may
     * re-request only after {@code decline-cooldown} (re-evaluating privacy);
     * the declined recipient re-engages freely - their own attempt is an
     * implicit accept. Non-request declined rows (shouldn't exist) fall back
     * to the plain view.
     */
    private ConversationView handleDeclinedReuse(ConversationRow c, UUID actor,
            Endpoint self, CreateConversationCommand cmd) {
        Endpoint other = self.key().equals(c.endpointA().key())
                ? c.endpointB() : c.endpointA();
        var req = jdbc.query("SELECT sender_id,sender_business_account_id,"
                        + "responded_at FROM message_requests"
                        + " WHERE conversation_id=? AND status='DECLINED'"
                        + " ORDER BY responded_at DESC NULLS LAST LIMIT 1",
                (rs, i) -> new Object[]{rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class),
                        rs.getTimestamp(3)},
                c.id()).stream().findFirst();
        if (req.isEmpty()) {
            return toView(c, actor, self);
        }
        boolean actorWasSender = req.get()[0].equals(actor)
                && java.util.Objects.equals(req.get()[1],
                self.businessAccountId());
        UUID requestId = null;
        if (actorWasSender) {
            var respondedAt = (java.sql.Timestamp) req.get()[2];
            if (respondedAt != null && Instant.now().isBefore(
                    respondedAt.toInstant().plus(props.declineCooldown()))) {
                throw forbidden("MESSAGE_REQUEST_COOLDOWN");
            }
            var policy = dmPolicy(self, other, actor);
            if (!policy.directAllowed() && !policy.requestAllowed()) {
                throw forbidden("MESSAGE_REQUESTS_NOT_ALLOWED");
            }
            lockActor(actor);
            if (policy.directAllowed()) {
                jdbc.update("UPDATE direct_conversations SET status='ACCEPTED',"
                        + " updated_at=now() WHERE id=?", c.id());
                enqueueConversationStatus(c.id(), "ACCEPTED",
                        "conv-reopened-accepted:" + c.id() + ":" + actor);
            } else {
                checkPendingRequestCap(actor);
                jdbc.update("UPDATE direct_conversations SET status='REQUESTED',"
                        + " updated_at=now() WHERE id=?", c.id());
                requestId = insertMessageRequest(c.id(), actor, self, other);
                enqueueConversationStatus(c.id(), "REQUESTED",
                        "conv-requested:" + c.id() + ":" + requestId);
            }
        } else {
            lockActor(actor);
            jdbc.update("UPDATE direct_conversations SET status='ACCEPTED',"
                    + " updated_at=now() WHERE id=?", c.id());
            enqueueConversationStatus(c.id(), "ACCEPTED",
                    "conv-reopened-accepted:" + c.id() + ":" + actor);
        }
        ConversationRow reloaded = requireConversation(c.id());
        if (cmd.initialMessage() != null && !cmd.initialMessage().isBlank()) {
            sendInternal(actor, reloaded, self, cmd.initialMessage(),
                    cmd.clientMessageId(), null, requestId, List.of());
        }
        return toView(reloaded, actor, self);
    }

    private Optional<ConversationRow> findConversation(Endpoint a, Endpoint b,
            String contextType, UUID contextId) {
        return jdbc.query("SELECT " + CONV_COLS + " FROM direct_conversations"
                        + " WHERE participant_a_id=? AND participant_b_id=?"
                        + " AND participant_a_business_account_id IS NOT DISTINCT FROM ?"
                        + " AND participant_b_business_account_id IS NOT DISTINCT FROM ?"
                        + " AND context_type=?"
                        + " AND context_id IS NOT DISTINCT FROM ?",
                MessagingService::conv, a.userId(), b.userId(),
                a.businessAccountId(), b.businessAccountId(),
                contextType, contextId).stream().findFirst();
    }

    /**
     * Module-API entry: creates/reuses an accepted GENERAL conversation for
     * flows that carry their own consent (e.g. matchmaking). Privacy and the
     * message-request path are bypassed by design.
     */
    @Transactional
    public UUID ensureAcceptedGeneralConversation(UUID userA, UUID userB) {
        Endpoint a = new Endpoint(userA, null);
        Endpoint b = new Endpoint(userB, null);
        if (a.key().equals(b.key())) {
            throw bad("CONVERSATION_SELF");
        }
        boolean swap = a.key().compareTo(b.key()) > 0;
        Endpoint lo = swap ? b : a;
        Endpoint hi = swap ? a : b;
        var existing = findConversation(lo, hi, "GENERAL", null);
        if (existing.isPresent()) {
            jdbc.update("UPDATE direct_conversations SET status='ACCEPTED',"
                            + " updated_at=now() WHERE id=?"
                            + " AND status <> 'ACCEPTED'",
                    existing.get().id());
            return existing.get().id();
        }
        try {
            return jdbc.queryForObject(
                    "INSERT INTO direct_conversations(participant_a_id,"
                            + "participant_b_id,context_type,status,created_by)"
                            + " VALUES(?,?,'GENERAL','ACCEPTED',?) RETURNING id",
                    UUID.class, lo.userId(), hi.userId(), userA);
        } catch (DataIntegrityViolationException e) {
            return findConversation(lo, hi, "GENERAL", null)
                    .orElseThrow(() -> bad("CONVERSATION_CONFLICT")).id();
        }
    }

    /**
     * Module-API entry: context conversation creation for other modules
     * (help-post responses, listing enquiries) - same checks as REST.
     */
    @Transactional
    public UUID ensureContextConversation(UUID actor,
            UUID actingBusinessAccountId, String contextType, UUID contextId,
            UUID recipientUserId, UUID recipientBusinessAccountId) {
        return createConversation(actor, new CreateConversationCommand(
                contextType, contextId, recipientUserId,
                recipientBusinessAccountId, actingBusinessAccountId, null,
                null), true).id();
    }

    /**
     * Module-API read: how many context conversations were started for a
     * resource since a timestamp (business inquiry metrics). Aggregate only.
     */
    @Transactional(readOnly = true)
    public long countContextConversations(String contextType, UUID contextId,
            java.time.Instant since) {
        return Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM direct_conversations"
                        + " WHERE context_type=? AND context_id=? AND created_at>=?",
                Long.class, contextType, contextId,
                java.sql.Timestamp.from(since))).orElse(0L);
    }

    public Map<java.time.LocalDate, Long> countContextConversationsByDay(String contextType,
            java.util.Collection<UUID> contextIds, java.time.Instant from, java.time.Instant to,
            java.time.ZoneId zone) {
        if (contextIds.isEmpty()) {
            return Map.of();
        }
        var args = new ArrayList<Object>(List.of(zone.getId(), contextType));
        args.addAll(contextIds);
        args.add(java.sql.Timestamp.from(from));
        args.add(java.sql.Timestamp.from(to));
        var counts = new java.util.HashMap<java.time.LocalDate, Long>();
        jdbc.query("SELECT (created_at AT TIME ZONE ?)::date,count(*) FROM direct_conversations"
                + " WHERE context_type=? AND context_id IN ("
                + String.join(",", java.util.Collections.nCopies(contextIds.size(), "?"))
                + ") AND created_at>=? AND created_at<? GROUP BY 1", rs -> {
                    counts.put(rs.getObject(1, java.time.LocalDate.class), rs.getLong(2));
                }, args.toArray());
        return counts;
    }

    // =================== listing / detail ===================

    /** SQL fragment matching conversations where {@code actor} occupies a
     * participant side - personal endpoint match, or live active membership in
     * a business endpoint. Business ids are inlined (UUID literals, no user
     * input) to keep the query a single PreparedStatement. */
    private String mySidesSql(String alias, UUID actor, List<UUID> bizIds) {
        String a = alias == null ? "" : alias + ".";
        var personal = "((" + a + "participant_a_business_account_id IS NULL"
                + " AND " + a + "participant_a_id='" + actor + "'::uuid)"
                + " OR (" + a + "participant_b_business_account_id IS NULL"
                + " AND " + a + "participant_b_id='" + actor + "'::uuid))";
        if (bizIds.isEmpty()) {
            return personal;
        }
        String in = bizIds.stream().map(u -> "'" + u + "'::uuid")
                .collect(java.util.stream.Collectors.joining(","));
        return "(" + personal
                + " OR " + a + "participant_a_business_account_id IN (" + in + ")"
                + " OR " + a + "participant_b_business_account_id IN (" + in + "))";
    }

    /** IN-list of the actor's business accounts, or FALSE when none. */
    private static String bizIn(String column, List<UUID> bizIds) {
        if (bizIds.isEmpty()) {
            return "FALSE";
        }
        return column + " IN (" + bizIds.stream()
                .map(u -> "'" + u + "'::uuid")
                .collect(java.util.stream.Collectors.joining(",")) + ")";
    }

    /** Unread predicate shared by list/count: durable messages past the read
     * cursor that were NOT sent by an identity the viewer controls (own
     * personal sends, or sends as any of their business accounts). */
    private String unreadSql(String msgAlias, List<UUID> bizIds) {
        String m = msgAlias == null ? "" : msgAlias + ".";
        return " AND NOT (" + m + "sender_id=? AND "
                + m + "sender_business_account_id IS NULL)"
                + " AND (" + m + "sender_business_account_id IS NULL OR NOT ("
                + bizIn(m + "sender_business_account_id", bizIds) + "))";
    }

    public ConversationPage conversations(UUID actor, String cursor,
            int size, boolean includeArchived) {
        return conversations(actor, cursor, size, includeArchived, null);
    }

    /**
     * Conversation list. {@code businessFilter} scopes the list to the
     * conversations where exactly that Business Account occupies a side —
     * the business-workspace inbox — and requires live messaging-capable
     * membership so an ineligible member cannot even probe for existence.
     * Without it, the list covers the actor's personal conversations plus
     * every business inbox they can staff.
     */
    public ConversationPage conversations(UUID actor, String cursor,
            int size, boolean includeArchived, UUID businessFilter) {
        return conversations(actor, cursor, size, includeArchived,
                businessFilter, MailboxFilter.NONE);
    }

    /**
     * Mailbox-filtered variant — {@code filter} narrows the list to the
     * requested derived mailboxes (e.g. DATING for the dating section,
     * everything-but-DATING for the main inbox). The keyset cursor is
     * filter-agnostic: paging continues within the filtered set.
     */
    public ConversationPage conversations(UUID actor, String cursor,
            int size, boolean includeArchived, UUID businessFilter,
            MailboxFilter filter) {
        return conversations(actor, cursor, size, includeArchived ? Archived.INCLUDED
                : Archived.LEFT_OUT, inboxScope(actor, businessFilter, false), filter);
    }

    /** What a conversation list does with the ones the actor archived. */
    public enum Archived { LEFT_OUT, INCLUDED, ONLY }

    /** Whose conversations: a side condition on {@code dc}, and the business sides the actor writes as. */
    public record InboxScope(String sideSql, List<UUID> bizIds) {
    }

    /**
     * {@code businessFilter} scopes to that business's inbox. Without it, {@code sellerSide} keeps the
     * actor's personal conversations about what they themselves sell or run: their own shop, its
     * products and orders, their events and their directory profiles — never the ones they wrote to
     * other sellers as a customer. Neither means everything the actor can read.
     */
    public InboxScope inboxScope(UUID actor, UUID businessFilter, boolean sellerSide) {
        if (businessFilter != null) {
            return new InboxScope("(dc.participant_a_business_account_id='" + businessFilter
                    + "'::uuid OR dc.participant_b_business_account_id='"
                    + businessFilter + "'::uuid)", scopedBusiness(actor, businessFilter));
        }
        if (sellerSide) {
            return new InboxScope(mySidesSql("dc", actor, List.of()) + " AND "
                    + OWN_CONTEXT_SQL.replace(":owner", "'" + actor + "'::uuid"), List.of());
        }
        var bizIds = businesses.messagingAccountIdsOf(actor);
        return new InboxScope(mySidesSql("dc", actor, bizIds), bizIds);
    }

    private static final String OWN_CONTEXT_SQL = "CASE dc.context_type"
            + " WHEN 'SHOP' THEN EXISTS(SELECT 1 FROM shops s JOIN marketplace_sellers ms ON ms.id=s.seller_id"
            + " WHERE s.id=dc.context_id AND ms.owner_user_id=:owner)"
            + " WHEN 'SHOP_PRODUCT' THEN EXISTS(SELECT 1 FROM products pr JOIN shops s ON s.id=pr.shop_id"
            + " JOIN marketplace_sellers ms ON ms.id=s.seller_id WHERE pr.id=dc.context_id AND ms.owner_user_id=:owner)"
            + " WHEN 'SHOP_ORDER' THEN EXISTS(SELECT 1 FROM seller_orders so JOIN marketplace_sellers ms"
            + " ON ms.id=so.seller_id WHERE so.id=dc.context_id AND ms.owner_user_id=:owner)"
            + " WHEN 'EVENT' THEN EXISTS(SELECT 1 FROM events e WHERE e.id=dc.context_id AND e.owner_user_id=:owner)"
            + " WHEN 'BUSINESS_PROFILE' THEN EXISTS(SELECT 1 FROM business_listings l WHERE l.id=dc.context_id"
            + " AND l.owner_user_id=:owner) ELSE false END";

    public ConversationPage conversations(UUID actor, String cursor,
            int size, Archived archived, InboxScope scope, MailboxFilter filter) {
        var bizIds = scope.bizIds();
        int limit = Math.min(size <= 0 ? DEFAULT_PAGE : size, MAX_PAGE) + 1;

        Instant afterAt = null;
        UUID afterId = null;
        if (cursor != null && !cursor.isBlank()) {
            int sep = cursor.indexOf('_');
            if (sep <= 0) {
                throw bad("INVALID_CURSOR");
            }
            try {
                afterAt = Instant.ofEpochMilli(
                        Long.parseLong(cursor.substring(0, sep)));
                afterId = UUID.fromString(cursor.substring(sep + 1));
            } catch (IllegalArgumentException e) {
                throw bad("INVALID_CURSOR");
            }
        }

        String sql = "SELECT " + CONV_COLS + ",p.last_read_seq,p.archived_at,"
                + "p.muted_until,"
                + "(SELECT count(*) FROM direct_messages m"
                + "  WHERE m.conversation_id=dc.id AND m.deleted_at IS NULL"
                + "  AND m.sequence_no>COALESCE(p.last_read_seq,0)"
                + unreadSql("m", bizIds) + ") AS unread,"
                + "(SELECT mr.id FROM message_requests mr"
                + "  WHERE mr.conversation_id=dc.id AND mr.status='REQUESTED'"
                + "  LIMIT 1) AS pending_request_id,"
                + "(SELECT mr.sender_id FROM message_requests mr"
                + "  WHERE mr.conversation_id=dc.id AND mr.status='REQUESTED'"
                + "  LIMIT 1) AS pending_sender_id,"
                + "(SELECT mr.sender_business_account_id FROM message_requests mr"
                + "  WHERE mr.conversation_id=dc.id AND mr.status='REQUESTED'"
                + "  LIMIT 1) AS pending_sender_biz"
                + " FROM direct_conversations dc"
                + " LEFT JOIN direct_conversation_participants p"
                + "  ON p.conversation_id=dc.id AND p.user_id=?"
                + " WHERE dc.status IN ('REQUESTED','ACCEPTED')"
                + " AND matchmaking_chat_is_accessible(dc.matchmaking_match_id)"
                + " AND " + scope.sideSql()
                + filter.clause();
        var args = new ArrayList<Object>();
        args.add(actor);                                   // unread: own sends
        args.add(actor);                                   // p.user_id
        if (archived != Archived.INCLUDED) {
            sql += archived == Archived.ONLY ? " AND p.archived_at IS NOT NULL" : " AND p.archived_at IS NULL";
        }
        if (afterAt != null) {
            sql += " AND (COALESCE(dc.last_message_at,dc.created_at),dc.id)"
                    + " < (?,?)";
            args.add(java.sql.Timestamp.from(afterAt));
            args.add(afterId);
        }
        sql += " ORDER BY COALESCE(dc.last_message_at,dc.created_at) DESC,"
                + "dc.id DESC LIMIT ?";
        args.add(limit);

        var rows = jdbc.query(sql, (rs, i) -> {
            ConversationRow c = conv(rs, i);
            return new Object[]{c,
                    rs.getObject("last_read_seq", Long.class),
                    ts(rs, "archived_at"), ts(rs, "muted_until"),
                    rs.getLong("unread"),
                    rs.getObject("pending_request_id", UUID.class),
                    rs.getObject("pending_sender_id", UUID.class),
                    rs.getObject("pending_sender_biz", UUID.class)};
        }, args.toArray());

        String next = null;
        var page = rows.size() > limit - 1 ? rows.subList(0, limit - 1) : rows;
        if (rows.size() > limit - 1) {
            ConversationRow last = (ConversationRow) page.get(page.size() - 1)[0];
            Instant sort = last.lastMessageAt() != null
                    ? last.lastMessageAt() : last.createdAt();
            next = sort.toEpochMilli() + "_" + last.id();
        }

        var pageRows = page.stream().map(r -> (ConversationRow) r[0]).toList();
        var identities = identityResolver.resolveIdentities(pageRows);
        var contexts = identityResolver.contextSummaries(pageRows);
        // One profile lookup and one presign call per page (not per row).
        var profiles = profilesOf(pageRows);
        var datingIdentities = datingIdentities(actor, pageRows);
        var mediaIds = new ArrayList<UUID>();
        for (ConversationRow c : pageRows) {
            mediaIds.addAll(sideMediaIds(c, profiles, identities));
        }
        var urls = mediaUrls(mediaIds);
        var items = page.stream()
                .filter(r -> serviceConversationAccessible(actor, (ConversationRow) r[0])
                        && shopConversationAccessible(actor, (ConversationRow) r[0]))
                .map(r -> {
                    var c = (ConversationRow) r[0];
                    return toView(c, actor, null, (Long) r[1], (Instant) r[2],
                        (Instant) r[3], (long) r[4], (UUID) r[5],
                        requestDirection(actor, resolveSide(c, actor, null),
                                (UUID) r[6], (UUID) r[7]),
                        identities,
                        contexts.get(new ConversationIdentityResolver.ContextKey(
                                c.contextType(), c.contextId())),
                        profiles, urls, datingIdentities);
                }).toList();
        return new ConversationPage(items, next);
    }

    /** Validates the business-inbox scope: the actor must hold
     * messaging-capable membership, else the filter 404s like any other
     * inaccessible conversation. */
    private List<UUID> scopedBusiness(UUID actor, UUID businessAccountId) {
        if (!businesses.canMessageAs(actor, businessAccountId)) {
            throw notFound("CONVERSATION_NOT_FOUND");
        }
        return List.of(businessAccountId);
    }

    private static String requestDirection(UUID actor, Endpoint self,
            UUID senderId, UUID senderBiz) {
        if (self == null) {
            return null;
        }
        boolean mine = senderBiz == null
                ? actor.equals(senderId) && !self.business()
                : senderBiz.equals(self.businessAccountId());
        return mine ? "OUTGOING" : "INCOMING";
    }

    private Endpoint resolveSide(ConversationRow c, UUID actor,
            String recordedSide) {
        Endpoint a = c.endpointA();
        Endpoint b = c.endpointB();
        // A business side is occupied by any active member; a personal side by
        // the endpoint user. The recorded participant side is the cursor row's
        // side - fall back to live membership checks.
        if (a.businessAccountId() == null && actor.equals(a.userId())) {
            return a;
        }
        if (b.businessAccountId() == null && actor.equals(b.userId())) {
            return b;
        }
        if (a.businessAccountId() != null
                && businesses.canMessageAs(actor, a.businessAccountId())) {
            return a;
        }
        if (b.businessAccountId() != null
                && businesses.canMessageAs(actor, b.businessAccountId())) {
            return b;
        }
        return null;
    }

    private ParticipantView participantView(UUID viewer, String side, Endpoint e,
            ConversationRow c,
            Map<UUID, IdentityApi.ProfileSummary> profiles,
            ConversationIdentityResolver.Identities identities,
            Map<UUID, String> mediaUrls,
            Map<UUID, MatchIdentityProvider.MatchIdentity> datingIdentities) {
        if (c.dating()) {
            var member = datingIdentities.get(e.userId());
            return new ParticipantView(side, datingSenderId(viewer, e.userId()), null,
                    datingName(member), false, null,
                    member == null ? null : member.photoUrl(), false,
                    "MATCHMAKING_MATCH", c.contextId(),
                    member == null ? null : member.avatarKey());
        }
        if (e.business()) {
            var idn = identities.business().get(
                    new ConversationIdentityResolver.SideKey(
                            e.businessAccountId(), c.contextType(),
                            c.contextId()));
            UUID mediaId = idn == null ? null : idn.avatarMediaId();
            return new ParticipantView(side, e.userId(), e.businessAccountId(),
                    idn == null ? "Business" : idn.displayName(), true,
                    mediaId, mediaId == null ? null : mediaUrls.get(mediaId),
                    idn != null && idn.verified(),
                    idn == null ? "ACCOUNT" : idn.publicProfileType(),
                    idn == null ? e.businessAccountId() : idn.publicProfileId());
        }
        // INDIVIDUAL marketplace seller: the side is a personal endpoint but
        // the public surface is the shop - never expose the owner's profile.
        var surface = identities.personalSellers().get(
                new ConversationIdentityResolver.PersonalSideKey(
                        e.userId(), c.contextType(), c.contextId()));
        if (surface != null) {
            UUID mediaId = surface.avatarMediaId();
            return new ParticipantView(side, e.userId(), null,
                    surface.displayName(), true,
                    mediaId,
                    mediaId == null ? null : mediaUrls.get(mediaId),
                    surface.verified(), "SHOP", surface.publicProfileId());
        }
        var p = profiles.get(e.userId());
        String name = p != null
                ? (p.displayName() != null ? p.displayName() : p.username())
                : "Diasporum member";
        UUID mediaId = p == null ? null : p.avatarMediaId();
        return new ParticipantView(side, e.userId(), null, name, false,
                mediaId, mediaId == null ? null : mediaUrls.get(mediaId),
                false, "USER", e.userId());
    }

    /**
     * The members of the dating chats in {@code rows} as {@code viewer} may know
     * them, keyed by user id. Matchmaking owns the policy; one lookup per page.
     */
    private Map<UUID, MatchIdentityProvider.MatchIdentity> datingIdentities(UUID viewer,
            java.util.Collection<ConversationRow> rows) {
        var members = new java.util.HashSet<UUID>();
        for (ConversationRow c : rows) {
            if (c.dating()) {
                members.add(c.participantAId());
                members.add(c.participantBId());
            }
        }
        return members.isEmpty() ? Map.of() : matchIdentities.identities(viewer, members);
    }

    private static String datingName(MatchIdentityProvider.MatchIdentity member) {
        return member == null ? "Diasporum member" : member.displayName();
    }

    /** The viewer keeps their own id; the other member is only ever a handle. */
    private UUID datingSenderId(UUID viewer, UUID member) {
        return viewer.equals(member) ? member : matchIdentities.handle(viewer, member);
    }

    /** Avatar/cover media ids of both conversation sides — batched so the
     * presign call stays one round trip per page. Dating chats have none: their
     * pictures come from {@link #datingIdentities}. */
    private List<UUID> sideMediaIds(ConversationRow c,
            Map<UUID, IdentityApi.ProfileSummary> profiles,
            ConversationIdentityResolver.Identities identities) {
        var ids = new ArrayList<UUID>();
        if (c.dating()) {
            return ids;
        }
        for (Endpoint e : new Endpoint[]{c.endpointA(), c.endpointB()}) {
            if (e.business()) {
                var idn = identities.business().get(
                        new ConversationIdentityResolver.SideKey(
                                e.businessAccountId(), c.contextType(),
                                c.contextId()));
                if (idn != null && idn.avatarMediaId() != null) {
                    ids.add(idn.avatarMediaId());
                }
            } else {
                var surface = identities.personalSellers().get(
                        new ConversationIdentityResolver.PersonalSideKey(
                                e.userId(), c.contextType(), c.contextId()));
                if (surface != null) {
                    if (surface.avatarMediaId() != null) {
                        ids.add(surface.avatarMediaId());
                    }
                } else {
                    var p = profiles.get(e.userId());
                    if (p != null && p.avatarMediaId() != null) {
                        ids.add(p.avatarMediaId());
                    }
                }
            }
        }
        return ids;
    }

    /**
     * Presigned GET urls for participant/context imagery. Presigning is the
     * same mechanism every public surface already uses (catalog, directory,
     * avatars) — the assets themselves are the public face of the
     * participant. Returns an empty map when the media store is disabled or
     * fails so callers degrade to initials instead of erroring.
     */
    private Map<UUID, String> mediaUrls(java.util.Collection<UUID> mediaIds) {
        var ids = mediaIds.stream().filter(java.util.Objects::nonNull)
                .distinct().toList();
        if (ids.isEmpty()) {
            return Map.of();
        }
        try {
            // Copy into a HashMap: immutable maps (Map.of etc.) throw NPE on
            // get(null), and callers routinely look up absent avatar ids.
            return new java.util.HashMap<>(media.authorizedDownloadUrls(ids));
        } catch (RuntimeException e) {
            return Map.of();
        }
    }

    private Map<UUID, IdentityApi.ProfileSummary> profilesOf(
            ConversationRow c) {
        return profilesOf(List.of(c));
    }

    /** Profile summaries of every participant across the rows - one lookup.
     * Dating chats are left out: their members are never shown by profile. */
    private Map<UUID, IdentityApi.ProfileSummary> profilesOf(
            java.util.Collection<ConversationRow> rows) {
        var ids = new java.util.LinkedHashSet<UUID>();
        for (ConversationRow c : rows) {
            if (!c.dating()) {
                ids.add(c.participantAId());
                ids.add(c.participantBId());
            }
        }
        return identity.profileSummaries(List.copyOf(ids)).stream()
                .collect(java.util.stream.Collectors.toMap(
                        IdentityApi.ProfileSummary::id, p -> p,
                        (x, y) -> x));
    }

    private ConversationView toView(ConversationRow c, UUID actor, Endpoint known) {
        UUID requestId = null;
        String direction = null;
        if ("REQUESTED".equals(c.status())) {
            Endpoint self = known != null
                    ? known : resolveSide(c, actor, null);
            var req = jdbc.query("SELECT id,sender_id,"
                            + "sender_business_account_id FROM message_requests"
                            + " WHERE conversation_id=? AND status='REQUESTED'",
                    (rs, i) -> new Object[]{rs.getObject(1, UUID.class),
                            rs.getObject(2, UUID.class),
                            rs.getObject(3, UUID.class)},
                    c.id()).stream().findFirst().orElse(null);
            if (req != null) {
                requestId = (UUID) req[0];
                direction = requestDirection(actor, self, (UUID) req[1],
                        (UUID) req[2]);
            }
        }
        return toView(c, actor, known, null, null, null, -1, requestId,
                direction);
    }

    private ConversationView toView(ConversationRow c, UUID actor,
            Endpoint known, Long lastReadSeq, Instant archivedAt,
            Instant mutedUntil, long unread, UUID pendingRequestId,
            String direction) {
        return toView(c, actor, known, lastReadSeq, archivedAt, mutedUntil,
                unread, pendingRequestId, direction,
                identityResolver.resolveIdentities(List.of(c)));
    }

    private ConversationView toView(ConversationRow c, UUID actor,
            Endpoint known, Long lastReadSeq, Instant archivedAt,
            Instant mutedUntil, long unread, UUID pendingRequestId,
            String direction,
            ConversationIdentityResolver.Identities identities) {
        return toView(c, actor, known, lastReadSeq, archivedAt, mutedUntil,
                unread, pendingRequestId, direction, identities, null);
    }

    private ConversationView toView(ConversationRow c, UUID actor,
            Endpoint known, Long lastReadSeq, Instant archivedAt,
            Instant mutedUntil, long unread, UUID pendingRequestId,
            String direction,
            ConversationIdentityResolver.Identities identities,
            ConversationIdentityResolver.ContextSummary ctx) {
        var profiles = profilesOf(c);
        var urls = mediaUrls(sideMediaIds(c, profiles, identities));
        return toView(c, actor, known, lastReadSeq, archivedAt, mutedUntil,
                unread, pendingRequestId, direction, identities, ctx,
                profiles, urls, datingIdentities(actor, List.of(c)));
    }

    /** Final projection with profiles/media urls resolved by the caller, so a
     * whole inbox page can share one profile lookup and one presign call. */
    private ConversationView toView(ConversationRow c, UUID actor,
            Endpoint known, Long lastReadSeq, Instant archivedAt,
            Instant mutedUntil, long unread, UUID pendingRequestId,
            String direction,
            ConversationIdentityResolver.Identities identities,
            ConversationIdentityResolver.ContextSummary ctx,
            Map<UUID, IdentityApi.ProfileSummary> profiles,
            Map<UUID, String> urls,
            Map<UUID, MatchIdentityProvider.MatchIdentity> datingIdentities) {
        Endpoint self = known != null ? known : resolveSide(c, actor, null);
        if (self == null) {
            throw notFound("CONVERSATION_NOT_FOUND");
        }
        String mySide = c.sideOf(self);
        Endpoint other = "A".equals(mySide) ? c.endpointB() : c.endpointA();
        if (unread < 0) {
            unread = unreadFor(c, actor, self, lastReadSeq);
        }
        boolean hasContext = ctx != null && ctx.available();
        return new ConversationView(c.id(), c.contextType(), c.contextId(),
                c.status(), participantView(actor, mySide, self, c, profiles,
                        identities, urls, datingIdentities),
                participantView(actor, "A".equals(mySide) ? "B" : "A", other, c,
                        profiles, identities, urls, datingIdentities),
                c.lastMessageSeq(), c.lastMessageAt(), c.lastMessagePreview(),
                unread, archivedAt, mutedUntil, pendingRequestId, direction,
                c.createdAt(),
                ConversationSections.sectionOf(c.contextType()),
                ConversationSections.marketplaceKindOf(c.contextType()),
                hasContext ? ctx.title() : null,
                hasContext ? ctx.subtitle() : null);
    }

    private long unreadFor(ConversationRow c, UUID actor, Endpoint self,
            Long lastReadSeq) {
        if (lastReadSeq == null) {
            var row = jdbc.query("SELECT last_read_seq"
                            + " FROM direct_conversation_participants"
                            + " WHERE conversation_id=? AND user_id=? AND side=?",
                    (rs, i) -> rs.getLong(1), c.id(), actor, c.sideOf(self))
                    .stream().findFirst();
            lastReadSeq = row.orElse(0L);
        }
        // Exclude messages sent from an identity the viewer controls.
        return Optional.ofNullable(jdbc.queryForObject(
                "SELECT count(*) FROM direct_messages"
                        + " WHERE conversation_id=? AND deleted_at IS NULL"
                        + " AND sequence_no>?"
                        + unreadSql(null,
                                businesses.messagingAccountIdsOf(actor)),
                Long.class, c.id(), lastReadSeq, actor)).orElse(0L);
    }

    public Map<String, Object> conversationDetail(UUID actor, UUID id) {
        var c = requireConversation(id);
        Endpoint self = requireSide(c, actor);
        var profiles = profilesOf(c);
        var identities = identityResolver.resolveIdentities(List.of(c));
        var ctx = identityResolver.contextSummary(c.contextType(), c.contextId());
        var mediaIds = new ArrayList<>(
                sideMediaIds(c, profiles, identities));
        if (ctx != null && ctx.imageMediaId() != null) {
            mediaIds.add(ctx.imageMediaId());
        }
        var urls = mediaUrls(mediaIds);
        var dating = datingIdentities(actor, List.of(c));
        var participants = List.of(
                participantView(actor, "A", c.endpointA(), c, profiles,
                        identities, urls, dating),
                participantView(actor, "B", c.endpointB(), c, profiles,
                        identities, urls, dating));
        // The actor's own read, archived and muted state, as the inbox shows it.
        var state = jdbc.query("SELECT last_read_seq,archived_at,muted_until"
                        + " FROM direct_conversation_participants"
                        + " WHERE conversation_id=? AND user_id=? AND side=?",
                (rs, i) -> new Object[]{rs.getLong(1), ts(rs, "archived_at"),
                        ts(rs, "muted_until")},
                c.id(), actor, c.sideOf(self)).stream().findFirst()
                .orElseGet(() -> new Object[]{0L, null, null});
        var out = new LinkedHashMap<String, Object>();
        out.put("conversation",
                toView(c, actor, self, (Long) state[0], (Instant) state[1],
                        (Instant) state[2], -1, null, null,
                        identities, ctx, profiles, urls, dating));
        out.put("participants", participants);
        if (ctx != null) {
            out.put("context", new ContextView(ctx.title(), ctx.subtitle(),
                    ctx.imageMediaId(),
                    ctx.imageMediaId() == null
                            ? null : urls.get(ctx.imageMediaId()),
                    ctx.status(), ctx.available()));
        }
        return out;
    }

    // =================== messages ===================

    private void requireReplyTarget(UUID convId, UUID replyToMessageId) {
        if (replyToMessageId == null) {
            return;
        }
        boolean ok = Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM direct_messages WHERE id=?"
                        + " AND conversation_id=? AND deleted_at IS NULL)",
                Boolean.class, replyToMessageId, convId));
        if (!ok) {
            throw bad("REPLY_TARGET_NOT_FOUND");
        }
    }

    /**
     * Internal send used by both REST and conversation creation. When
     * {@code requestId} is supplied the message is recorded as the request's
     * single initial message (enforced by the sequence trigger).
     */
    private MessageView sendInternal(UUID actor, ConversationRow c,
            Endpoint self, String body, String clientMessageId,
            UUID replyToMessageId, UUID requestId, List<UUID> attachmentIds) {
        boolean hasAttachments = attachmentIds != null && !attachmentIds.isEmpty();
        String text = body == null ? "" : body.trim();
        if (!hasAttachments) {
            if (text.isEmpty() || text.length() > MAX_BODY) {
                throw bad("INVALID_MESSAGE_BODY");
            }
        } else {
            if (text.length() > MAX_BODY) throw bad("INVALID_MESSAGE_BODY");
        }
        requireNotBlocked(c.endpointA(), c.endpointB());
        requireNotDmMuted(actor);
        requireReplyTarget(c.id(), replyToMessageId);
        if (hasAttachments) validateAttachments(attachmentIds, actor);

        UUID messageRequestId = requestId;
        if (!"ACCEPTED".equals(c.status())) {
            if (!"REQUESTED".equals(c.status())) {
                throw forbidden("CONVERSATION_NOT_SENDABLE");
            }
            // REQUESTED (GENERAL): only the requester's own initial message.
            if (messageRequestId == null) {
                var req = jdbc.query("SELECT id,sender_id,"
                                + "sender_business_account_id FROM message_requests"
                                + " WHERE conversation_id=? AND status='REQUESTED'",
                        (rs, i) -> new Object[]{rs.getObject(1, UUID.class),
                                rs.getObject(2, UUID.class),
                                rs.getObject(3, UUID.class)},
                        c.id()).stream().findFirst()
                        .orElseThrow(() -> forbidden("CONVERSATION_NOT_ACCEPTED"));
                boolean mine = req[1].equals(actor)
                        && java.util.Objects.equals(req[2],
                        self.businessAccountId());
                if (!mine) {
                    throw forbidden("CONVERSATION_NOT_ACCEPTED");
                }
                messageRequestId = (UUID) req[0];
            }
        }

        // Idempotent replay - client_message_id is unique per sender. The
        // stored row is re-projected through the standard masking path.
        if (clientMessageId != null && !clientMessageId.isBlank()) {
            var prior = jdbc.query("SELECT id,sequence_no,sender_id,"
                            + "sender_business_account_id,"
                            + "sender_business_role_key,body,message_type,"
                            + "reply_to_message_id,created_at,edited_at"
                            + " FROM direct_messages"
                            + " WHERE sender_id=? AND client_message_id=?",
                    MessagingService::msgRow,
                    actor, clientMessageId).stream().findFirst();
            if (prior.isPresent()) {
                MessageRow r = prior.get();
                return toMessageView(r, c, actor, datingIdentities(actor, List.of(c)),
                        identityResolver.resolveIdentities(List.of(c)),
                        self.businessAccountId() == null ? Set.of()
                                : Set.of(self.businessAccountId()),
                        self.businessAccountId() == null ? profilesOf(c)
                                : identity.profileSummaries(List.of(actor))
                                        .stream().collect(
                                                java.util.stream.Collectors
                                                        .toMap(
                                                        IdentityApi.ProfileSummary::id,
                                                        p -> p)),
                        loadAttachments(List.of(r.id()))
                                .getOrDefault(r.id(), List.of()));
            }
        }

        // The send-time role is snapshotted on the row for audit and staff
        // attribution - membership may later change or end; history must keep
        // who acted and under which role.
        String sendRole = self.business()
                ? businesses.messagingMembership(actor, self.businessAccountId())
                        .map(BusinessAccountsApi.AccountMembershipView::role)
                        .orElse(null)
                : null;
        var bizIdentities = self.business()
                ? identityResolver.resolveAll(List.of(c)) : Map
                        .<ConversationIdentityResolver.SideKey,
                                ConversationIdentityResolver.PublicIdentity>of();
        var senderIdentity = self.business()
                ? bizIdentities.get(new ConversationIdentityResolver.SideKey(
                        self.businessAccountId(), c.contextType(),
                        c.contextId()))
                : null;
        String senderDisplay = self.business()
                ? (senderIdentity == null ? "Business" : senderIdentity.displayName())
                : senderName(actor, self, c);

        String msgType = hasAttachments ? "MEDIA" : "TEXT";
        String finalBody = (text == null || text.isEmpty()) ? null : text;
        UUID id = UUID.randomUUID();
        try {
            var row = jdbc.queryForMap(
                    "INSERT INTO direct_messages(id,conversation_id,sender_id,"
                            + "sender_business_account_id,"
                            + "sender_business_role_key,message_request_id,"
                            + "client_message_id,body,message_type,"
                            + "reply_to_message_id)"
                            + " VALUES(?,?,?,?,?,?,?,?,?,?)"
                            + " RETURNING id,sequence_no,created_at",
                    id, c.id(), actor, self.businessAccountId(), sendRole,
                    messageRequestId,
                    clientMessageId == null || clientMessageId.isBlank()
                            ? null : clientMessageId,
                    finalBody, msgType, replyToMessageId);
            long seq = ((Number) row.get("sequence_no")).longValue();
            Instant createdAt = ((java.sql.Timestamp) row.get("created_at"))
                    .toInstant();
            // M4: persist attachment associations
            List<AttachmentView> savedAtts = List.of();
            if (hasAttachments) {
                for (int i = 0; i < attachmentIds.size(); i++) {
                    jdbc.update("INSERT INTO direct_message_media"
                            + "(message_id,media_id,sort_order) VALUES(?,?,?)",
                            id, attachmentIds.get(i), i);
                }
                savedAtts = loadAttachments(List.of(id)).getOrDefault(id, List.of());
            }
            // Dating chats store the sender's user id here like any other; the
            // dispatcher swaps it for each recipient's handle before publishing.
            // Realtime payload carries the PUBLIC sender identity: the side's
            // representative user id (never the acting staff id) plus the
            // business display name. Actor fields ride along only when the
            // business opted into customer-facing staff attribution — staff
            // members always fetch full attribution over REST.
            boolean exposeActor = self.business()
                    && senderIdentity != null && senderIdentity.showStaffIdentity();
            enqueueOutbox(c, "MESSAGE_CREATED",
                    "{\"messageId\":\"" + id + "\",\"conversationId\":\""
                            + c.id() + "\",\"sequenceNo\":" + seq
                            + ",\"senderId\":\"" + self.userId() + "\""
                            + (self.businessAccountId() == null ? ""
                            : ",\"senderBusinessAccountId\":\""
                            + self.businessAccountId() + "\"")
                            + ",\"senderDisplayName\":\""
                            + senderDisplay.replace("\\", "\\\\")
                                    .replace("\"", "\\\"") + "\""
                            + (exposeActor
                            ? ",\"actorUserId\":\"" + actor + "\""
                            + ",\"actorDisplayName\":\""
                            + senderName(actor, new Endpoint(actor, null), c)
                                    .replace("\\", "\\\\")
                                    .replace("\"", "\\\"") + "\""
                            + (sendRole == null ? ""
                            : ",\"actorRole\":\"" + sendRole + "\"")
                            : "")
                            + ",\"createdAt\":\"" + createdAt + "\"}",
                    "dm-created:" + id);
            notifyRecipient(c, self, actor, finalBody, messageRequestId);
            if (!c.dating()) {
                Endpoint other = self.key().equals(c.endpointA().key())
                        ? c.endpointB() : c.endpointA();
                events.publishEvent(new com.diasporum.backend.messaging.MessagingApi
                        .DirectMessageSentEvent(c.id(), id, actor, self.businessAccountId(),
                        other.userId(), other.businessAccountId(), c.contextType(),
                        c.contextId()));
            }
            var myProfile = identity.profileSummary(actor).orElse(null);
            return new MessageView(id, c.id(), seq,
                    self.business() ? self.userId() : actor,
                    self.businessAccountId(), senderDisplay,
                    self.business() ? actor : null,
                    self.business()
                            ? (myProfile != null && myProfile.displayName() != null
                            ? myProfile.displayName() : myProfile == null
                            ? null : myProfile.username())
                            : null,
                    sendRole, finalBody, msgType,
                    replyToMessageId, createdAt, null, savedAtts);
        } catch (DuplicateKeyException e) {
            // sequence_no or client_message_id race - safe to surface 409.
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "MESSAGE_CONFLICT", e);
        } catch (DataIntegrityViolationException e) {
            // Trigger-level rejection: stable code only, never the DB text.
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "MESSAGE_REJECTED", e);
        }
    }


    // =================== M4 attachment helpers ===================

    /**
     * Validates that each attachment is owned by {@code owner}, has an
     * allowed messaging purpose (MESSAGE_IMAGE or MESSAGE_DOCUMENT) and is
     * READY. Enforces the per-message attachment count limit from config.
     */
    private void validateAttachments(List<UUID> attachmentIds, UUID owner) {
        if (attachmentIds.size() > props.maxAttachmentsPerMessage()) {
            throw bad("TOO_MANY_ATTACHMENTS");
        }
        for (UUID assetId : attachmentIds) {
            var asset = media.asset(assetId)
                    .orElseThrow(() -> bad("ATTACHMENT_NOT_FOUND"));
            if (!asset.ownerId().equals(owner)) {
                throw forbidden("ATTACHMENT_NOT_OWNER");
            }
            if (!ATTACHMENT_PURPOSES.contains(asset.purpose())) {
                throw bad("ATTACHMENT_INVALID_PURPOSE");
            }
            if (!"READY".equals(asset.status())) {
                throw bad("ATTACHMENT_NOT_READY");
            }
        }
    }

    /** Batch-loads attachment metadata for the given message IDs. */
    private Map<UUID, List<AttachmentView>> loadAttachments(List<UUID> messageIds) {
        if (messageIds == null || messageIds.isEmpty()) return Map.of();
        String ph = String.join(",",
                Collections.nCopies(messageIds.size(), "?::uuid"));
        var rows = jdbc.query(
                "SELECT dmm.message_id,mo.id AS asset_id,mo.purpose,"
                        + "mo.mime_type,mo.size_bytes"
                        + " FROM direct_message_media dmm"
                        + " JOIN media_objects mo ON mo.id=dmm.media_id"
                        + " WHERE dmm.message_id IN (" + ph + ")"
                        + " AND mo.deleted_at IS NULL"
                        + " ORDER BY dmm.message_id,dmm.sort_order",
                (rs, i) -> new Object[]{
                        rs.getObject("message_id", UUID.class),
                        rs.getObject("asset_id", UUID.class),
                        rs.getString("purpose"), rs.getString("mime_type"),
                        rs.getObject("size_bytes", Long.class)},
                messageIds.toArray());
        Map<UUID, List<AttachmentView>> result = new LinkedHashMap<>();
        for (var row : rows) {
            UUID msgId = (UUID) row[0];
            result.computeIfAbsent(msgId, k -> new ArrayList<>()).add(
                    new AttachmentView((UUID) row[1], (String) row[2],
                            (String) row[3], (Long) row[4]));
        }
        return result;
    }

    /**
     * M4: Short-lived presigned GET URL for a conversation attachment.
     * Full authorization: actor must be an active participant, message must
     * belong to the conversation and not be deleted, and the asset must be
     * linked to that message through direct_message_media.
     */
    public String attachmentDownloadUrl(UUID actor, UUID conversationId,
            UUID messageId, UUID assetId) {
        var c = requireConversation(conversationId);
        requireSide(c, actor);
        Boolean msgOk = jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM direct_messages"
                        + " WHERE id=? AND conversation_id=? AND deleted_at IS NULL)",
                Boolean.class, messageId, conversationId);
        if (!Boolean.TRUE.equals(msgOk)) throw notFound("MESSAGE_NOT_FOUND");
        Boolean attOk = jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM direct_message_media dmm"
                        + " JOIN media_objects mo ON mo.id=dmm.media_id"
                        + " WHERE dmm.message_id=? AND dmm.media_id=?"
                        + " AND mo.deleted_at IS NULL"
                        + " AND mo.status='READY')",
                Boolean.class, messageId, assetId);
        if (!Boolean.TRUE.equals(attOk)) throw notFound("ATTACHMENT_NOT_FOUND");
        return media.authorizedDownloadUrl(assetId);
    }

    // =================== M4 typing/presence participant helpers ===================

    /**
     * The canonical identity {@code actor} occupies in the conversation:
     * {@code [participantUserId, businessAccountId?]} — the business side's
     * representative for business actors, so realtime payloads can present
     * the business instead of the staff member. Null when the actor does not
     * currently occupy a side.
     */
    public UUID[] participantIdentityOf(UUID actor, UUID conversationId) {
        var c = requireConversation(conversationId);
        Endpoint self = resolveSide(c, actor, null);
        return self == null ? null
                : new UUID[]{self.userId(), self.businessAccountId()};
    }

    /** User IDs of all current participants (personal or business members)
     * in the conversation - used by typing and presence fan-out. */
    public Set<UUID> conversationParticipantUserIds(UUID conversationId) {
        var sides = jdbc.query("SELECT participant_a_id,"
                        + "participant_a_business_account_id,participant_b_id,"
                        + "participant_b_business_account_id"
                        + " FROM direct_conversations WHERE id=?",
                (rs, i) -> new UUID[]{rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class)},
                conversationId);
        Set<UUID> out = new java.util.HashSet<>();
        for (UUID[] s : sides) {
            for (int k = 0; k < 2; k++) {
                UUID user = s[k * 2]; UUID biz = s[k * 2 + 1];
                if (biz == null) { if (user != null) out.add(user); }
                else out.addAll(businesses.messagingMemberIds(biz));
            }
        }
        return out;
    }

    /** User IDs of all partners the user has ACCEPTED conversations with -
     * used by presence to fan out OFFLINE when a heartbeat times out.
     * Matches personal participants AND business-account participants where
     * the user is an active member (not just the acting member). Dating
     * matches are separate ({@link #datingPartnerIds}): they may only be told
     * about the user's dating handle. */
    public Set<UUID> acceptedConversationPartnerIds(UUID userId) {
        // Find business accounts the user may message as - presence typing
        // fan-out and partner lists must not leak to role-ineligible members.
        Set<UUID> myBizIds = new java.util.HashSet<>(
                businesses.messagingAccountIdsOf(userId));
        String bizPh = myBizIds.isEmpty()
                ? "NULL"  // IN (NULL) never matches - no active memberships
                : String.join(",", java.util.Collections.nCopies(
                        myBizIds.size(), "?::uuid"));

        var params = new java.util.ArrayList<Object>();
        params.add(userId); params.add(userId);
        params.addAll(myBizIds); params.addAll(myBizIds);

        var rows = jdbc.query(
                "SELECT participant_a_id,participant_a_business_account_id,"
                        + "participant_b_id,participant_b_business_account_id"
                        + " FROM direct_conversations"
                        + " WHERE status='ACCEPTED' AND context_type<>'MATCHMAKING_MATCH'"
                        + " AND (participant_a_id=? OR participant_b_id=?"
                        + " OR participant_a_business_account_id IN (" + bizPh + ")"
                        + " OR participant_b_business_account_id IN (" + bizPh + "))",
                (rs, i) -> new UUID[]{rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class)},
                params.toArray());
        Set<UUID> partners = new java.util.HashSet<>();
        for (UUID[] s : rows) {
            UUID aId=s[0],aBiz=s[1],bId=s[2],bBiz=s[3];
            boolean userIsOnASide = (aBiz == null && userId.equals(aId))
                    || (aBiz != null && myBizIds.contains(aBiz));
            if (userIsOnASide) {
                if (bBiz == null) { if (bId != null) partners.add(bId); }
                else partners.addAll(businesses.messagingMemberIds(bBiz));
            } else {
                if (aBiz == null) { if (aId != null) partners.add(aId); }
                else partners.addAll(businesses.messagingMemberIds(aBiz));
            }
        }
        partners.remove(userId);  // never include self
        // Presence must never reach (or leak to) a blocked pair, either direction.
        partners.removeAll(social.blockedWith(userId, partners));
        return partners;
    }

    /** Members the user has an open dating chat with. */
    public Set<UUID> datingPartnerIds(UUID userId) {
        Set<UUID> partners = new java.util.HashSet<>(jdbc.queryForList(
                "SELECT CASE WHEN participant_a_id=? THEN participant_b_id ELSE participant_a_id END"
                        + " FROM direct_conversations WHERE status='ACCEPTED'"
                        + " AND context_type='MATCHMAKING_MATCH'"
                        + " AND matchmaking_chat_is_accessible(matchmaking_match_id)"
                        + " AND (participant_a_id=? OR participant_b_id=?)",
                UUID.class, userId, userId, userId));
        partners.removeAll(social.blockedWith(userId, partners));
        return partners;
    }

    /** Whether the conversation is the chat of a dating match. */
    public boolean isDatingConversation(UUID conversationId) {
        return requireConversation(conversationId).dating();
    }

    /**
     * In-app notification for a personal counterparty. A pending request
     * notifies once per request ({@code DM_REQUEST}); accepted threads coalesce
     * per unread episode - the dedupe key carries the recipient's read cursor,
     * so a burst of messages yields one {@code DM_MESSAGE} until the thread is
     * read, and the next message after that notifies again. Muted threads never
     * notify; blocked pairs never reach this point (send is rejected first).
     * Business sides are reached through their inbox, not personal notifications.
     */
    private void notifyRecipient(ConversationRow c, Endpoint self, UUID actor,
            String body, UUID requestId) {
        Endpoint other = self.key().equals(c.endpointA().key())
                ? c.endpointB() : c.endpointA();
        String sender = senderName(actor, self, c);
        // Notification actor must be the public side identity - the business
        // representative for business senders - because actor_user_id rides
        // the NOTIFICATION_CREATED payload and must never expose a staff id.
        UUID notifActor = self.business() ? self.userId() : actor;
        // Text-less sends are attachment-only messages, or a bare request.
        String preview = body == null || body.isBlank()
                ? (requestId != null ? null : "Sent an attachment")
                : body.length() > 140 ? body.substring(0, 140) + "…" : body;
        if (other.business()) {
            // Fan out to every messaging-capable member - each keeps their
            // own unread episode; the sender name is the customer's personal
            // identity (or the other business's public name).
            String otherSide = c.sideOf(other);
            for (UUID member : businesses.messagingMemberIds(
                    other.businessAccountId())) {
                if (member.equals(actor)) {
                    continue;
                }
                var mstate = jdbc.query("SELECT COALESCE(last_read_seq,0),"
                                + " COALESCE(muted_until>now(),false)"
                                + " FROM direct_conversation_participants"
                                + " WHERE conversation_id=? AND side=?"
                                + " AND user_id=?",
                        (rs, i) -> new Object[]{rs.getLong(1),
                                rs.getBoolean(2)},
                        c.id(), otherSide, member).stream().findFirst();
                if (mstate.isPresent() && (Boolean) mstate.get()[1]) {
                    continue;
                }
                long mRead = mstate.map(s -> (Long) s[0]).orElse(0L);
                if (requestId != null) {
                    notifications.notifyFrom(notifActor, member, "DM_REQUEST",
                            sender + " wants to send you a message", preview,
                            "CONVERSATION", c.id(),
                            "dm-request:" + requestId + ":" + member);
                } else {
                    notifications.notifyFrom(notifActor, member, "DM_MESSAGE",
                            sender, preview, "CONVERSATION", c.id(),
                            "dm:" + c.id() + ":" + member + ":" + mRead);
                }
            }
            return;
        }
        if (other.userId() == null || other.userId().equals(actor)) {
            return;
        }
        UUID recipient = other.userId();
        var state = jdbc.query("SELECT COALESCE(last_read_seq,0),"
                        + " COALESCE(muted_until>now(),false)"
                        + " FROM direct_conversation_participants"
                        + " WHERE conversation_id=? AND side=? AND user_id=?",
                (rs, i) -> new Object[]{rs.getLong(1), rs.getBoolean(2)},
                c.id(), c.sideOf(other), recipient).stream().findFirst();
        if (state.isPresent() && (Boolean) state.get()[1]) {
            return;
        }
        long lastRead = state.map(s -> (Long) s[0]).orElse(0L);
        if (requestId != null) {
            notifications.notifyFrom(notifActor, recipient, "DM_REQUEST",
                    sender + " wants to send you a message", preview,
                    "CONVERSATION", c.id(), "dm-request:" + requestId);
        } else {
            notifications.notifyFrom(notifActor, recipient, "DM_MESSAGE", sender, preview,
                    "CONVERSATION", c.id(),
                    "dm:" + c.id() + ":" + recipient + ":" + lastRead);
        }
    }

    private String senderName(UUID actor, Endpoint self, ConversationRow c) {
        if (self.business()) {
            // Public surface name (listing/shop/provider) where resolvable -
            // notifications must name what the customer knows, not the
            // internal workspace label.
            var idn = identityResolver.resolveAll(List.of(c)).get(
                    new ConversationIdentityResolver.SideKey(
                            self.businessAccountId(), c.contextType(),
                            c.contextId()));
            if (idn != null && idn.displayName() != null) {
                return idn.displayName();
            }
            return businesses.accountSummary(self.businessAccountId())
                    .map(s -> s.accountName()).orElse("A business");
        }
        if (c.dating()) {
            return datingName(matchIdentities.identities(actor, List.of(actor)).get(actor));
        }
        if (isShopContext(c.contextType())) {
            // INDIVIDUAL seller sending as their shop - the customer-facing
            // name is the shop, not the owner's profile.
            var surface = identityResolver
                    .personalSellerIdentities(List.of(c))
                    .get(new ConversationIdentityResolver.PersonalSideKey(
                            actor, c.contextType(), c.contextId()));
            if (surface != null && surface.displayName() != null) {
                return surface.displayName();
            }
        }
        String name = identity.profileSummary(actor)
                .map(p -> p.displayName() != null ? p.displayName() : p.username())
                .filter(n -> n != null && !n.isBlank())
                .orElse("Someone");
        return name.length() > 100 ? name.substring(0, 100) : name;
    }

    /**
     * Transactional outbox event for realtime fan-out (schema §7.2 - the
     * event is persisted atomically with the durable change; the
     * {@code OutboxDispatcher} ships it to the realtime server after commit). Idempotent:
     * a repeated dedupe key is ignored rather than failing the transaction.
     */
    private void enqueueOutbox(ConversationRow c, String eventType,
            String payloadJson, String dedupeKey) {
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,"
                        + "event_type,destination,destination_key,payload,"
                        + "event_dedupe_key)"
                        + " VALUES('DIRECT_MESSAGE',?,?,'REALTIME',?,?::jsonb,?)"
                        + " ON CONFLICT (event_dedupe_key) DO NOTHING",
                c.id(), eventType, "conversation:" + c.id(), payloadJson,
                dedupeKey);
    }

    /** Participant-visible conversation status transition. */
    private void enqueueConversationStatus(UUID conversationId, String status,
            String dedupeKey) {
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,"
                        + "event_type,destination,destination_key,payload,"
                        + "event_dedupe_key)"
                        + " VALUES('DIRECT_CONVERSATION',?,"
                        + "'CONVERSATION_UPDATED','REALTIME',?,?::jsonb,?)"
                        + " ON CONFLICT (event_dedupe_key) DO NOTHING",
                conversationId, "conversation:" + conversationId,
                "{\"conversationId\":\"" + conversationId
                        + "\",\"status\":\"" + status + "\"}",
                dedupeKey);
    }

    /** Backward-compatible overload - text-only send (no attachments). */
    @Transactional
    public MessageView sendMessage(UUID actor, UUID conversationId,
            String body, String clientMessageId, UUID replyToMessageId) {
        return sendMessage(actor, conversationId, body, clientMessageId,
                replyToMessageId, List.of());
    }

    @Transactional
    public MessageView sendMessage(UUID actor, UUID conversationId,
            String body, String clientMessageId, UUID replyToMessageId,
            List<UUID> attachmentIds) {
        var c = requireConversation(conversationId);
        Endpoint self = requireSide(c, actor);
        lockActor(actor);
        checkSendRate(actor);
        List<UUID> atts = attachmentIds == null ? List.of() : attachmentIds;
        return sendInternal(actor, c, self, body, clientMessageId,
                replyToMessageId, null, atts);
    }

    /** Raw message row including the send-time role snapshot — internal
     * only; public projection happens in {@link #toMessageView}. */
    private record MessageRow(UUID id, long sequenceNo, UUID senderId,
            UUID senderBizId, String senderRole, String body,
            String messageType, UUID replyToMessageId, Instant createdAt,
            Instant editedAt) {
    }

    private static MessageRow msgRow(java.sql.ResultSet rs, int i)
            throws java.sql.SQLException {
        return new MessageRow(rs.getObject("id", UUID.class),
                rs.getLong("sequence_no"),
                rs.getObject("sender_id", UUID.class),
                rs.getObject("sender_business_account_id", UUID.class),
                rs.getString("sender_business_role_key"),
                rs.getString("body"), rs.getString("message_type"),
                rs.getObject("reply_to_message_id", UUID.class),
                ts(rs, "created_at"), ts(rs, "edited_at"));
    }

    /**
     * Projects one message for {@code viewerBizIds}. Business messages are
     * attributed to the business side's canonical representative — never the
     * acting staff id — and the actor is disclosed only when the viewer is a
     * messaging member of that business (staff sees colleagues' names) or
     * the business enabled customer-facing staff attribution.
     */
    private MessageView toMessageView(MessageRow r, ConversationRow c, UUID viewer,
            Map<UUID, MatchIdentityProvider.MatchIdentity> datingIdentities,
            ConversationIdentityResolver.Identities identities,
            Set<UUID> viewerBizIds,
            Map<UUID, IdentityApi.ProfileSummary> profiles,
            List<AttachmentView> attachments) {
        if (c.dating()) {
            return new MessageView(r.id(), c.id(), r.sequenceNo(),
                    datingSenderId(viewer, r.senderId()), null,
                    datingName(datingIdentities.get(r.senderId())), null, null, null,
                    r.body(), r.messageType(), r.replyToMessageId(), r.createdAt(),
                    r.editedAt(), attachments);
        }
        if (r.senderBizId() == null) {
            // INDIVIDUAL seller replying as their shop reads as the shop.
            var surface = identities.personalSellers().get(
                    new ConversationIdentityResolver.PersonalSideKey(
                            r.senderId(), c.contextType(), c.contextId()));
            var p = profiles.get(r.senderId());
            String name = surface != null ? surface.displayName()
                    : p != null
                    ? (p.displayName() != null ? p.displayName() : p.username())
                    : "Diasporum member";
            return new MessageView(r.id(), c.id(), r.sequenceNo(), r.senderId(),
                    null, name, null, null, null, r.body(), r.messageType(),
                    r.replyToMessageId(), r.createdAt(), r.editedAt(),
                    attachments);
        }
        var idn = identities.business().get(
                new ConversationIdentityResolver.SideKey(
                        r.senderBizId(), c.contextType(), c.contextId()));
        boolean member = viewerBizIds.contains(r.senderBizId());
        boolean attributed = member || (idn != null && idn.showStaffIdentity());
        UUID rep = r.senderBizId().equals(c.participantABizId())
                ? c.participantAId() : c.participantBId();
        var p = attributed ? profiles.get(r.senderId()) : null;
        String actorName = p == null ? null
                : (p.displayName() != null ? p.displayName() : p.username());
        return new MessageView(r.id(), c.id(), r.sequenceNo(), rep,
                r.senderBizId(),
                idn == null ? "Business" : idn.displayName(),
                member ? r.senderId() : null, actorName,
                attributed ? r.senderRole() : null, r.body(), r.messageType(),
                r.replyToMessageId(), r.createdAt(), r.editedAt(), attachments);
    }

    public MessagePage messages(UUID actor, UUID conversationId,
            Long beforeSeq, int size) {
        var c = requireConversation(conversationId);
        requireSide(c, actor);
        int limit = Math.min(size <= 0 ? DEFAULT_PAGE : size, MAX_PAGE) + 1;
        long before = beforeSeq == null ? Long.MAX_VALUE : beforeSeq;
        var rows = jdbc.query("SELECT id,sequence_no,sender_id,"
                        + "sender_business_account_id,sender_business_role_key,"
                        + "body,message_type,reply_to_message_id,created_at,"
                        + "edited_at"
                        + " FROM direct_messages WHERE conversation_id=?"
                        + " AND deleted_at IS NULL AND sequence_no<?"
                        + " ORDER BY sequence_no DESC LIMIT ?",
                MessagingService::msgRow, conversationId, before, limit);
        List<MessageRow> page = rows.size() > limit - 1
                ? rows.subList(0, limit - 1) : rows;
        String next = rows.size() > limit - 1
                ? String.valueOf(page.get(page.size() - 1).sequenceNo()) : null;

        var identities = identityResolver.resolveIdentities(List.of(c));
        var viewerBizIds = new java.util.HashSet<>(
                businesses.messagingAccountIdsOf(actor));
        // Names needed for display: personal senders always; business actors
        // only when the viewer may see them.
        var nameIds = new java.util.HashSet<UUID>();
        for (MessageRow r : page) {
            if (r.senderBizId() == null) {
                if (!c.dating()) {
                    nameIds.add(r.senderId());
                }
            } else {
                var idn = identities.business().get(
                        new ConversationIdentityResolver.SideKey(
                                r.senderBizId(), c.contextType(), c.contextId()));
                if (viewerBizIds.contains(r.senderBizId())
                        || (idn != null && idn.showStaffIdentity())) {
                    nameIds.add(r.senderId());
                }
            }
        }
        var profiles = identity.profileSummaries(List.copyOf(nameIds)).stream()
                .collect(java.util.stream.Collectors.toMap(
                        IdentityApi.ProfileSummary::id, p -> p));
        // M4: batch-load attachments for MEDIA messages (avoids N+1).
        Map<UUID, List<AttachmentView>> attMap = loadAttachments(page.stream()
                .filter(m -> "MEDIA".equals(m.messageType()))
                .map(MessageRow::id).toList());
        var dating = datingIdentities(actor, List.of(c));
        var items = page.stream()
                .map(r -> toMessageView(r, c, actor, dating, identities, viewerBizIds,
                        profiles, attMap.getOrDefault(r.id(), List.of())))
                .collect(java.util.stream.Collectors.toCollection(
                        ArrayList::new));
        return new MessagePage(items, next);
    }

    @Transactional
    public void deleteMessage(UUID actor, UUID conversationId, UUID messageId) {
        var c = requireConversation(conversationId);
        Endpoint self = requireSide(c, actor);
        var msg = jdbc.query("SELECT sender_id,sender_business_account_id"
                        + " FROM direct_messages WHERE id=? AND conversation_id=?"
                        + " AND deleted_at IS NULL",
                (rs, i) -> new Object[]{rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class)},
                messageId, conversationId).stream().findFirst()
                .orElseThrow(() -> notFound("MESSAGE_NOT_FOUND"));
        boolean mine = msg[0].equals(actor)
                && java.util.Objects.equals(msg[1], self.businessAccountId());
        if (!mine) {
            throw forbidden("NOT_MESSAGE_SENDER");
        }
        jdbc.update("UPDATE direct_messages SET deleted_at=now() WHERE id=?",
                messageId);
    }

    // =================== read state / inbox controls ===================

    @Transactional
    public Map<String, Object> markRead(UUID actor, UUID conversationId,
            Long lastReadSeq) {
        var c = requireConversation(conversationId);
        Endpoint self = requireSide(c, actor);
        long target = lastReadSeq == null
                ? c.lastMessageSeq() : Math.min(lastReadSeq, c.lastMessageSeq());
        String side = c.sideOf(self);
        try {
            jdbc.update("INSERT INTO direct_conversation_participants"
                            + "(conversation_id,side,user_id,last_read_seq,"
                            + "last_read_at) VALUES(?,?,?,?,now())"
                            + " ON CONFLICT (conversation_id,side,user_id)"
                            + " DO UPDATE SET last_read_seq=EXCLUDED.last_read_seq",
                    c.id(), side, actor, target);
        } catch (DataIntegrityViolationException e) {
            throw bad("READ_CURSOR_REJECTED");
        }
        // Realtime read-receipt fan-out - the counterparty renders "read"
        // ticks from this; dedupe key makes a repeated mark idempotent. The
        // reader identity is the side's canonical user id (the business
        // representative for business readers) so staff user ids never leak.
        enqueueOutbox(c, "MESSAGE_READ",
                "{\"conversationId\":\"" + c.id() + "\",\"readerId\":\""
                        + self.userId() + "\""
                        + (self.businessAccountId() == null ? ""
                        : ",\"readerBusinessAccountId\":\""
                        + self.businessAccountId() + "\"")
                        + ",\"lastReadSeq\":" + target + "}",
                "dm-read:" + c.id() + ":" + actor + ":"
                        + (self.businessAccountId() == null ? "p"
                        : self.businessAccountId())
                        + ":" + target);
        notifications.markTargetRead(actor, "CONVERSATION", c.id());
        return Map.of("conversationId", c.id(), "lastReadSeq", target);
    }

    @Transactional
    public void setArchived(UUID actor, UUID conversationId, boolean archived) {
        var c = requireConversation(conversationId);
        Endpoint self = requireSide(c, actor);
        upsertParticipantState(c.id(), c.sideOf(self), actor,
                "archived_at", archived ? "now()" : "NULL");
    }

    @Transactional
    public void setMuted(UUID actor, UUID conversationId, Integer minutes) {
        var c = requireConversation(conversationId);
        Endpoint self = requireSide(c, actor);
        if (minutes == null) {
            upsertParticipantState(c.id(), c.sideOf(self), actor,
                    "muted_until", "NULL");
        } else if (minutes <= 0 || minutes > 60 * 24 * 365) {
            throw bad("INVALID_MUTE_DURATION");
        } else {
            upsertParticipantState(c.id(), c.sideOf(self), actor,
                    "muted_until", "now()+interval '" + minutes + " minutes'");
        }
    }

    private void upsertParticipantState(UUID convId, String side, UUID actor,
            String column, String valueExpr) {
        jdbc.update("INSERT INTO direct_conversation_participants"
                        + "(conversation_id,side,user_id," + column + ") VALUES(?,?,?," + valueExpr + ")"
                        + " ON CONFLICT (conversation_id,side,user_id)"
                        + " DO UPDATE SET " + column + "=excluded." + column,
                convId, side, actor);
    }

    public UnreadCountView unreadCount(UUID actor) {
        return unreadCount(actor, MailboxFilter.NONE);
    }

    /**
     * Aggregate unread scoped to the same mailbox filter as the inbox —
     * per-section badges (dating's unread, shop's unread) read their own
     * mailbox so a dating message never lights the main Messages badge.
     */
    public UnreadCountView unreadCount(UUID actor, MailboxFilter filter) {
        return unreadCount(inboxScope(actor, null, false), actor, filter);
    }

    /** The same count over the conversations of one {@link #inboxScope}. */
    public UnreadCountView unreadCount(InboxScope scope, UUID actor, MailboxFilter filter) {
        var bizIds = scope.bizIds();
        Long messages = jdbc.queryForObject(
                "SELECT COALESCE(SUM(cnt.cnt),0) FROM ("
                        + "SELECT (SELECT count(*) FROM direct_messages m"
                        + " WHERE m.conversation_id=dc.id AND m.deleted_at IS NULL"
                        + " AND m.sequence_no>COALESCE(p.last_read_seq,0)"
                        + unreadSql("m", bizIds) + ") AS cnt"
                        + " FROM direct_conversations dc"
                        + " LEFT JOIN direct_conversation_participants p"
                        + "  ON p.conversation_id=dc.id AND p.user_id=?"
                        + " WHERE dc.status='ACCEPTED' AND p.archived_at IS NULL"
                        + " AND matchmaking_chat_is_accessible(dc.matchmaking_match_id) AND "
                        + scope.sideSql()
                        + filter.clause() + ") cnt",
                Long.class, actor, actor);
        Long pending = jdbc.queryForObject(
                "SELECT count(*) FROM message_requests mr"
                        + " JOIN direct_conversations dc ON dc.id=mr.conversation_id"
                        + " WHERE mr.status='REQUESTED' AND " + scope.sideSql()
                        + " AND ((mr.recipient_id=? AND"
                        + "  mr.recipient_business_account_id IS NULL) OR "
                        + bizIn("mr.recipient_business_account_id", bizIds) + ")"
                        + filter.clause(),
                Long.class, actor);
        long m = messages == null ? 0 : messages;
        long pr = pending == null ? 0 : pending;
        return new UnreadCountView(m, pr, m + pr);
    }

    /** How often people got in touch; {@code mailbox} as in the list's {@code mailbox} filter. */
    public record MailboxCount(String mailbox, long count) {
    }

    public record ConversationDailyReport(int days, java.time.LocalDate from, java.time.LocalDate to,
            String timezone, com.diasporum.backend.platform.DailySeries conversations,
            List<MailboxCount> mailboxes) {
    }

    /**
     * Conversations of one {@link #inboxScope} by the day they were started, and what those of this
     * period are about (most first). One that was opened without writing anything doesn't count.
     */
    @Transactional(readOnly = true)
    public ConversationDailyReport dailyReport(InboxScope scope, Integer days, String timezone) {
        var period = com.diasporum.backend.platform.ReportPeriod.of(days, timezone);
        var byDay = new java.util.HashMap<java.time.LocalDate, Long>();
        var byMailbox = new java.util.TreeMap<String, Long>();
        jdbc.query("SELECT (dc.created_at AT TIME ZONE ?)::date,dc.context_type,count(*)"
                + " FROM direct_conversations dc WHERE dc.status IN ('REQUESTED','ACCEPTED')"
                + " AND dc.context_type<>'MATCHMAKING_MATCH' AND dc.last_message_seq>0 AND " + scope.sideSql()
                + " AND dc.created_at>=? AND dc.created_at<? GROUP BY 1,2", rs -> {
                    var day = rs.getObject(1, java.time.LocalDate.class);
                    byDay.merge(day, rs.getLong(3), Long::sum);
                    if (!day.isBefore(period.from())) {
                        byMailbox.merge(ConversationSections.mailboxOf(rs.getString(2)), rs.getLong(3), Long::sum);
                    }
                }, period.zone().getId(), period.previousStart(), period.end());
        return new ConversationDailyReport(period.days(), period.from(), period.to(), period.zone().getId(),
                period.series(byDay), byMailbox.entrySet().stream()
                .map(e -> new MailboxCount(e.getKey(), e.getValue()))
                .sorted(java.util.Comparator.comparingLong(MailboxCount::count).reversed()).toList());
    }

    // =================== message requests ===================

    public List<MessageRequestView> incomingRequests(UUID actor) {
        return incomingRequests(actor, null);
    }

    /**
     * Pending incoming requests. When {@code businessAccountId} is supplied
     * the list is scoped to requests addressed to that business only —
     * personal requests and other accounts are excluded; the same
     * messaging-capable membership gate as the business inbox applies.
     */
    public List<MessageRequestView> incomingRequests(UUID actor,
            UUID businessAccountId) {
        return incomingRequests(actor, businessAccountId, MailboxFilter.NONE);
    }

    /**
     * Mailbox-filtered variant — joins the parent conversation so the same
     * mailbox predicates apply (requests only ever live on GENERAL threads,
     * so DATING mainly covers the request-then-match edge case and excludes
     * keep them out of the direct inbox).
     */
    public List<MessageRequestView> incomingRequests(UUID actor,
            UUID businessAccountId, MailboxFilter filter) {
        var bizIds = businessAccountId == null
                ? businesses.messagingAccountIdsOf(actor)
                : scopedBusiness(actor, businessAccountId);
        String bizCond = bizIds.isEmpty() ? "FALSE"
                : "mr.recipient_business_account_id IN (" + bizIds.stream()
                .map(u -> "'" + u + "'::uuid")
                .collect(java.util.stream.Collectors.joining(",")) + ")";
        String recipientCond = businessAccountId == null
                ? "(mr.recipient_id=? OR " + bizCond + ")"
                : bizCond;
        return jdbc.query("SELECT mr.id,mr.conversation_id,mr.sender_id,"
                        + "mr.recipient_id,mr.sender_business_account_id,"
                        + "mr.recipient_business_account_id,mr.status::text,"
                        + "mr.created_at,mr.responded_at,"
                        + "(SELECT m.body FROM direct_messages m"
                        + " WHERE m.message_request_id=mr.id AND m.deleted_at IS NULL"
                        + " LIMIT 1) AS initial_body"
                        + " FROM message_requests mr"
                        + " JOIN direct_conversations dc ON dc.id=mr.conversation_id"
                        + " WHERE mr.status='REQUESTED'"
                        + " AND " + recipientCond
                        + filter.clause()
                        + " ORDER BY mr.created_at DESC LIMIT 50",
                (rs, i) -> toRequestView(rs), actor);
    }

    private MessageRequestView toRequestView(java.sql.ResultSet rs)
            throws java.sql.SQLException {
        UUID senderBiz = rs.getObject("sender_business_account_id", UUID.class);
        UUID recipBiz = rs.getObject("recipient_business_account_id", UUID.class);
        UUID senderId = rs.getObject("sender_id", UUID.class);
        UUID recipId = rs.getObject("recipient_id", UUID.class);
        var profiles = identity.profileSummaries(List.of(senderId, recipId))
                .stream().collect(java.util.stream.Collectors.toMap(
                        IdentityApi.ProfileSummary::id, p -> p));
        // Requests only exist on GENERAL threads - resolve each business
        // side's public identity the same way conversations do.
        var sideKeys = new ArrayList<ConversationIdentityResolver.SideKey>();
        if (senderBiz != null) {
            sideKeys.add(new ConversationIdentityResolver.SideKey(
                    senderBiz, "GENERAL", null));
        }
        if (recipBiz != null) {
            sideKeys.add(new ConversationIdentityResolver.SideKey(
                    recipBiz, "GENERAL", null));
        }
        var bizIdentities = identityResolver.resolveSides(sideKeys);
        var mediaIds = new ArrayList<UUID>();
        for (var idn : bizIdentities.values()) {
            if (idn.avatarMediaId() != null) {
                mediaIds.add(idn.avatarMediaId());
            }
        }
        for (UUID uid : new UUID[]{senderBiz == null ? senderId : null,
                recipBiz == null ? recipId : null}) {
            var p = uid == null ? null : profiles.get(uid);
            if (p != null && p.avatarMediaId() != null) {
                mediaIds.add(p.avatarMediaId());
            }
        }
        var urls = mediaUrls(mediaIds);
        return new MessageRequestView(rs.getObject("id", UUID.class),
                rs.getObject("conversation_id", UUID.class),
                rs.getString("status"),
                requestParty(senderId, senderBiz, profiles, bizIdentities,
                        urls),
                requestParty(recipId, recipBiz, profiles, bizIdentities,
                        urls),
                rs.getString("initial_body"), ts(rs, "created_at"),
                ts(rs, "responded_at"));
    }

    /** One side of a message request with the same identity rules as a
     * conversation participant. */
    private ParticipantView requestParty(UUID userId, UUID bizId,
            Map<UUID, IdentityApi.ProfileSummary> profiles,
            Map<ConversationIdentityResolver.SideKey,
                    ConversationIdentityResolver.PublicIdentity> bizIdentities,
            Map<UUID, String> urls) {
        if (bizId != null) {
            var idn = bizIdentities.get(
                    new ConversationIdentityResolver.SideKey(
                            bizId, "GENERAL", null));
            UUID mediaId = idn == null ? null : idn.avatarMediaId();
            return new ParticipantView(null, userId, bizId,
                    idn == null ? "Business" : idn.displayName(), true,
                    mediaId, mediaId == null ? null : urls.get(mediaId),
                    idn != null && idn.verified(),
                    idn == null ? "ACCOUNT" : idn.publicProfileType(),
                    idn == null ? bizId : idn.publicProfileId());
        }
        var p = profiles.get(userId);
        UUID mediaId = p == null ? null : p.avatarMediaId();
        return new ParticipantView(null, userId, null, name(p), false,
                mediaId, mediaId == null ? null : urls.get(mediaId),
                false, "USER", userId);
    }

    private static String name(IdentityApi.ProfileSummary p) {
        return p == null ? "Diasporum member"
                : (p.displayName() != null ? p.displayName() : p.username());
    }

    @Transactional
    public void respondToRequest(UUID actor, UUID requestId, boolean accept) {
        var row = jdbc.query("SELECT mr.conversation_id,mr.status::text,"
                        + "mr.recipient_id,mr.recipient_business_account_id"
                        + " FROM message_requests mr WHERE mr.id=?",
                (rs, i) -> new Object[]{rs.getObject(1, UUID.class),
                        rs.getString(2), rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class)},
                requestId).stream().findFirst()
                .orElseThrow(() -> notFound("MESSAGE_REQUEST_NOT_FOUND"));
        if (!"REQUESTED".equals(row[1])) {
            throw bad("MESSAGE_REQUEST_ALREADY_RESOLVED");
        }
        UUID convId = (UUID) row[0];
        UUID recipientId = (UUID) row[2];
        UUID recipientBiz = (UUID) row[3];
        boolean mine = recipientBiz == null
                ? actor.equals(recipientId)
                : businesses.canMessageAs(actor, recipientBiz);
        if (!mine) {
            throw forbidden("NOT_REQUEST_RECIPIENT");
        }
        jdbc.update("UPDATE message_requests SET status=?::dm_status,"
                        + "responded_at=now() WHERE id=?",
                accept ? "ACCEPTED" : "DECLINED", requestId);
        if (!accept) {
            // The acceptance trigger only covers ACCEPTED/CLOSED - mark the
            // conversation declined so no side can continue it.
            jdbc.update("UPDATE direct_conversations SET status='DECLINED',"
                    + " updated_at=now() WHERE id=?", convId);
        }
        enqueueConversationStatus(convId, accept ? "ACCEPTED" : "DECLINED",
                "conv-" + (accept ? "accepted" : "declined") + ":" + convId
                        + ":" + requestId);
        notifications.markTargetRead(actor, "CONVERSATION", convId);
    }
}
