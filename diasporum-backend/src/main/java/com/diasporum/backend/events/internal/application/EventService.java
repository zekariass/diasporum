package com.diasporum.backend.events.internal.application;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.businessaccounts.BusinessAccountsApi.AccountMembershipView;
import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.community.CommunityApi.MembershipView;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.media.MediaApi;
import com.diasporum.backend.moderation.ModerationApi;
import com.diasporum.backend.social.SocialApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CommunityView;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Event lifecycle, discovery, RSVP/capacity/waitlist, saves, participants and
 * reports over the v10.12 {@code events} tables. Community membership and
 * catalogue data come from {@link CommunityApi}/{@link TaxonomyApi}; business
 * ownership from {@link BusinessAccountsApi}; cover assets from {@link MediaApi};
 * block filtering from {@link SocialApi}.
 *
 * <p>Capacity and waitlist invariants are serialized per event with
 * {@code SELECT ... FOR UPDATE} on the event row inside the RSVP transaction,
 * so concurrent RSVP requests cannot oversell capacity; the
 * {@code event_rsvps} primary key prevents duplicate participation records.
 */
@Service
public class EventService {

    private static final Set<String> VISIBILITIES = Set.of("COMMUNITY",
            "SELECTED_COMMUNITIES", "COUNTRY", "ORIGIN");
    private static final Set<String> MODES = Set.of("IN_PERSON", "ONLINE_EXTERNAL");
    private static final Set<String> RSVP_INPUTS = Set.of("GOING", "INTERESTED",
            "NOT_GOING");
    private static final int DEFAULT_PAGE = 20;
    private static final int MAX_PAGE = 50;

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;
    private final CommunityApi community;
    private final TaxonomyApi taxonomy;
    private final MediaApi media;
    private final SocialApi social;
    private final BusinessAccountsApi businessAccounts;
    private final ModerationApi moderation;
    private final EventNotifications notifications;

    public EventService(JdbcTemplate jdbc, IdentityApi identity,
            CommunityApi community, TaxonomyApi taxonomy, MediaApi media,
            SocialApi social, BusinessAccountsApi businessAccounts,
            ModerationApi moderation, EventNotifications notifications) {
        this.jdbc = jdbc;
        this.identity = identity;
        this.community = community;
        this.taxonomy = taxonomy;
        this.media = media;
        this.social = social;
        this.businessAccounts = businessAccounts;
        this.moderation = moderation;
        this.notifications = notifications;
    }

    // =================== row types ===================

    public record EventRow(UUID id, UUID countryId, UUID communityId,
            String visibilityScope, UUID originCountryId, UUID organizerId,
            UUID ownerUserId,
            UUID businessAccountId, UUID createdByUserId, UUID categoryId,
            UUID countryTopicCategoryId, String title, String description,
            String eventMode, Instant startsAt, Instant endsAt, String timezone,
            String locationName, String externalUrl, Integer capacity,
            String status, Instant publishedAt, Instant cancelledAt,
            String cancelReason, Instant createdAt, Instant updatedAt,
            UUID coverMediaId, UUID voiceRoomId, boolean publicListing) {
    }

    public record CategoryRow(UUID id, UUID countryId, String categoryKey,
            String displayName, int sortOrder) {
    }

    /** going, interested and waitlisted are RSVPs; capacity applies to going.
     * attending is who is expected: every valid ticket, plus going RSVPs from
     * people who hold none. */
    public record ParticipantCounts(int going, int interested, int waitlisted,
            int attending) {
    }

    private static final String VALID_TICKET =
            "FROM issued_tickets it WHERE it.event_id=e.id"
            + " AND it.status IN ('VALID','CHECKED_IN')";

    /** SQL for {@link ParticipantCounts#attending()} of the event aliased e. */
    public static final String ATTENDING = "((SELECT count(*) " + VALID_TICKET + ")"
            + " + (SELECT count(*) FROM event_rsvps ar WHERE ar.event_id=e.id"
            + " AND ar.status='GOING' AND NOT EXISTS (SELECT 1 " + VALID_TICKET
            + " AND it.holder_user_id=ar.user_id)))";

    /** What a list card says about a ticketed event. priceFrom is the cheapest
     * ticket that can be bought now (the cheapest active one when none can),
     * before any buyer fee. fewLeft means at most a fifth of the stock on sale
     * remains. refundUntil is set only for the two time-limited policies. */
    public record TicketSummary(BigDecimal priceFrom, String currencyCode,
            boolean fewLeft, String refundPolicy, Instant refundUntil) {
    }

    /** List/detail item with viewer-dependent engagement flags. soldOut is
     * true for ticketed events with no currently purchasable ticket type;
     * tickets is null for events without active ticket types. */
    public record EventItem(EventRow event, CategoryRow category,
            ParticipantCounts counts, String myRsvp, boolean saved,
            boolean canManage, boolean soldOut, String communityName,
            TicketSummary tickets) {

        EventItem(EventRow event, CategoryRow category, ParticipantCounts counts,
                String myRsvp, boolean saved, boolean canManage, boolean soldOut) {
            this(event, category, counts, myRsvp, saved, canManage, soldOut,
                    null, null);
        }

        public EventItem withCanManage(boolean value) {
            return new EventItem(event, category, counts, myRsvp, saved, value,
                    soldOut, communityName, tickets);
        }
    }

    /** How many events the organiser has published, and whether the viewer
     * follows them. followed is null when there is nobody to follow: the viewer
     * themself, a business-owned event, or a block between the two. */
    public record OrganiserStats(int publishedEvents, Boolean followed) {
    }

    public record EventPage(List<EventItem> items, String nextCursor) {
    }

    public record RsvpResult(String status, ParticipantCounts counts,
            Integer capacity, UUID promotedUserId) {
    }

    public record ParticipantItem(ProfileSummary profile, String rsvpStatus) {
    }

    public record ParticipantPage(List<ParticipantItem> items,
            ParticipantCounts counts, int page, int size) {
    }

    private static final String COLS = "e.id,e.country_id,e.community_id,"
            + "e.visibility_scope::text,e.origin_country_id,e.organizer_id,"
            + "e.owner_user_id,"
            + "e.business_account_id,e.created_by_user_id,e.event_category_id,"
            + "e.country_topic_category_id,e.title,e.description,"
            + "e.event_mode::text,e.starts_at,e.ends_at,e.timezone,"
            + "e.location_name,e.external_url,e.capacity,e.status::text,"
            + "e.published_at,e.cancelled_at,e.cancel_reason,e.created_at,"
            + "e.updated_at,(SELECT em.media_id FROM event_media em"
            + " WHERE em.event_id=e.id AND em.is_cover LIMIT 1) AS cover_media_id,"
            + "e.linked_voice_room_id AS voice_room_id,e.public_listing";

    /** Sold-out flag for list queries — mirrors the buyer-side availability
     * rule: ticketed event with at least one active ticket type and none
     * inside its sales window with stock left. The first EXISTS keeps
     * ticketed events with zero active types from reading as sold out — the
     * detail screen treats those as unticketed. */
    private static final String SOLD_OUT = "(e.is_ticketed"
            + " AND EXISTS(SELECT 1 FROM event_ticket_types tt"
            + " WHERE tt.event_id=e.id AND tt.is_active)"
            + " AND NOT EXISTS(SELECT 1 FROM event_ticket_types tt"
            + " WHERE tt.event_id=e.id AND tt.is_active"
            + " AND tt.sales_start_at<=now() AND tt.sales_end_at>now()"
            + " AND tt.quantity_sold+tt.quantity_reserved<tt.quantity_total))";

    /** SQL for a ticket type (aliased tt) inside its sales window with stock left; it must be active too. */
    public static final String PURCHASABLE = "tt.sales_start_at<=now()"
            + " AND tt.sales_end_at>now()"
            + " AND tt.quantity_sold+tt.quantity_reserved<tt.quantity_total";

    private static EventRow event(java.sql.ResultSet rs, int i)
            throws java.sql.SQLException {
        return new EventRow(rs.getObject("id", UUID.class),
                rs.getObject("country_id", UUID.class),
                rs.getObject("community_id", UUID.class),
                rs.getString("visibility_scope"),
                rs.getObject("origin_country_id", UUID.class),
                rs.getObject("organizer_id", UUID.class),
                rs.getObject("owner_user_id", UUID.class),
                rs.getObject("business_account_id", UUID.class),
                rs.getObject("created_by_user_id", UUID.class),
                rs.getObject("event_category_id", UUID.class),
                rs.getObject("country_topic_category_id", UUID.class),
                rs.getString("title"), rs.getString("description"),
                rs.getString("event_mode"), ts(rs, "starts_at"), ts(rs, "ends_at"),
                rs.getString("timezone"), rs.getString("location_name"),
                rs.getString("external_url"),
                (Integer) rs.getObject("capacity"), rs.getString("status"),
                ts(rs, "published_at"), ts(rs, "cancelled_at"),
                rs.getString("cancel_reason"), ts(rs, "created_at"),
                ts(rs, "updated_at"),
                rs.getObject("cover_media_id", UUID.class),
                rs.getObject("voice_room_id", UUID.class),
                rs.getBoolean("public_listing"));
    }

