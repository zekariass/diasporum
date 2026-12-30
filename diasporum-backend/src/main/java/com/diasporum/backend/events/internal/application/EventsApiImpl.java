package com.diasporum.backend.events.internal.application;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.events.EventsApi;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CommunityView;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Implementation of the events module's public API. Cross-module read
 * projections only — the lifecycle endpoints in {@link EventService} remain
 * the module's internal surface.
 */
@Service
public class EventsApiImpl implements EventsApi {

    /** Hard cap on the eligible-event scan merged into a community feed. A
     *  community's upcoming/recent events are naturally small; the cap only
     *  guards against pathological volume. */
    private static final int FEED_SCAN_CAP = 200;

    /** Purchasable-ticket probe — mirrors the buyer-side availability rule:
     *  an active ticket type inside its sales window with stock left. */
    private static final String TICKETS_AVAILABLE = "(e.is_ticketed AND EXISTS("
            + "SELECT 1 FROM event_ticket_types tt WHERE tt.event_id=e.id"
            + " AND tt.is_active AND tt.sales_start_at<=now()"
            + " AND tt.sales_end_at>now()"
            + " AND tt.quantity_sold+tt.quantity_reserved<tt.quantity_total))";

    /** Sold-out flag — mirrors the detail screen's rule: ticketed event that
     *  has at least one active ticket type but none currently purchasable
     *  (inside its sales window with stock left). Without the first EXISTS,
     *  ticketed events with zero active types read as sold out here while the
     *  detail screen treats them as unticketed. */
    private static final String SOLD_OUT = "(e.is_ticketed"
            + " AND EXISTS(SELECT 1 FROM event_ticket_types tt"
            + " WHERE tt.event_id=e.id AND tt.is_active)"
            + " AND NOT EXISTS(SELECT 1 FROM event_ticket_types tt"
            + " WHERE tt.event_id=e.id AND tt.is_active"
            + " AND tt.sales_start_at<=now() AND tt.sales_end_at>now()"
            + " AND tt.quantity_sold+tt.quantity_reserved<tt.quantity_total))";

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;
    private final TaxonomyApi taxonomy;
    private final BusinessAccountsApi businessAccounts;

    public EventsApiImpl(JdbcTemplate jdbc, IdentityApi identity,
            TaxonomyApi taxonomy, BusinessAccountsApi businessAccounts) {
        this.jdbc = jdbc;
        this.identity = identity;
        this.taxonomy = taxonomy;
        this.businessAccounts = businessAccounts;
    }

    @Override
    @Transactional(readOnly = true)
    public List<EventFeedRef> communityFeedEvents(UUID viewer,
            UUID communityId, int limit) {
        int cap = Math.min(Math.max(limit, 1), FEED_SCAN_CAP);
        var args = new ArrayList<Object>();
        // Feed events mirror community-scoped discovery but ALSO include
        // cancelled events (rendered with a badge) and recently-ended ones
        // (a feed is a timeline, not a pure discovery list).
        String where = " WHERE e.status='PUBLISHED'"
                + " AND COALESCE(e.ends_at,e.starts_at) >= now() - interval '7 days'"
                + " AND ((e.community_id=? AND e.visibility_scope='COMMUNITY')";
        args.add(communityId);
        var profile = identity.profileSummary(viewer).orElse(null);
        var country = profile == null ? null : profile.currentCountryId();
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
        args.add(cap);
        return jdbc.query("SELECT e.id, GREATEST(COALESCE(e.published_at,"
                        + "e.created_at), e.updated_at) AS sort_ts"
                        + " FROM events e" + where
                        + " ORDER BY sort_ts DESC, e.id DESC LIMIT ?",
                (rs, i) -> new EventFeedRef(rs.getObject("id", UUID.class),
                        rs.getTimestamp("sort_ts").toInstant()),
                args.toArray());
    }

    @Override
    @Transactional(readOnly = true)
    public Map<UUID, String> myRsvps(UUID viewer, Collection<UUID> eventIds) {
        if (eventIds == null || eventIds.isEmpty()) {
            return Map.of();
        }
        var args = new ArrayList<Object>();
        args.add(viewer);
        args.addAll(eventIds);
        String ph = eventIds.stream().map(x -> "?::uuid")
                .collect(Collectors.joining(","));
        var out = new HashMap<UUID, String>();
        jdbc.query("SELECT event_id, status::text FROM event_rsvps"
                        + " WHERE user_id=? AND event_id IN (" + ph + ")",
                rs -> {
                    out.put(rs.getObject("event_id", UUID.class),
                            rs.getString("status"));
                }, args.toArray());
        return out;
    }

    @Override
    @Transactional(readOnly = true)
    public List<EventSummary> eventSummaries(Collection<UUID> eventIds) {
        if (eventIds == null || eventIds.isEmpty()) {
            return List.of();
        }
        var ids = eventIds.stream().distinct().toList();
        String ph = ids.stream().map(x -> "?::uuid")
                .collect(Collectors.joining(","));
        record Row(UUID id, UUID communityId, String title, String description,
                Instant startsAt, Instant endsAt, String timezone,
                String eventMode, String locationName, String status,
                boolean cancelled, UUID coverMediaId, UUID organizerId,
                UUID businessAccountId, String categoryDisplayName,
                int rsvpCount, int interestedCount, int attendingCount,
                boolean ticketsAvailable, boolean soldOut) {
        }
        var rows = jdbc.query("SELECT e.id,e.community_id,e.title,e.description,"
                        + "e.starts_at,e.ends_at,e.timezone,e.event_mode::text,"
                        + "e.location_name,e.status::text,"
                        + "(e.cancelled_at IS NOT NULL) AS cancelled,"
                        + "(SELECT em.media_id FROM event_media em"
                        + " WHERE em.event_id=e.id AND em.is_cover LIMIT 1)"
                        + " AS cover_media_id,"
                        + "e.organizer_id,e.business_account_id,"
                        + "cat.display_name AS category_display_name,"
                        + "(SELECT count(*) FROM event_rsvps r"
                        + " WHERE r.event_id=e.id AND r.status='GOING')"
                        + " AS rsvp_count,"
                        + "(SELECT count(*) FROM event_rsvps r"
                        + " WHERE r.event_id=e.id AND r.status='INTERESTED')"
                        + " AS interested_count,"
                        + EventService.ATTENDING + " AS attending_count,"
                        + TICKETS_AVAILABLE + " AS tickets_available,"
                        + SOLD_OUT + " AS sold_out"
                        + " FROM events e"
                        + " JOIN event_categories cat ON cat.id=e.event_category_id"
                        + " WHERE e.id IN (" + ph + ")"
                        + " AND e.status='PUBLISHED'",
                (rs, i) -> new Row(rs.getObject("id", UUID.class),
                        rs.getObject("community_id", UUID.class),
                        rs.getString("title"), rs.getString("description"),
                        rs.getTimestamp("starts_at").toInstant(),
                        rs.getTimestamp("ends_at") == null ? null
                                : rs.getTimestamp("ends_at").toInstant(),
                        rs.getString("timezone"), rs.getString("event_mode"),
                        rs.getString("location_name"), rs.getString("status"),
                        rs.getBoolean("cancelled"),
                        rs.getObject("cover_media_id", UUID.class),
                        rs.getObject("organizer_id", UUID.class),
                        rs.getObject("business_account_id", UUID.class),
                        rs.getString("category_display_name"),
                        rs.getInt("rsvp_count"),
                        rs.getInt("interested_count"),
                        rs.getInt("attending_count"),
                        rs.getBoolean("tickets_available"),
                        rs.getBoolean("sold_out")),
                ids.toArray());
        // Business-organized events identify as the business, never as the
        // staff member who published them; personal events use the profile.
        var businessIds = rows.stream().map(Row::businessAccountId)
                .filter(java.util.Objects::nonNull).toList();
        Map<UUID, BusinessAccountsApi.BusinessAccountSummary> businesses =
                businessAccounts.accountSummaries(businessIds);
        var personalIds = rows.stream()
                .filter(r -> r.businessAccountId() == null
                        || !businesses.containsKey(r.businessAccountId()))
                .map(Row::organizerId).toList();
        Map<UUID, ProfileSummary> organizers = identity.profileSummaries(
                        personalIds).stream()
                .collect(Collectors.toMap(ProfileSummary::id, p -> p));
        return rows.stream()
                .map(r -> {
                    var business = r.businessAccountId() == null ? null
                            : businesses.get(r.businessAccountId());
                    var org = organizers.get(r.organizerId());
                    boolean isBusiness = business != null;
                    String displayName = isBusiness ? business.accountName()
                            : org == null ? null : org.displayName();
                    UUID avatarMediaId = isBusiness ? null
                            : org == null ? null : org.avatarMediaId();
                    return new EventSummary(r.id(), r.communityId(), r.title(),
                            r.description(), r.startsAt(), r.endsAt(),
                            r.timezone(), r.eventMode(), r.locationName(),
                            r.status(), r.cancelled(), r.coverMediaId(),
                            displayName, avatarMediaId,
                            isBusiness ? null : r.organizerId(), isBusiness,
                            r.rsvpCount(), r.interestedCount(),
                            r.attendingCount(), r.ticketsAvailable(), r.soldOut(),
                            r.categoryDisplayName());
                })
                .toList();
    }
}