    private static Instant ts(java.sql.ResultSet rs, String col)
            throws java.sql.SQLException {
        var t = rs.getTimestamp(col);
        return t == null ? null : t.toInstant();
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

    private static int clamp(int size) {
        return size <= 0 ? DEFAULT_PAGE : Math.min(size, MAX_PAGE);
    }

    // =================== categories ===================

    /** Active event categories: global plus country-specific, display order. */
    public List<CategoryRow> categories(UUID countryId) {
        return jdbc.query("SELECT id,country_id,category_key,display_name,"
                        + "sort_order FROM event_categories WHERE is_active"
                        + " AND (country_id IS NULL OR country_id=?)"
                        + " ORDER BY sort_order,display_name",
                (rs, i) -> new CategoryRow(rs.getObject("id", UUID.class),
                        rs.getObject("country_id", UUID.class),
                        rs.getString("category_key"), rs.getString("display_name"),
                        rs.getInt("sort_order")), countryId);
    }

    private CategoryRow requireCategory(UUID categoryId, UUID countryId) {
        return jdbc.query("SELECT id,country_id,category_key,display_name,"
                        + "sort_order FROM event_categories WHERE id=? AND is_active",
                        (rs, i) -> new CategoryRow(rs.getObject("id", UUID.class),
                                rs.getObject("country_id", UUID.class),
                                rs.getString("category_key"),
                                rs.getString("display_name"),
                                rs.getInt("sort_order")), categoryId)
                .stream().findFirst()
                .filter(c -> c.countryId() == null || c.countryId().equals(countryId))
                .orElseThrow(() -> bad("INVALID_CATEGORY"));
    }

    /** Display lookup — tolerant of a category that was deactivated or
     * re-scoped after the event was created; detail must never 400 on it. */
    private CategoryRow categoryForDisplay(UUID categoryId) {
        return jdbc.query("SELECT id,country_id,category_key,display_name,"
                        + "sort_order FROM event_categories WHERE id=?",
                        (rs, i) -> new CategoryRow(rs.getObject("id", UUID.class),
                                rs.getObject("country_id", UUID.class),
                                rs.getString("category_key"),
                                rs.getString("display_name"),
                                rs.getInt("sort_order")), categoryId)
                .stream().findFirst().orElse(null);
    }

    // =================== authorization ===================

    /** True if the actor owns the event personally or through a business
     * workspace with an event-management role. */
    public boolean canManage(UUID actor, EventRow e) {
        if (actor.equals(e.ownerUserId()) || actor.equals(e.organizerId())
                && e.ownerUserId() == null && e.businessAccountId() == null) {
            return true;
        }
        if (e.businessAccountId() != null) {
            // A suspended business keeps no event rights (review P2-13).
            var m = businessAccounts.membership(actor, e.businessAccountId())
                    .filter(v -> "ACTIVE".equals(v.status()));
            return EventAuthorization.canManageEvents(m.map(AccountMembershipView::role)
                    .orElse(null));
        }
        return false;
    }

    /** Visibility rule: community-scope events need active membership in the
     * event's community; country-scope events need a matching current country
     * and origin-scope events a matching profile origin — the country snapshots
     * are the hard boundary and community membership never broadens them.
     * Selected-scope events need active membership in any listed community
     * (the host is always listed). Managers always see their own events,
     * incl. drafts. */
    public boolean canView(UUID viewer, EventRow e) {
        if ("DELETED".equals(e.status())) {
            return false;
        }
        if (canManage(viewer, e)) {
            return true;
        }
        if (!"PUBLISHED".equals(e.status())) {
            return false;
        }
        if ("COMMUNITY".equals(e.visibilityScope())) {
            return e.communityId() != null
                    && community.canAccess(viewer, e.communityId());
        }
        if ("COUNTRY".equals(e.visibilityScope())) {
            var p = identity.profileSummary(viewer).orElse(null);
            return p != null && e.countryId().equals(p.currentCountryId());
        }
        if ("ORIGIN".equals(e.visibilityScope())) {
            var p = identity.profileSummary(viewer).orElse(null);
            return p != null && e.originCountryId() != null
                    && e.originCountryId().equals(p.originCountryId());
        }
        if ("SELECTED_COMMUNITIES".equals(e.visibilityScope())) {
            return targetsMember(viewer, e.id());
        }
        return false;
    }

    /** True when the viewer holds an active membership in any community the
     *  event explicitly targets (event_listing_communities). */
    private boolean targetsMember(UUID viewer, UUID eventId) {
        var memberIds = community.membershipsOf(viewer).stream()
                .map(MembershipView::communityId)
                .collect(Collectors.toSet());
        if (memberIds.isEmpty()) {
            return false;
        }
        String ph = String.join(",", java.util.Collections.nCopies(
                memberIds.size(), "?"));
        var args = new ArrayList<Object>();
        args.add(eventId);
        args.addAll(memberIds);
        return !jdbc.queryForList("SELECT 1 FROM event_listing_communities"
                + " WHERE event_id=? AND community_id IN (" + ph + ") LIMIT 1",
                Integer.class, args.toArray()).isEmpty();
    }

    private EventRow requireEvent(UUID id) {
        return jdbc.query("SELECT " + COLS + " FROM events e WHERE e.id=?",
                        EventService::event, id).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "EVENT_NOT_FOUND"));
    }

    /** Throws EVENT_NOT_FOUND unless the viewer may see the event (ticketing reuse). */
    public void requireViewer(UUID viewer, UUID eventId) {
        requireViewable(viewer, eventId);
    }

    private EventRow requireViewable(UUID viewer, UUID id) {
        var e = requireEvent(id);
        if (!canView(viewer, e)) {
            // Do not reveal community-scoped events to non-members.
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "EVENT_NOT_FOUND");
        }
        return e;
    }

    private EventRow requireManaged(UUID actor, UUID id) {
        var e = requireEvent(id);
        if (!canManage(actor, e)) {
            throw forbidden("NOT_EVENT_ORGANIZER");
        }
        return e;
    }

    /** Managed read with the event row locked FOR UPDATE — for update paths
     * that must serialize with concurrent RSVP transactions. */
    private EventRow requireManagedLocked(UUID actor, UUID id) {
        var e = lockEvent(id);
        if (!canManage(actor, e)) {
            throw forbidden("NOT_EVENT_ORGANIZER");
        }
        return e;
    }

    // =================== creation ===================

    public EventItem create(UUID actor, UUID communityId, String visibilityScope,
            List<UUID> communityIds, UUID categoryId, UUID countryTopicCategoryId,
            String title, String description, String eventMode, Instant startsAt,
            Instant endsAt, String timezone, String locationName,
            String externalUrl, Integer capacity, UUID coverMediaId,
            UUID businessAccountId, boolean draft) {
        return create(actor, communityId, visibilityScope, communityIds,
                categoryId, countryTopicCategoryId, title, description,
                eventMode, startsAt, endsAt, timezone, locationName,
                externalUrl, capacity, coverMediaId, businessAccountId, draft,
                false);
    }

    /** {@code publicListing} opts the event into the unauthenticated public
     * web pages; it needs COUNTRY visibility. */
    @Transactional
    public EventItem create(UUID actor, UUID communityId, String visibilityScope,
            List<UUID> communityIds, UUID categoryId, UUID countryTopicCategoryId,
            String title, String description, String eventMode, Instant startsAt,
            Instant endsAt, String timezone, String locationName,
            String externalUrl, Integer capacity, UUID coverMediaId,
            UUID businessAccountId, boolean draft, boolean publicListing) {
        if (!community.isActiveMember(actor, communityId)) {
            throw forbidden("NOT_A_MEMBER");
        }
        CommunityView c = taxonomy.findCommunityById(communityId).orElseThrow(
                () -> bad("COMMUNITY_NOT_FOUND"));
        if (!c.active()) {
            throw bad("COMMUNITY_INACTIVE");
        }
        if (visibilityScope == null) {
            visibilityScope = "COMMUNITY";
        }
        if (!VISIBILITIES.contains(visibilityScope)) {
            throw bad("INVALID_VISIBILITY");
        }
        if (publicListing && !"COUNTRY".equals(visibilityScope)) {
            throw bad("PUBLIC_REQUIRES_COUNTRY_SCOPE");
        }
        // The explicit audience: the organising community is always listed so a
        // host can never lock its own members out; extra targets require the
        // organiser's active membership — same publish rule as the host itself.
        List<UUID> targets = List.of();
        if ("SELECTED_COMMUNITIES".equals(visibilityScope)) {
            targets = validateTargets(actor, communityId, communityIds);
        } else if (communityIds != null && !communityIds.isEmpty()) {
            throw bad("COMMUNITIES_REQUIRE_SELECTED_SCOPE");
        }
        // ORIGIN snapshots the organising community's origin country — the same
        // derivation as country_id/destination, evaluated at creation.
        UUID originId = "ORIGIN".equals(visibilityScope)
                ? c.originCountryId() : null;
        if (eventMode == null || !MODES.contains(eventMode)) {
            // ONLINE_VOICE references a Diasporum voice room (events.voice_room_id,
            // see V5) and requires the Voice Rooms milestone — still rejected.
            if ("ONLINE_VOICE".equals(eventMode)) {
                throw bad("ONLINE_VOICE_NOT_SUPPORTED");
            }
            throw bad("INVALID_EVENT_MODE");
        }
        validateContent(title, description, eventMode, locationName, externalUrl,
                startsAt, endsAt, timezone, capacity, true);
        var category = requireCategory(categoryId, c.destinationCountryId());
        if (countryTopicCategoryId != null
                && !taxonomy.isCategoryActiveInCountry(countryTopicCategoryId,
                        c.destinationCountryId(), "EVENT")) {
            throw bad("INVALID_COUNTRY_TOPIC");
        }
        AccountMembershipView business = null;
        if (businessAccountId != null) {
            business = EventAuthorization.asEventManager(
                    businessAccounts.membership(actor, businessAccountId)
                            .filter(v -> "ACTIVE".equals(v.status()))
                            .orElse(null));
            if (business == null) {
                throw forbidden("BUSINESS_ROLE_REQUIRED");
            }
        }
        UUID cover = validateCover(coverMediaId, actor);

        UUID id = UUID.randomUUID();
        String status = draft ? "DRAFT" : "PUBLISHED";
        jdbc.update("INSERT INTO events(id,country_id,community_id,"
                        + "visibility_scope,origin_country_id,organizer_id,"
                        + "event_category_id,country_topic_category_id,title,"
                        + "description,event_mode,starts_at,ends_at,timezone,"
                        + "location_name,external_url,capacity,status,"
                        + "published_at,owner_user_id,business_account_id,"
                        + "created_by_user_id,public_listing)"
                        + " VALUES(?,?,?,?::visibility_scope,?,?,?,?,?,?,"
                        + "?::event_mode,?,?,?,?,?,?,?::content_status,?,?,?,?,?)",
                id, c.destinationCountryId(), communityId, visibilityScope,
                originId, actor, categoryId, countryTopicCategoryId, title,
                description, eventMode, Timestamp.from(startsAt),
                endsAt == null ? null : Timestamp.from(endsAt), timezone,
                locationName, externalUrl, capacity, status,
                draft ? null : Timestamp.from(Instant.now()),
                business == null ? actor : null,
                business == null ? null : business.accountId(), actor,
                publicListing);
        for (UUID target : targets) {
            jdbc.update("INSERT INTO event_listing_communities(event_id,"
                    + "community_id) VALUES(?,?)", id, target);
        }
        if (cover != null) {
            jdbc.update("INSERT INTO event_media(event_id,media_id,sort_order,"
                    + "is_cover) VALUES(?,?,0,true)", id, cover);
        }
        return detail(actor, id);
    }

    /**
     * Validates an explicit audience list: non-empty, deduplicated (host
     * first), every target an active community the actor is an active member
     * of. Returns the full listing set — host included — in stable order.
     */
    private List<UUID> validateTargets(UUID actor, UUID hostCommunityId,
            List<UUID> communityIds) {
        if (communityIds == null || communityIds.isEmpty()) {
            throw bad("COMMUNITIES_REQUIRED");
        }
        var targets = new java.util.LinkedHashSet<UUID>();
        targets.add(hostCommunityId);
        for (UUID id : communityIds) {
            if (!targets.add(id)) {
                continue;
            }
            CommunityView t = taxonomy.findCommunityById(id).orElseThrow(
                    () -> bad("COMMUNITY_NOT_FOUND"));
            if (!t.active()) {
                throw bad("COMMUNITY_INACTIVE");
            }
            if (!community.isActiveMember(actor, id)) {
                throw forbidden("NOT_A_MEMBER");
            }
        }
        return List.copyOf(targets);
    }

    private void validateContent(String title, String description, String eventMode,
            String locationName, String externalUrl, Instant startsAt,
            Instant endsAt, String timezone, Integer capacity,
            boolean requireFutureStart) {
        if (title == null || title.trim().isEmpty() || title.trim().length() > 200) {
            throw bad("TITLE_INVALID");
        }
        if (description == null || description.trim().isEmpty()
                || description.trim().length() > 12000) {
            throw bad("DESCRIPTION_INVALID");
        }
        if (startsAt == null) {
            throw bad("STARTS_AT_REQUIRED");
        }
        if (requireFutureStart && startsAt.isBefore(Instant.now())) {
            throw bad("STARTS_AT_IN_PAST");
        }
        if (endsAt != null && endsAt.isBefore(startsAt)) {
            throw bad("ENDS_BEFORE_START");
        }
        if (timezone == null) {
            throw bad("TIMEZONE_REQUIRED");
        }
        try {
            ZoneId.of(timezone);
        } catch (Exception e) {
            throw bad("INVALID_TIMEZONE");
        }
        if (capacity != null && capacity <= 0) {
            throw bad("CAPACITY_INVALID");
        }
        if ("IN_PERSON".equals(eventMode)
                && (locationName == null || locationName.trim().isEmpty())) {
            throw bad("LOCATION_REQUIRED");
        }
        if ("ONLINE_EXTERNAL".equals(eventMode)
                && (externalUrl == null
                        || !externalUrl.matches("(?i)^https?://.+"))) {
            throw bad("EXTERNAL_URL_REQUIRED");
        }
    }

    private UUID validateCover(UUID coverMediaId, UUID owner) {
        if (coverMediaId == null) {
            return null;
        }
        var asset = media.asset(coverMediaId).orElseThrow(
                () -> bad("MEDIA_NOT_FOUND"));
        if (!owner.equals(asset.ownerId())) {
            throw forbidden("MEDIA_NOT_OWNED");
        }
        if (!"READY".equals(asset.status())) {
            throw bad("MEDIA_NOT_READY");
        }
        if (!"EVENT".equals(asset.purpose())) {
            throw bad("MEDIA_WRONG_PURPOSE");
        }
        return coverMediaId;
    }

    // =================== lifecycle ===================

    /**
     * Partial update. Visibility may be switched between COMMUNITY and
     * COUNTRY (see {@link #validateVisibilityChange}). When the organizer
     * raises capacity, waitlisted participants are promoted in FIFO order in
     * this same transaction — the event row is locked FOR UPDATE so the
     * promotion serializes with concurrent RSVP transactions and capacity is
     * never oversold.
     */
    public EventItem update(UUID actor, UUID eventId, String visibilityScope,
            List<UUID> communityIds, String title, String description,
            String eventMode, Instant startsAt,
            Instant endsAt, boolean clearEndsAt, String timezone,
            String locationName, String externalUrl, Integer capacity,
            UUID categoryId, UUID countryTopicCategoryId,
            boolean clearCountryTopic, UUID coverMediaId, boolean clearCover) {
        return update(actor, eventId, visibilityScope, communityIds, title,
                description, eventMode, startsAt, endsAt, clearEndsAt,
                timezone, locationName, externalUrl, capacity, categoryId,
                countryTopicCategoryId, clearCountryTopic, coverMediaId,
                clearCover, null);
    }

    /** {@code publicListing} null keeps the current flag; moving the event off
     * COUNTRY visibility always clears it. */
    @Transactional
    public EventItem update(UUID actor, UUID eventId, String visibilityScope,
            List<UUID> communityIds, String title, String description,
            String eventMode, Instant startsAt,
            Instant endsAt, boolean clearEndsAt, String timezone,
            String locationName, String externalUrl, Integer capacity,
            UUID categoryId, UUID countryTopicCategoryId,
            boolean clearCountryTopic, UUID coverMediaId, boolean clearCover,
            Boolean publicListing) {
        var e = requireManagedLocked(actor, eventId);
        if (e.cancelledAt() != null) {
            throw conflict("EVENT_CANCELLED");
        }
        if ("DELETED".equals(e.status())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "EVENT_NOT_FOUND");
        }
        validateVisibilityChange(actor, e, visibilityScope);
        String newScope = visibilityScope == null
                ? e.visibilityScope() : visibilityScope;
        if (communityIds != null && !"SELECTED_COMMUNITIES".equals(newScope)) {
            throw bad("COMMUNITIES_REQUIRE_SELECTED_SCOPE");
        }
        // Public web listing needs COUNTRY reach; leaving COUNTRY withdraws it.
        boolean newPublic = publicListing != null ? publicListing
                : e.publicListing();
        if (!"COUNTRY".equals(newScope)) {
            if (Boolean.TRUE.equals(publicListing)) {
                throw bad("PUBLIC_REQUIRES_COUNTRY_SCOPE");
            }
            newPublic = false;
        }
        // Switching to an explicit audience always requires a fresh target
        // list; staying on the scope without ids keeps the stored rows.
        List<UUID> targets = null;
        if ("SELECTED_COMMUNITIES".equals(newScope)) {
            if (communityIds != null) {
                targets = validateTargets(actor, e.communityId(), communityIds);
            } else if (!"SELECTED_COMMUNITIES".equals(e.visibilityScope())) {
                throw bad("COMMUNITIES_REQUIRED");
            }
        }
        // ORIGIN needs the snapshot — derive it from the host community when a
        // pre-existing row is re-scoped.
        UUID newOriginId = e.originCountryId();
        if ("ORIGIN".equals(newScope) && newOriginId == null) {
            newOriginId = taxonomy.findCommunityById(e.communityId())
                    .orElseThrow(() -> bad("COMMUNITY_NOT_FOUND"))
                    .originCountryId();
        }
        Instant now = Instant.now();
        // Only a live event is "started"; a stale draft can still be moved.
        boolean started = "PUBLISHED".equals(e.status()) && e.startsAt() != null
                && e.startsAt().isBefore(now);
        boolean reschedules = startsAt != null || endsAt != null || clearEndsAt;
        // Raising capacity only adds spots — never a reason to block an
        // already-started event (waitlisted participants get promoted).
        boolean raisesCapacity = capacity != null
                && (e.capacity() == null || capacity > e.capacity());
        if (started && (reschedules || eventMode != null
                || locationName != null || visibilityScope != null
                || (capacity != null && !raisesCapacity))) {
            throw conflict("EVENT_ALREADY_STARTED");
        }
        String newTitle = title != null ? title : e.title();
        String newDescription = description != null ? description : e.description();
        String newMode = eventMode != null ? eventMode : e.eventMode();
        Instant newStarts = startsAt != null ? startsAt : e.startsAt();
        Instant newEnds = clearEndsAt ? null
                : (endsAt != null ? endsAt : e.endsAt());
        String newTz = timezone != null ? timezone : e.timezone();
        String newLocation = locationName != null ? locationName : e.locationName();
        String newUrl = externalUrl != null ? externalUrl : e.externalUrl();
        Integer newCapacity = capacity != null ? capacity : e.capacity();
        // Clearing an optional field: explicit empty string clears location/URL.
        if (locationName != null && locationName.isBlank()) {
            newLocation = null;
        }
        if (externalUrl != null && externalUrl.isBlank()) {
            newUrl = null;
        }
        if (!MODES.contains(newMode)) {
            if ("ONLINE_VOICE".equals(newMode)) {
                throw bad("ONLINE_VOICE_NOT_SUPPORTED");
            }
            throw bad("INVALID_EVENT_MODE");
        }
        // A moved event must still start in the future; an already-started
        // event keeps its original times when only text fields change.
        validateContent(newTitle, newDescription, newMode, newLocation, newUrl,
                newStarts, newEnds, newTz, newCapacity, reschedules);
        if (newCapacity != null) {
            int going = rsvpCount(e.id(), "GOING");
            if (newCapacity < going) {
                throw conflict("CAPACITY_BELOW_PARTICIPANTS");
            }
        }
        // A category change is re-validated; an event whose category was
        // deactivated after creation stays editable in its other fields.
        UUID newCategory = categoryId != null ? categoryId : e.categoryId();
        if (categoryId != null) {
            requireCategory(categoryId, e.countryId());
        }
        UUID newTopic = clearCountryTopic ? null
                : (countryTopicCategoryId != null ? countryTopicCategoryId
                        : e.countryTopicCategoryId());
        if (newTopic != null && !newTopic.equals(e.countryTopicCategoryId())
                && !taxonomy.isCategoryActiveInCountry(newTopic, e.countryId(),
                        "EVENT")) {
            throw bad("INVALID_COUNTRY_TOPIC");
        }
        jdbc.update("UPDATE events SET title=?,description=?,event_mode=?::event_mode,"
                        + "starts_at=?,ends_at=?,timezone=?,location_name=?,"
                        + "external_url=?,capacity=?,event_category_id=?,"
                        + "country_topic_category_id=?,origin_country_id=?,"
                        + "public_listing=?,"
                        + (visibilityScope == null ? ""
                                : "visibility_scope=?::visibility_scope,")
                        + "updated_at=now() WHERE id=?",
                buildUpdateArgs(eventId, newTitle, newDescription, newMode,
                        newStarts, newEnds, newTz, newLocation, newUrl,
                        newCapacity, newCategory, newTopic, newOriginId,
                        newPublic, visibilityScope));
        // Listing rows mirror the resulting scope exactly: replaced when a
        // fresh list arrives, dropped when the audience stops being explicit.
        if (targets != null) {
            jdbc.update("DELETE FROM event_listing_communities WHERE event_id=?",
                    eventId);
            for (UUID target : targets) {
                jdbc.update("INSERT INTO event_listing_communities(event_id,"
                        + "community_id) VALUES(?,?)", eventId, target);
            }
        } else if (!"SELECTED_COMMUNITIES".equals(newScope)
                && "SELECTED_COMMUNITIES".equals(e.visibilityScope())) {
            jdbc.update("DELETE FROM event_listing_communities WHERE event_id=?",
                    eventId);
        }
        // Capacity increase frees waitlisted spots — promote in FIFO order
        // while seats remain. The row lock held for this transaction keeps
        // concurrent RSVP writers out until the promotion is done.
        if (newCapacity != null && raisesCapacity) {
            notifications.promoted(e,
                    promoteWaitlistToCapacity(eventId, newCapacity));
        }
        // Participants hear about meaningful schedule/venue changes on a
        // published event; content edits and capacity raises are silent.
        if ("PUBLISHED".equals(e.status()) && changedSignificantly(e, newMode,
                newStarts, newEnds, newTz, newLocation, newUrl)) {
            notifications.detailsChanged(e, participantIds(eventId),
                    changeKey(eventId, newMode, newStarts, newEnds, newTz,
                            newLocation, newUrl));
        }
        if (coverMediaId != null || clearCover) {
            replaceCover(eventId, clearCover ? null : coverMediaId, actor);
        }
        return detail(actor, eventId);
    }

    private static boolean changedSignificantly(EventRow e, String newMode,
            Instant newStarts, Instant newEnds, String newTz, String newLocation,
            String newUrl) {
        return !java.util.Objects.equals(e.eventMode(), newMode)
                || !java.util.Objects.equals(e.startsAt(), newStarts)
                || !java.util.Objects.equals(e.endsAt(), newEnds)
                || !java.util.Objects.equals(e.timezone(), newTz)
                || !java.util.Objects.equals(e.locationName(), newLocation)
                || !java.util.Objects.equals(e.externalUrl(), newUrl);
    }

    /** Deterministic per-resulting-state key — a retried identical change is
     * deduplicated, a genuinely different change produces a fresh key. */
    private static String changeKey(UUID eventId, String mode, Instant starts,
            Instant ends, String tz, String location, String url) {
        return "event:" + eventId + ":chg:"
                + Integer.toHexString(java.util.Objects.hash(mode, starts, ends,
                        tz, location, url));
    }

    /** Argument list for the whitelist UPDATE above (visibility optional).
     * Built with explicit adds — several columns are legitimately null, which
     * List.of would reject. */
    private Object[] buildUpdateArgs(UUID eventId, String title,
            String description, String mode, Instant startsAt, Instant endsAt,
            String timezone, String locationName, String externalUrl,
            Integer capacity, UUID categoryId, UUID countryTopicCategoryId,
            UUID originCountryId, boolean publicListing,
            String visibilityScope) {
        List<Object> args = new ArrayList<>();
        args.add(title);
        args.add(description);
        args.add(mode);
        args.add(Timestamp.from(startsAt));
        args.add(endsAt == null ? null : Timestamp.from(endsAt));
        args.add(timezone);
        args.add(locationName);
        args.add(externalUrl);
        args.add(capacity);
        args.add(categoryId);
        args.add(countryTopicCategoryId);
        args.add(originCountryId);
        args.add(publicListing);
        if (visibilityScope != null) {
            args.add(visibilityScope);
        }
        args.add(eventId);
        return args.toArray();
    }

    /**
     * Visibility switch rules: organizer/manager only (caller enforced),
     * before start, and the target scope must be reachable — member-scoped
     * modes (COMMUNITY/SELECTED_COMMUNITIES/ORIGIN) require the actor to
     * remain an active member of the event's organising community, COUNTRY
     * scope requires an event country (set from the community's destination
     * country at creation). Widening is deliberate, at the organizer's
     * request — never beyond it, and drafts stay organizer-only.
     */
    private void validateVisibilityChange(UUID actor, EventRow e,
            String visibilityScope) {
        if (visibilityScope == null || visibilityScope.equals(
                e.visibilityScope())) {
            return;
        }
        if (!VISIBILITIES.contains(visibilityScope)) {
            throw bad("INVALID_VISIBILITY");
        }
        if (e.communityId() != null
                && !"COUNTRY".equals(visibilityScope)
                && !community.isActiveMember(actor, e.communityId())) {
            throw forbidden("NOT_A_MEMBER");
        }
        if ("COUNTRY".equals(visibilityScope) && e.countryId() == null) {
            throw bad("COUNTRY_REQUIRED");
        }
    }

    /** Promote waitlisted participants (FIFO) until capacity is reached. */
    private List<UUID> promoteWaitlistToCapacity(UUID eventId, int capacity) {
        var promoted = new ArrayList<UUID>();
        while (rsvpCount(eventId, "GOING") < capacity) {
            UUID next = promoteFromWaitlist(eventId);
            if (next == null) {
                break;
            }
            promoted.add(next);
        }
        return promoted;
    }

    private UUID currentCover(UUID eventId) {
        var ids = jdbc.queryForList("SELECT media_id FROM event_media"
                + " WHERE event_id=? AND is_cover ORDER BY sort_order LIMIT 1",
                UUID.class, eventId);
        return ids.isEmpty() ? null : ids.get(0);
    }

    private void replaceCover(UUID eventId, UUID coverMediaId, UUID actor) {
        jdbc.update("DELETE FROM event_media WHERE event_id=?", eventId);
        if (coverMediaId != null) {
            UUID cover = validateCover(coverMediaId, actor);
            if (cover != null) {
                jdbc.update("INSERT INTO event_media(event_id,media_id,sort_order,"
                        + "is_cover) VALUES(?,?,0,true)", eventId, cover);
            }
        }
    }

    @Transactional
    public EventItem publish(UUID actor, UUID eventId) {
        var e = requireManagedLocked(actor, eventId);
        if ("DELETED".equals(e.status())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "EVENT_NOT_FOUND");
        }
        if (!"DRAFT".equals(e.status())) {
            throw conflict("EVENT_NOT_DRAFT");
        }
        if (e.startsAt().isBefore(Instant.now())) {
            throw conflict("STARTS_AT_IN_PAST");
        }
        jdbc.update("UPDATE events SET status='PUBLISHED',published_at=now(),"
                + "updated_at=now() WHERE id=?", eventId);
        return detail(actor, eventId);
    }

    @Transactional
    public EventItem cancel(UUID actor, UUID eventId, String reason) {
        var e = requireManagedLocked(actor, eventId);
        if ("DELETED".equals(e.status())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "EVENT_NOT_FOUND");
        }
        if (!"PUBLISHED".equals(e.status())) {
            throw conflict("EVENT_NOT_PUBLISHED");
        }
        if (e.cancelledAt() != null) {
            return detail(actor, eventId);           // idempotent
        }
        if (reason != null && reason.trim().length() > 1000) {
            throw bad("CANCEL_REASON_TOO_LONG");
        }
        // Cancelling refunds every ticket that was not scanned, so it is not
        // possible once the event is over (a day after the start when it has no
        // end time, as for ticket sales). Single orders can still be refunded.
        Instant over = e.endsAt() != null ? e.endsAt()
                : e.startsAt().plus(java.time.Duration.ofHours(24));
        if (!Instant.now().isBefore(over)) {
            throw conflict("EVENT_ENDED");
        }
        jdbc.update("UPDATE events SET cancelled_at=now(),cancel_reason=?,"
                + "updated_at=now() WHERE id=?", reason, eventId);
        // Participants are told inside the same transaction; the actor and
        // other manager-side users are excluded from the fan-out.
        notifications.cancelled(e, participantIds(eventId), reason);
        return detail(actor, eventId);
    }

    /** Soft delete — before start only, and while nobody is GOING/WAITLISTED. */
    @Transactional
    public void delete(UUID actor, UUID eventId) {
        var e = requireManagedLocked(actor, eventId);
        if ("DELETED".equals(e.status())) {
            return;                                   // idempotent
        }
        if (e.startsAt() != null && e.startsAt().isBefore(Instant.now())) {
            throw conflict("EVENT_ALREADY_STARTED");
        }
        int active = rsvpCount(eventId, "GOING")
                + rsvpCount(eventId, "WAITLISTED");
        if (active > 0) {
            throw conflict("EVENT_HAS_PARTICIPANTS");
        }
        // Ticket purchases create no RSVP: an event with sold or in-flight tickets must be
        // cancelled (which refunds buyers), never deleted out from under them.
        Boolean ticketsOutstanding = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM issued_tickets"
                + " WHERE event_id=? AND status IN ('VALID','CHECKED_IN')) OR EXISTS (SELECT 1"
                + " FROM ticket_orders WHERE event_id=? AND status IN ('RESERVED','PAYMENT_PENDING'))",
                Boolean.class, eventId, eventId);
        if (Boolean.TRUE.equals(ticketsOutstanding)) {
            throw conflict("EVENT_HAS_TICKETS");
        }
        jdbc.update("UPDATE events SET status='DELETED',updated_at=now()"
                + " WHERE id=?", eventId);
    }

    // =================== detail / discovery ===================

    public EventItem detail(UUID viewer, UUID eventId) {
        var e = requireViewable(viewer, eventId);
        var category = categoryForDisplay(e.categoryId());
        var counts = counts(eventId);
        var my = myRsvp(viewer, eventId);
        boolean saved = isSaved(viewer, eventId);
        return decorate(List.of(new EventItem(e, category, counts, my, saved,
                canManage(viewer, e), soldOut(eventId)))).get(0);
    }

    /** Adds the community name and ticket summary, one ticket query per page. */
    private List<EventItem> decorate(List<EventItem> items) {
        if (items.isEmpty()) {
            return items;
        }
        var summaries = ticketSummaries(items.stream()
                .map(i -> i.event().id()).toList());
        var names = new HashMap<UUID, String>();
        return items.stream().map(i -> {
            UUID communityId = i.event().communityId();
            String name = communityId == null ? null
                    : names.computeIfAbsent(communityId,
                            id -> taxonomy.findCommunityById(id)
                                    .map(CommunityView::name).orElse(null));
            return new EventItem(i.event(), i.category(), i.counts(),
                    i.myRsvp(), i.saved(), i.canManage(), i.soldOut(), name,
                    summaries.get(i.event().id()));
        }).toList();
    }

    private Map<UUID, TicketSummary> ticketSummaries(List<UUID> eventIds) {
        String ph = String.join(",", java.util.Collections.nCopies(
                eventIds.size(), "?"));
        var out = new HashMap<UUID, TicketSummary>();
        jdbc.query("SELECT e.id,e.starts_at,e.ticket_currency_code,"
                        + "e.refund_policy,e.refund_cutoff_hours,"
                        + "COALESCE(min(tt.price_amount) FILTER (WHERE " + PURCHASABLE
                        + "),min(tt.price_amount)) AS price_from,"
                        + "COALESCE(sum(tt.quantity_total) FILTER (WHERE "
                        + "tt.sales_start_at<=now() AND tt.sales_end_at>now()),0)"
                        + " AS on_sale,"
                        + "COALESCE(sum(tt.quantity_total-tt.quantity_sold"
                        + "-tt.quantity_reserved) FILTER (WHERE " + PURCHASABLE
                        + "),0) AS remaining"
                        + " FROM events e JOIN event_ticket_types tt"
                        + " ON tt.event_id=e.id AND tt.is_active"
                        + " WHERE e.is_ticketed AND e.id IN (" + ph + ")"
                        + " GROUP BY e.id",
                rs -> {
                    long onSale = rs.getLong("on_sale");
                    long remaining = rs.getLong("remaining");
                    Instant starts = ts(rs, "starts_at");
                    String policy = rs.getString("refund_policy");
                    Instant refundUntil = null;
                    if ("REFUND_UNTIL_EVENT".equals(policy)) {
                        refundUntil = starts;
                    } else if ("REFUND_UNTIL_CUTOFF".equals(policy)) {
                        refundUntil = starts.minus(java.time.Duration.ofHours(
                                rs.getInt("refund_cutoff_hours")));
                    }
                    String currency = rs.getString("ticket_currency_code");
                    out.put(rs.getObject("id", UUID.class), new TicketSummary(
                            rs.getBigDecimal("price_from"),
                            currency == null ? null : currency.trim(),
                            remaining > 0 && remaining * 5 <= onSale,
                            policy, refundUntil));
                }, eventIds.toArray());
        return out;
    }

    /** Organiser line on the detail screen; the caller passed the visibility check. */
    public OrganiserStats organiserStats(UUID viewer, EventRow e) {
        boolean business = e.businessAccountId() != null;
        Integer published = jdbc.queryForObject("SELECT count(*) FROM events"
                        + " WHERE status='PUBLISHED' AND cancelled_at IS NULL AND "
                        + (business ? "business_account_id=?"
                                : "organizer_id=? AND business_account_id IS NULL"),
                Integer.class, business ? e.businessAccountId() : e.organizerId());
        Boolean followed = business || viewer.equals(e.organizerId())
                || !social.canInteract(viewer, e.organizerId())
                        ? null : social.isFollowing(viewer, e.organizerId());
        return new OrganiserStats(published == null ? 0 : published, followed);
    }

    /** Per-event sold-out evaluation — same rule as the SOLD_OUT list column. */
    private boolean soldOut(UUID eventId) {
        var flag = jdbc.queryForObject("SELECT " + SOLD_OUT
                + " FROM events e WHERE e.id=?", Boolean.class, eventId);
        return Boolean.TRUE.equals(flag);
    }

    public UUID coverMediaId(UUID eventId) {
        return currentCover(eventId);
    }

    /** Authorized cover download URL — the caller passed the visibility check. */
    public String coverDownloadUrl(UUID viewer, UUID eventId) {
        requireViewable(viewer, eventId);
        UUID cover = currentCover(eventId);
        if (cover == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "COVER_NOT_FOUND");
        }
        return media.authorizedDownloadUrl(cover);
    }

    /**
     * Discovery: non-expired published, non-cancelled events visible to the
     * viewer — country-scope events in the viewer's current country,
     * origin-scope events matching the viewer's profile origin, selected-scope
     * events listing one of the viewer's active memberships, and community
     * events of those memberships. Cursor pagination ordered by starts_at, id.
     */
    public EventPage discover(UUID viewer, UUID communityId, String scope,
            UUID categoryId, UUID topicCategoryId, String mode, String location,
            Instant from, Instant to, String search, String cursor, int size) {
        return discover(viewer, communityId, scope, categoryId, topicCategoryId,
                mode, location, from, to, search, false, cursor, size);
    }

    /** freeOnly keeps ticketed events with a free ticket that can be bought now.
     * Events without ticketing make no price claim, so they never match. */
    public EventPage discover(UUID viewer, UUID communityId, String scope,
            UUID categoryId, UUID topicCategoryId, String mode, String location,
            Instant from, Instant to, String search, boolean freeOnly,
            String cursor, int size) {
        int limit = clamp(size);
        var args = new ArrayList<Object>();
        args.add(viewer);                              // my.user_id / save join
        args.add(viewer);
        String where = " WHERE e.status='PUBLISHED' AND e.cancelled_at IS NULL";
        var profile = identity.profileSummary(viewer).orElse(null);
        var country = profile == null ? null : profile.currentCountryId();
        var origin = profile == null ? null : profile.originCountryId();
        if (communityId != null) {
            if (!community.canAccess(viewer, communityId)) {
                throw forbidden("NOT_A_MEMBER");
            }
            // Community listings still honour the country boundary: members
            // abroad see the community's COMMUNITY events only. Selected-scope
            // events surface wherever the community is listed; origin-scope
            // events reach every community sharing the event's origin.
            where += " AND ((e.community_id=? AND e.visibility_scope='COMMUNITY')";
            args.add(communityId);
            if (country != null) {
                where += " OR (e.community_id=? AND e.visibility_scope='COUNTRY'"
                        + " AND e.country_id=?)";
                args.add(communityId);
                args.add(country);
            }
            where += " OR (e.visibility_scope='SELECTED_COMMUNITIES' AND EXISTS("
                    + "SELECT 1 FROM event_listing_communities el"
                    + " WHERE el.event_id=e.id AND el.community_id=?))";
            args.add(communityId);
            var hostOrigin = taxonomy.findCommunityById(communityId)
                    .map(CommunityView::originCountryId).orElse(null);
            if (hostOrigin != null) {
                where += " OR (e.visibility_scope='ORIGIN'"
                        + " AND e.origin_country_id=?)";
                args.add(hostOrigin);
            }
            where += ")";
        } else {
            var memberships = community.membershipsOf(viewer);
            var parts = new ArrayList<String>();
            if (country != null) {
                parts.add("e.visibility_scope='COUNTRY' AND e.country_id=?");
                args.add(country);
            }
            if (origin != null) {
                parts.add("e.visibility_scope='ORIGIN'"
                        + " AND e.origin_country_id=?");
                args.add(origin);
            }
            if (!memberships.isEmpty()) {
                String ph = String.join(",", java.util.Collections.nCopies(
                        memberships.size(), "?"));
                parts.add("e.visibility_scope='COMMUNITY'"
                        + " AND e.community_id IN (" + ph + ")");
                parts.add("e.visibility_scope='SELECTED_COMMUNITIES' AND EXISTS("
                        + "SELECT 1 FROM event_listing_communities el"
                        + " WHERE el.event_id=e.id AND el.community_id IN ("
                        + ph + "))");
                memberships.forEach(m -> args.add(m.communityId()));
                memberships.forEach(m -> args.add(m.communityId()));
            }
            where += " AND (" + (parts.isEmpty() ? "FALSE"
                    : String.join(" OR ", parts)) + ")";
        }
        if (scope != null && VISIBILITIES.contains(scope)) {
            where += " AND e.visibility_scope=?";
            args.add(scope);
        }
        if (categoryId != null) {
            where += " AND e.event_category_id=?";
            args.add(categoryId);
        }
        if (topicCategoryId != null) {
            where += " AND e.country_topic_category_id=?";
            args.add(topicCategoryId);
        }
        if (mode != null && MODES.contains(mode)) {
            where += " AND e.event_mode=?::event_mode";
            args.add(mode);
        }
        if (location != null && !location.isBlank()) {
            where += " AND e.location_name ILIKE ? ESCAPE '\\'";
            args.add(contains(location));
        }
        Instant effectiveFrom = from != null ? from : Instant.now();
        // An event stays listed until it is over — ends_at when set,
        // otherwise its start instant.
        where += " AND COALESCE(e.ends_at,e.starts_at) >= ?";
        args.add(Timestamp.from(effectiveFrom));
        if (to != null) {
            where += " AND e.starts_at <= ?";
            args.add(Timestamp.from(to));
        }
        if (search != null && !search.isBlank()) {
            where += " AND (e.title ILIKE ? ESCAPE '\\'"
                    + " OR e.description ILIKE ? ESCAPE '\\')";
            args.add(contains(search));
            args.add(contains(search));
        }
        if (freeOnly) {
            where += " AND e.is_ticketed AND EXISTS(SELECT 1 FROM event_ticket_types tt"
                    + " WHERE tt.event_id=e.id AND tt.is_active AND tt.price_amount=0"
                    + " AND " + PURCHASABLE + ")";
        }
        if (cursor != null) {
            var c = decode(cursor);
            where += " AND (e.starts_at,e.id) > (?,?)";
            args.add(Timestamp.from(c.ts()));
            args.add(c.id());
        }
        args.add(limit + 1);
        var rows = jdbc.query("SELECT " + COLS + ",c.id AS cat_id,c.country_id"
                        + " AS cat_country_id,c.category_key,c.display_name,"
                        + "c.sort_order AS cat_sort,"
                        + "(SELECT count(*) FROM event_rsvps r WHERE r.event_id=e.id"
                        + " AND r.status='GOING') AS going_count,"
                        + "(SELECT count(*) FROM event_rsvps r WHERE r.event_id=e.id"
                        + " AND r.status='INTERESTED') AS interested_count,"
                        + "(SELECT count(*) FROM event_rsvps r WHERE r.event_id=e.id"
                        + " AND r.status='WAITLISTED') AS waitlisted_count,"
                        + ATTENDING + " AS attending_count,"
                        + "my.status::text AS my_rsvp,"
                        + "(s.user_id IS NOT NULL) AS saved,"
                        + SOLD_OUT + " AS sold_out"
                        + " FROM events e"
                        + " JOIN event_categories c ON c.id=e.event_category_id"
                        + " LEFT JOIN event_rsvps my ON my.event_id=e.id"
                        + " AND my.user_id=?"
                        + " LEFT JOIN event_saves s ON s.event_id=e.id"
                        + " AND s.user_id=?" + where
                        + " ORDER BY e.starts_at,e.id LIMIT ?",
                (rs, i) -> new Listed(event(rs, i), cat(rs), counts(rs),
                        rs.getString("my_rsvp"), rs.getBoolean("saved"),
                        rs.getBoolean("sold_out")),
                args.toArray());
        return page(rows, limit);
    }

    /** Community-specific listing — membership enforced; country-scope rows
     * remain restricted to viewers in the event's country. */
    public EventPage communityEvents(UUID viewer, UUID communityId,
            String cursor, int size) {
        return discover(viewer, communityId, null, null, null, null, null, null,
                null, null, cursor, size);
    }

    /** The explicit audience of a SELECTED_COMMUNITIES event — host first.
     *  Empty for every other scope; names resolve through the taxonomy API so
     *  this module never touches the communities table. */
    public List<CommunityView> targetCommunities(UUID eventId) {
        var ids = jdbc.queryForList("SELECT community_id"
                        + " FROM event_listing_communities WHERE event_id=?"
                        + " ORDER BY created_at,community_id",
                UUID.class, eventId);
        return ids.stream()
                .map(id -> taxonomy.findCommunityById(id).orElse(null))
                .filter(java.util.Objects::nonNull)
                .toList();
    }

    private record Listed(EventRow event, CategoryRow category,
            ParticipantCounts counts, String myRsvp, boolean saved,
            boolean soldOut) {
    }

    private EventPage page(List<Listed> rows, int limit) {
        String next = null;
        if (rows.size() > limit) {
            rows = new ArrayList<>(rows.subList(0, limit));
            var last = rows.get(rows.size() - 1);
            next = encode(last.event().startsAt(), last.event().id());
        }
        return new EventPage(decorate(rows.stream()
                .map(r -> new EventItem(r.event(), r.category(), r.counts(),
                        r.myRsvp(), r.saved(), false, r.soldOut()))
                .toList()), next);
    }

    private static CategoryRow cat(java.sql.ResultSet rs)
            throws java.sql.SQLException {
        return new CategoryRow(rs.getObject("cat_id", UUID.class),
                rs.getObject("cat_country_id", UUID.class),
                rs.getString("category_key"), rs.getString("display_name"),
                rs.getInt("cat_sort"));
    }

    private static ParticipantCounts counts(java.sql.ResultSet rs)
            throws java.sql.SQLException {
        return new ParticipantCounts(rs.getInt("going_count"),
                rs.getInt("interested_count"), rs.getInt("waitlisted_count"),
                rs.getInt("attending_count"));
    }

    private static String encode(Instant ts, UUID id) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(
                (ts + "|" + id).getBytes());
    }

    private record CursorParts(Instant ts, UUID id) {
    }

    private static CursorParts decode(String cursor) {
        try {
            var parts = new String(Base64.getUrlDecoder().decode(cursor))
                    .split("\\|");
            if (parts.length != 2) {
                throw bad("INVALID_CURSOR");
            }
            return new CursorParts(Instant.parse(parts[0]), UUID.fromString(parts[1]));
        } catch (IllegalArgumentException | NullPointerException e) {
            throw bad("INVALID_CURSOR");
        }
    }

    // =================== RSVP / capacity / waitlist ===================

    /**
     * Set the caller's RSVP. GOING beyond capacity is automatically placed on
     * the waitlist; leaving GOING (NOT_GOING or removal) promotes the earliest
     * waitlisted participant. The event row is locked FOR UPDATE so concurrent
     * RSVP transactions serialize and capacity is never oversold.
     */
    @Transactional
    public RsvpResult setRsvp(UUID userId, UUID eventId, String status) {
        if (status == null || !RSVP_INPUTS.contains(status)) {
            throw bad("INVALID_RSVP_STATUS");
        }
        EventRow e = lockEvent(eventId);
        if (!canView(userId, e)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "EVENT_NOT_FOUND");
        }
        if (e.cancelledAt() != null) {
            throw conflict("EVENT_CANCELLED");
        }
        // Drafts (manager-visible) reject RSVP too — only published counts.
        if (!"PUBLISHED".equals(e.status())) {
            throw conflict("EVENT_NOT_PUBLISHED");
        }
        if (e.startsAt().isBefore(Instant.now())) {
            throw conflict("EVENT_ALREADY_STARTED");
        }
        String previous = myRsvp(userId, eventId);
        String assigned = status;
        if ("GOING".equals(status) && e.capacity() != null
                && !"GOING".equals(previous)) {
            int going = rsvpCount(eventId, "GOING");
            if (going >= e.capacity()) {
                assigned = "WAITLISTED";
            }
        }
        jdbc.update("INSERT INTO event_rsvps(event_id,user_id,status)"
                        + " VALUES(?,?,?::rsvp_status) ON CONFLICT (event_id,user_id)"
                        + " DO UPDATE SET status=EXCLUDED.status,updated_at=now()",
                eventId, userId, assigned);
        UUID promoted = null;
        if ("GOING".equals(previous) && !"GOING".equals(assigned)) {
            promoted = promoteFromWaitlist(eventId);
            if (promoted != null) {
                notifications.promoted(e, List.of(promoted));
            }
        }
        if (!assigned.equals(previous)) {
            notifications.rsvpChanged(e, userId, previous, assigned,
                    participantName(userId));
        }
        return new RsvpResult(assigned, counts(eventId), e.capacity(), promoted);
    }

    /** Remove the participation record entirely (also frees a spot). */
    @Transactional
    public RsvpResult removeRsvp(UUID userId, UUID eventId) {
        EventRow e = lockEvent(eventId);
        if (!canView(userId, e)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "EVENT_NOT_FOUND");
        }
        String previous = myRsvp(userId, eventId);
        if (previous == null) {
            return new RsvpResult(null, counts(eventId), e.capacity(), null);
        }
        jdbc.update("DELETE FROM event_rsvps WHERE event_id=? AND user_id=?",
                eventId, userId);
        UUID promoted = "GOING".equals(previous) ? promoteFromWaitlist(eventId)
                : null;
        if (promoted != null) {
            notifications.promoted(e, List.of(promoted));
        }
        return new RsvpResult(null, counts(eventId), e.capacity(), promoted);
    }

    /** Active participant user ids (GOING/INTERESTED/WAITLISTED) — fan-out
     * target set for cancellation/change notifications. */
    private List<UUID> participantIds(UUID eventId) {
        return jdbc.queryForList("SELECT user_id FROM event_rsvps"
                        + " WHERE event_id=? AND status IN"
                        + " ('GOING','INTERESTED','WAITLISTED')",
                UUID.class, eventId);
    }

    /** Display name for notification bodies; falls back to a neutral label. */
    private String participantName(UUID userId) {
        return identity.profileSummary(userId)
                .map(p -> p.displayName() != null && !p.displayName().isBlank()
                        ? p.displayName()
                        : p.username() != null ? "@" + p.username()
                                : "A participant")
                .orElse("A participant");
    }

    private EventRow lockEvent(UUID eventId) {
        return jdbc.query("SELECT " + COLS + " FROM events e WHERE e.id=?"
                        + " FOR UPDATE", EventService::event, eventId)
                .stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "EVENT_NOT_FOUND"));
    }

    /** Promote the earliest WAITLISTED participant to GOING, if any. */
    private UUID promoteFromWaitlist(UUID eventId) {
        var next = jdbc.query("SELECT user_id FROM event_rsvps WHERE event_id=?"
                        + " AND status='WAITLISTED' ORDER BY updated_at,user_id"
                        + " LIMIT 1", (rs, i) -> rs.getObject("user_id", UUID.class),
                eventId);
        if (next.isEmpty()) {
            return null;
        }
        UUID promoted = next.get(0);
        jdbc.update("UPDATE event_rsvps SET status='GOING',updated_at=now()"
                + " WHERE event_id=? AND user_id=?", eventId, promoted);
        return promoted;
    }

    private int rsvpCount(UUID eventId, String status) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM event_rsvps"
                + " WHERE event_id=? AND status=?::rsvp_status", Integer.class,
                eventId, status);
        return n == null ? 0 : n;
    }

    public ParticipantCounts counts(UUID eventId) {
        Map<String, Integer> byStatus = jdbc.query(
                "SELECT status::text AS s,count(*) AS n FROM event_rsvps"
                        + " WHERE event_id=? GROUP BY status::text",
                (rs, i) -> Map.entry(rs.getString("s"), rs.getInt("n")), eventId)
                .stream().collect(Collectors.toMap(Map.Entry::getKey,
                        Map.Entry::getValue));
        return new ParticipantCounts(
                byStatus.getOrDefault("GOING", 0),
                byStatus.getOrDefault("INTERESTED", 0),
                byStatus.getOrDefault("WAITLISTED", 0),
                attending(eventId));
    }

    private int attending(UUID eventId) {
        Integer n = jdbc.queryForObject("SELECT " + ATTENDING
                + " FROM events e WHERE e.id=?", Integer.class, eventId);
        return n == null ? 0 : n;
    }

    private String myRsvp(UUID userId, UUID eventId) {
        var list = jdbc.queryForList("SELECT status::text FROM event_rsvps"
                + " WHERE event_id=? AND user_id=?", String.class, eventId, userId);
        return list.isEmpty() ? null : list.get(0);
    }

    /**
     * Participant identities are visible only to viewers who can already see
     * the event; users blocked in either direction are hidden.
     */
    public ParticipantPage participants(UUID viewer, UUID eventId,
            String status, int page, int size) {
        var e = requireViewable(viewer, eventId);
        size = clamp(size);
        page = Math.max(page, 0);
        var args = new ArrayList<Object>();
        args.add(eventId);
        String where = " WHERE r.event_id=?";
        // People who said they are not going are not participants; only the
        // organiser's team may ask for that list explicitly.
        if ("NOT_GOING".equals(status)) {
            where += canManage(viewer, e)
                    ? " AND r.status='NOT_GOING'::rsvp_status" : " AND FALSE";
        } else if (status != null && (RSVP_INPUTS.contains(status)
                || "WAITLISTED".equals(status))) {
            where += " AND r.status=?::rsvp_status";
            args.add(status);
        } else {
            where += " AND r.status<>'NOT_GOING'::rsvp_status";
        }
        args.add(size);
        args.add(page * size);
        var rows = jdbc.query("SELECT r.user_id,r.status::text,r.updated_at"
                        + " FROM event_rsvps r" + where
                        + " ORDER BY r.updated_at,r.user_id LIMIT ? OFFSET ?",
                (rs, i) -> new RsvpRow(rs.getObject("user_id", UUID.class),
                        rs.getString("status")), args.toArray());
        var ids = rows.stream().map(RsvpRow::userId).toList();
        var hidden = ids.isEmpty() ? Set.<UUID>of()
                : social.blockedWith(viewer, ids);
        var visibleIds = ids.stream().filter(id -> !hidden.contains(id)).toList();
        var showCity = identity.usersShowingCity(visibleIds);
        // A participant list shows who is coming, not their bio, and their
        // city only when they chose to share it.
        var byId = identity.profileSummaries(visibleIds).stream()
                .map(p -> scrub(p, showCity.contains(p.id()), false))
                .collect(Collectors.toMap(ProfileSummary::id, p -> p,
                        (a, b) -> a));
        List<ParticipantItem> items = new ArrayList<>();
        for (RsvpRow r : rows) {
            var p = byId.get(r.userId());
            if (p != null) {
                items.add(new ParticipantItem(p, r.status()));
            }
        }
        return new ParticipantPage(items, counts(eventId), page, size);
    }

    private record RsvpRow(UUID userId, String status) {
    }

    /** Copy of a profile summary without the fields its owner keeps private. */
    private static ProfileSummary scrub(ProfileSummary p, boolean showCity,
            boolean keepBio) {
        return new ProfileSummary(p.id(), p.username(), p.displayName(),
                p.accountStatus(), p.profileCompleted(), p.originCountryId(),
                p.currentCountryId(), p.avatarMediaId(),
                keepBio ? p.bio() : null, showCity ? p.city() : null);
    }

    // =================== saves ===================

    @Transactional
    public void save(UUID userId, UUID eventId) {
        requireViewable(userId, eventId);
        try {
            jdbc.update("INSERT INTO event_saves(user_id,event_id) VALUES(?,?)",
                    userId, eventId);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            // idempotent — already saved
        }
    }

    @Transactional
    public void unsave(UUID userId, UUID eventId) {
        jdbc.update("DELETE FROM event_saves WHERE user_id=? AND event_id=?",
                userId, eventId);
    }

    private boolean isSaved(UUID userId, UUID eventId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM event_saves"
                + " WHERE user_id=? AND event_id=?", Integer.class, userId, eventId);
        return n != null && n > 0;
    }

    /**
     * Saved events, newest save first. The listing honours the same
     * authorisation rules as event detail: rows the viewer can no longer see
     * (lost membership, moved country, unshared draft) are filtered out;
     * deleted events are excluded; cancelled-but-visible events stay listed.
     */
    public Map<String, Object> savedEvents(UUID viewer, int page, int size) {
        size = clamp(size);
        page = Math.max(page, 0);
        var args = new ArrayList<Object>();
        args.add(viewer);                              // my_rsvp join
        args.add(viewer);                              // s.user_id
        args.add(viewer);                              // owner/organizer/creator
        args.add(viewer);
        args.add(viewer);
        var accounts = businessAccounts.membershipsOf(viewer).stream()
                .map(AccountMembershipView::accountId).toList();
        String businessFilter = "FALSE";
        if (!accounts.isEmpty()) {
            businessFilter = "e.business_account_id IN ("
                    + String.join(",", java.util.Collections.nCopies(
                            accounts.size(), "?")) + ")";
            accounts.forEach(args::add);
        }
        var memberships = community.membershipsOf(viewer);
        String communityFilter = "FALSE";
        if (!memberships.isEmpty()) {
            String ph = String.join(",", java.util.Collections.nCopies(
                    memberships.size(), "?"));
            communityFilter = "(e.visibility_scope='COMMUNITY'"
                    + " AND e.community_id IN (" + ph + "))"
                    + " OR (e.visibility_scope='SELECTED_COMMUNITIES'"
                    + " AND EXISTS (SELECT 1 FROM event_listing_communities el"
                    + " WHERE el.event_id=e.id AND el.community_id IN (" + ph
                    + ")))";
            memberships.forEach(m -> args.add(m.communityId()));
            memberships.forEach(m -> args.add(m.communityId()));
        }
        var profile = identity.profileSummary(viewer).orElse(null);
        var country = profile == null ? null : profile.currentCountryId();
        var origin = profile == null ? null : profile.originCountryId();
        String countryFilter = "FALSE";
        if (country != null) {
            countryFilter = "(e.visibility_scope='COUNTRY' AND e.country_id=?)";
            args.add(country);
        }
        String originFilter = "FALSE";
        if (origin != null) {
            originFilter = "(e.visibility_scope='ORIGIN'"
                    + " AND e.origin_country_id=?)";
            args.add(origin);
        }
        args.add(size);
        args.add(page * size);
        var rows = jdbc.query("SELECT " + COLS + ",c.id AS cat_id,"
                        + "c.country_id AS cat_country_id,c.category_key,"
                        + "c.display_name,c.sort_order AS cat_sort,"
                        + "(SELECT count(*) FROM event_rsvps r WHERE r.event_id=e.id"
                        + " AND r.status='GOING') AS going_count,"
                        + "(SELECT count(*) FROM event_rsvps r WHERE r.event_id=e.id"
                        + " AND r.status='INTERESTED') AS interested_count,"
                        + "(SELECT count(*) FROM event_rsvps r WHERE r.event_id=e.id"
                        + " AND r.status='WAITLISTED') AS waitlisted_count,"
                        + ATTENDING + " AS attending_count,"
                        + "my.status::text AS my_rsvp,"
                        + "TRUE AS saved," + SOLD_OUT + " AS sold_out"
                        + " FROM event_saves s"
                        + " JOIN events e ON e.id=s.event_id"
                        + " JOIN event_categories c ON c.id=e.event_category_id"
                        + " LEFT JOIN event_rsvps my ON my.event_id=e.id"
                        + " AND my.user_id=?"
                        + " WHERE s.user_id=? AND e.status<>'DELETED' AND ("
                        + "e.owner_user_id=? OR e.organizer_id=?"
                        + " OR e.created_by_user_id=? OR " + businessFilter
                        + " OR (e.status='PUBLISHED' AND (" + communityFilter
                        + " OR " + countryFilter + " OR " + originFilter
                        + ")))"
                        + " ORDER BY s.created_at DESC,s.event_id DESC"
                        + " LIMIT ? OFFSET ?",
                (rs, i) -> new Listed(event(rs, i), cat(rs), counts(rs),
                        rs.getString("my_rsvp"), true,
                        rs.getBoolean("sold_out")),
                args.toArray());
        return Map.of("items", decorate(rows.stream()
                // The SQL predicate is a superset; canView applies the exact
                // rule (manager roles, country match, membership state).
                .filter(r -> canView(viewer, r.event()))
                .map(r -> new EventItem(r.event(), r.category(), r.counts(),
                        r.myRsvp(), true, canManage(viewer, r.event()),
                        r.soldOut()))
                .toList()), "page", page, "size", size);
    }

    /** ILIKE pattern for "contains this text"; % and _ are matched as typed. */
    private static String contains(String text) {
        return "%" + text.trim().replace("\\", "\\\\").replace("%", "\\%")
                .replace("_", "\\_") + "%";
    }

    // =================== my events ===================

    /** role=organized (created/managed) or participating (active RSVP). */
    public Map<String, Object> myEvents(UUID viewer, String role, int page,
            int size) {
        size = clamp(size);
        page = Math.max(page, 0);
        boolean participating = "participating".equalsIgnoreCase(role);
        // Placeholders in SQL order: join r.user_id first, then WHERE literals.
        var args = new ArrayList<Object>();
        args.add(viewer);                              // LEFT JOIN r.user_id=?
        String scope;
        if (participating) {
            scope = " JOIN event_rsvps r ON r.event_id=e.id AND r.user_id=?"
                    + " AND r.status IN ('GOING','INTERESTED','WAITLISTED')";
        } else {
            var accounts = businessAccounts.membershipsOf(viewer).stream()
                    .map(AccountMembershipView::accountId).toList();
            String businessFilter;
            if (accounts.isEmpty()) {
                businessFilter = "FALSE";
            } else {
                String ph = String.join(",", java.util.Collections.nCopies(
                        accounts.size(), "?"));
                businessFilter = "e.business_account_id IN (" + ph + ")";
            }
            // WHERE placeholders: owner, created_by, organizer, business ids.
            args.add(viewer);
            args.add(viewer);
            args.add(viewer);
            accounts.forEach(args::add);
            scope = " LEFT JOIN event_rsvps r ON r.event_id=e.id AND r.user_id=?"
                    + " WHERE (e.owner_user_id=? OR e.created_by_user_id=?"
                    + " OR e.organizer_id=? OR " + businessFilter + ")"
                    + " AND e.status<>'DELETED'";
        }
        args.add(size);
        args.add(page * size);
        var rows = jdbc.query("SELECT " + COLS + ",c.id AS cat_id,"
                        + "c.country_id AS cat_country_id,c.category_key,"
                        + "c.display_name,c.sort_order AS cat_sort,"
                        + "(SELECT count(*) FROM event_rsvps rr WHERE rr.event_id=e.id"
                        + " AND rr.status='GOING') AS going_count,"
                        + "(SELECT count(*) FROM event_rsvps rr WHERE rr.event_id=e.id"
                        + " AND rr.status='INTERESTED') AS interested_count,"
                        + "(SELECT count(*) FROM event_rsvps rr WHERE rr.event_id=e.id"
                        + " AND rr.status='WAITLISTED') AS waitlisted_count,"
                        + ATTENDING + " AS attending_count,"
                        + (participating ? "r.status::text AS my_rsvp"
                                : "NULL AS my_rsvp")
                        + ",FALSE AS saved," + SOLD_OUT + " AS sold_out"
                        + " FROM events e"
                        + " JOIN event_categories c ON c.id=e.event_category_id"
                        + scope
                        + (participating ? " WHERE e.status<>'DELETED'" : "")
                        // What is still ahead first, soonest first; then what
                        // is over, most recent first.
                        + " ORDER BY (COALESCE(e.ends_at,e.starts_at) < now()),"
                        + "CASE WHEN COALESCE(e.ends_at,e.starts_at) >= now()"
                        + " THEN e.starts_at END,e.starts_at DESC,e.id"
                        + " LIMIT ? OFFSET ?",
                (rs, i) -> new Listed(event(rs, i), cat(rs), counts(rs),
                        rs.getString("my_rsvp"), rs.getBoolean("saved"),
                        rs.getBoolean("sold_out")),
                args.toArray());
        return Map.of("items", decorate(rows.stream()
                .map(r -> new EventItem(r.event(), r.category(), r.counts(),
                        r.myRsvp(), isSaved(viewer, r.event().id()),
                        canManage(viewer, r.event()), r.soldOut()))
                .toList()), "page", page, "size", size);
    }

    // =================== reporting ===================

    /** Report intake is delegated to the shared moderation boundary — the
     * events module only authorizes target visibility first. */
    @Transactional
    public UUID report(UUID reporter, UUID eventId, String reason, String details) {
        var e = requireViewable(reporter, eventId);
        return moderation.report(reporter, "EVENT", eventId, e.countryId(),
                e.communityId(), reason, details);
    }

    // =================== organizer helpers ===================

    /** Organizer display summary for detail responses. */
    public Optional<ProfileSummary> organizer(UUID eventId) {
        var e = requireEvent(eventId);
        if (e.businessAccountId() != null) {
            // Business events identify as the business, never as the staff
            // member who happened to create them.
            return Optional.empty();
        }
        return identity.profileSummary(e.organizerId())
                .map(p -> scrub(p, !identity.usersShowingCity(
                        List.of(p.id())).isEmpty(), true));
    }

    /** What a viewer may learn about who is behind the event: staff
     * identities of business events stay with the organising team. */
    public EventRow redactFor(UUID viewer, EventRow e) {
        if (e.businessAccountId() == null || canManage(viewer, e)) {
            return e;
        }
        return new EventRow(e.id(), e.countryId(), e.communityId(),
                e.visibilityScope(), e.originCountryId(), null, null,
                e.businessAccountId(), null, e.categoryId(),
                e.countryTopicCategoryId(), e.title(), e.description(),
                e.eventMode(), e.startsAt(), e.endsAt(), e.timezone(),
                e.locationName(), e.externalUrl(), e.capacity(), e.status(),
                e.publishedAt(), e.cancelledAt(), e.cancelReason(),
                e.createdAt(), e.updatedAt(), e.coverMediaId(),
                e.voiceRoomId(), e.publicListing());
    }

    /** Business account name for detail responses, when business-owned. */
    public Optional<String> businessAccountName(UUID eventId) {
        var e = requireEvent(eventId);
        if (e.businessAccountId() == null) {
            return Optional.empty();
        }
        return businessAccounts.accountSummary(e.businessAccountId())
                .map(BusinessAccountsApi.BusinessAccountSummary::accountName);
    }

    /** Categories the user has referenced (used by tests/debug listings). */
    public List<CategoryRow> allCategories() {
        return jdbc.query("SELECT id,country_id,category_key,display_name,"
                + "sort_order FROM event_categories ORDER BY sort_order",
                (rs, i) -> new CategoryRow(rs.getObject("id", UUID.class),
                        rs.getObject("country_id", UUID.class),
                        rs.getString("category_key"), rs.getString("display_name"),
                        rs.getInt("sort_order")));
    }
}
