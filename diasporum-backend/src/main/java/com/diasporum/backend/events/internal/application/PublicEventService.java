package com.diasporum.backend.events.internal.application;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.businessaccounts.BusinessAccountsApi.BusinessAccountSummary;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.media.MediaApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CountryView;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Read-only projection of events for the unauthenticated public web pages.
 *
 * <p>An event is public only when its organiser opted in ({@code public_listing}),
 * its visibility is COUNTRY (enforced by a database constraint as well), it is
 * PUBLISHED, not cancelled and not deleted, and its organiser account is still
 * active. Everything else answers exactly like an unknown id. The projection
 * carries no viewer-specific data and no participant identities, only counts.
 */
@Service
public class PublicEventService {

    private static final int DEFAULT_SIZE = 20;
    private static final int MAX_SIZE = 50;
    private static final int SUMMARY_CHARS = 280;
    private static final int MAX_SEARCH_CHARS = 100;
    private static final String ORGANISER_FALLBACK = "Event organiser";

    /** The visibility rule shared by list, detail and cover lookups. */
    private static final String PUBLIC_WHERE = " WHERE e.public_listing"
            + " AND e.visibility_scope='COUNTRY' AND e.status='PUBLISHED'"
            + " AND e.cancelled_at IS NULL";

    private static final String SELECT = "SELECT e.id,e.title,e.description,"
            + "e.starts_at,e.ends_at,e.timezone,e.event_mode::text AS event_mode,"
            + "e.location_name,e.country_id,e.organizer_id,e.business_account_id,"
            + "c.id AS category_id,c.category_key,c.display_name AS category_name,"
            + "EXISTS(SELECT 1 FROM event_media em WHERE em.event_id=e.id"
            + " AND em.is_cover) AS has_cover,"
            + EventService.ATTENDING + " AS attending_count,"
            + "(e.is_ticketed AND EXISTS(SELECT 1 FROM event_ticket_types tt"
            + " WHERE tt.event_id=e.id AND tt.is_active)) AS ticketed,"
            + "(SELECT min(tt.price_amount) FROM event_ticket_types tt"
            + " WHERE tt.event_id=e.id AND tt.is_active) AS price_min,"
            + "(SELECT max(tt.price_amount) FROM event_ticket_types tt"
            + " WHERE tt.event_id=e.id AND tt.is_active) AS price_max,"
            + "e.ticket_currency_code,e.updated_at"
            + " FROM events e JOIN event_categories c"
            + " ON c.id=e.event_category_id";

    private final JdbcTemplate jdbc;
    private final TaxonomyApi taxonomy;
    private final IdentityApi identity;
    private final BusinessAccountsApi businessAccounts;
    private final MediaApi media;

    public PublicEventService(JdbcTemplate jdbc, TaxonomyApi taxonomy,
            IdentityApi identity, BusinessAccountsApi businessAccounts,
            MediaApi media) {
        this.jdbc = jdbc;
        this.taxonomy = taxonomy;
        this.identity = identity;
        this.businessAccounts = businessAccounts;
        this.media = media;
    }

    // =================== response shapes ===================

    public record PublicCategory(UUID id, String key, String name) {
    }

    public record PublicCountry(UUID id, String name, String iso2) {
    }

    /** Tickets are described only for ticketed events; prices are decimal
     * amounts in {@code currency} (for example 12.50), free tickets are 0. */
    public record PublicTickets(BigDecimal lowestPrice, BigDecimal highestPrice,
            String currency) {
    }

    /** List card: the description is shortened to a plain-text summary. */
    public record PublicEventCard(UUID id, String title, String summary,
            PublicCategory category, Instant startsAt, Instant endsAt,
            String timezone, String eventMode, String venueName,
            PublicCountry country, String coverImageUrl, String organizerName,
            boolean organizerIsBusiness, boolean ticketed,
            PublicTickets tickets, int attendeeCount, Instant updatedAt) {
    }

    /** Detail page: the card fields plus the full description. */
    public record PublicEventDetail(UUID id, String title, String description,
            PublicCategory category, Instant startsAt, Instant endsAt,
            String timezone, String eventMode, String venueName,
            PublicCountry country, String coverImageUrl, String organizerName,
            boolean organizerIsBusiness, boolean ticketed,
            PublicTickets tickets, int attendeeCount, Instant updatedAt) {
    }

    public record PublicEventPage(List<PublicEventCard> items,
            String nextCursor) {
    }

    private record Row(UUID id, String title, String description,
            Instant startsAt, Instant endsAt, String timezone,
            String eventMode, String locationName, UUID countryId,
            UUID organizerId, UUID businessAccountId, PublicCategory category,
            boolean hasCover, int attending, boolean ticketed,
            BigDecimal priceMin, BigDecimal priceMax, String currency,
            Instant updatedAt) {
    }

    // =================== queries ===================

    /**
     * Upcoming (or still running) public events ordered by start time.
     *
     * @param countryIso2 two-letter country code, case-insensitive
     * @param categoryKey event category key, for example {@code WORKSHOP}
     */
    @Transactional(readOnly = true)
    public PublicEventPage list(String countryIso2, UUID countryId,
            String categoryKey, UUID categoryId, String search, Instant from,
            Instant to, String cursor, int size) {
        int limit = size <= 0 ? DEFAULT_SIZE : Math.min(size, MAX_SIZE);
        var args = new ArrayList<Object>();
        String where = PUBLIC_WHERE;
        UUID country = countryId;
        if (countryIso2 != null && !countryIso2.isBlank()) {
            var byIso = taxonomy.findCountryByIso2(countryIso2.trim()
                    .toUpperCase(java.util.Locale.ROOT)).map(CountryView::id);
            if (byIso.isEmpty() || (country != null
                    && !country.equals(byIso.get()))) {
                return new PublicEventPage(List.of(), null);
            }
            country = byIso.get();
        }
        if (country != null) {
            where += " AND e.country_id=?";
            args.add(country);
        }
        if (categoryId != null) {
            where += " AND c.id=?";
            args.add(categoryId);
        }
        if (categoryKey != null && !categoryKey.isBlank()) {
            where += " AND upper(c.category_key)=?";
            args.add(categoryKey.trim().toUpperCase(java.util.Locale.ROOT));
        }
        if (search != null && !search.isBlank()) {
            String term = search.trim();
            if (term.length() > MAX_SEARCH_CHARS) {
                term = term.substring(0, MAX_SEARCH_CHARS);
            }
            String like = "%" + term.replace("\\", "\\\\").replace("%", "\\%")
                    .replace("_", "\\_") + "%";
            where += " AND (e.title ILIKE ? ESCAPE '\\'"
                    + " OR e.description ILIKE ? ESCAPE '\\')";
            args.add(like);
            args.add(like);
        }
        // An event stays listed until it is over.
        where += " AND COALESCE(e.ends_at,e.starts_at) >= ?";
        args.add(Timestamp.from(from != null ? from : Instant.now()));
        if (to != null) {
            where += " AND e.starts_at <= ?";
            args.add(Timestamp.from(to));
        }
        if (cursor != null && !cursor.isBlank()) {
            var c = decode(cursor);
            where += " AND (e.starts_at,e.id) > (?,?)";
            args.add(Timestamp.from(c.ts()));
            args.add(c.id());
        }
        args.add(limit + 1);
        var rows = jdbc.query(SELECT + where + " ORDER BY e.starts_at,e.id LIMIT ?",
                (rs, i) -> row(rs), args.toArray());
        String next = null;
        if (rows.size() > limit) {
            rows = new ArrayList<>(rows.subList(0, limit));
            var last = rows.get(rows.size() - 1);
            next = encode(last.startsAt(), last.id());
        }
        var organisers = organisers(rows);
        var countries = countries(rows);
        var items = new ArrayList<PublicEventCard>();
        for (Row r : rows) {
            var org = organisers.get(r.id());
            if (org == null) {
                continue;                       // organiser no longer active
            }
            items.add(new PublicEventCard(r.id(), r.title(),
                    summary(r.description()), r.category(), r.startsAt(),
                    r.endsAt(), r.timezone(), r.eventMode(), venue(r),
                    countries.get(r.countryId()), cover(r), org.name(),
                    org.business(), r.ticketed(), tickets(r), r.attending(), r.updatedAt()));
        }
        return new PublicEventPage(items, next);
    }

    /** One public event; anything not public is reported as not found. */
    @Transactional(readOnly = true)
    public PublicEventDetail detail(UUID id) {
        var rows = jdbc.query(SELECT + PUBLIC_WHERE + " AND e.id=?",
                (rs, i) -> row(rs), id);
        if (rows.isEmpty()) {
            throw notFound();
        }
        Row r = rows.get(0);
        var org = organisers(rows).get(r.id());
        if (org == null) {
            throw notFound();
        }
        return new PublicEventDetail(r.id(), r.title(), r.description(),
                r.category(), r.startsAt(), r.endsAt(), r.timezone(),
                r.eventMode(), venue(r), countries(rows).get(r.countryId()),
                cover(r), org.name(), org.business(), r.ticketed(), tickets(r),
                r.attending(), r.updatedAt());
    }

    /** Short-lived signed URL of the cover of a public event. */
    @Transactional(readOnly = true)
    public String coverUrl(UUID id) {
        var ids = jdbc.queryForList("SELECT em.media_id FROM events e"
                        + " JOIN event_media em ON em.event_id=e.id AND em.is_cover"
                        + PUBLIC_WHERE + " AND e.id=? LIMIT 1", UUID.class, id);
        if (ids.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "COVER_NOT_FOUND");
        }
        try {
            return media.authorizedDownloadUrl(ids.get(0));
        } catch (ResponseStatusException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "COVER_NOT_FOUND");
        }
    }

    // =================== helpers ===================

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND,
                "EVENT_NOT_FOUND");
    }

    private static Row row(java.sql.ResultSet rs) throws java.sql.SQLException {
        var ends = rs.getTimestamp("ends_at");
        String currency = rs.getString("ticket_currency_code");
        return new Row(rs.getObject("id", UUID.class), rs.getString("title"),
                rs.getString("description"),
                rs.getTimestamp("starts_at").toInstant(),
                ends == null ? null : ends.toInstant(),
                rs.getString("timezone"), rs.getString("event_mode"),
                rs.getString("location_name"),
                rs.getObject("country_id", UUID.class),
                rs.getObject("organizer_id", UUID.class),
                rs.getObject("business_account_id", UUID.class),
                new PublicCategory(rs.getObject("category_id", UUID.class),
                        rs.getString("category_key"),
                        rs.getString("category_name")),
                rs.getBoolean("has_cover"), rs.getInt("attending_count"),
                rs.getBoolean("ticketed"), rs.getBigDecimal("price_min"),
                rs.getBigDecimal("price_max"),
                currency == null ? null : currency.trim(),
                rs.getTimestamp("updated_at").toInstant());
    }

    /** The venue name is shown for in-person events only; an online event's
     * link never leaves the app. */
    private static String venue(Row r) {
        if (!"IN_PERSON".equals(r.eventMode()) || r.locationName() == null
                || r.locationName().isBlank()) {
            return null;
        }
        return r.locationName().trim();
    }

    private static String cover(Row r) {
        return r.hasCover() ? "/api/v1/public/events/" + r.id() + "/cover"
                : null;
    }

    private static PublicTickets tickets(Row r) {
        return r.ticketed()
                ? new PublicTickets(r.priceMin(), r.priceMax(), r.currency())
                : null;
    }

    /** Plain-text teaser: whitespace collapsed, cut at a word boundary. */
    static String summary(String description) {
        if (description == null) {
            return "";
        }
        String text = description.replaceAll("\\s+", " ").trim();
        if (text.length() <= SUMMARY_CHARS) {
            return text;
        }
        int cut = text.lastIndexOf(' ', SUMMARY_CHARS);
        return text.substring(0, cut > SUMMARY_CHARS / 2 ? cut : SUMMARY_CHARS)
                .trim() + "\u2026";
    }

    private record Organiser(String name, boolean business) {
    }

    /** Organiser per event id. Business events show the business name and
     * never the staff member; events whose organiser account is no longer
     * active are left out of the result. */
    private Map<UUID, Organiser> organisers(List<Row> rows) {
        var businessIds = rows.stream().map(Row::businessAccountId)
                .filter(java.util.Objects::nonNull).distinct().toList();
        Map<UUID, BusinessAccountSummary> businesses =
                businessAccounts.accountSummaries(businessIds);
        var personalIds = rows.stream()
                .filter(r -> r.businessAccountId() == null)
                .map(Row::organizerId).distinct().toList();
        Map<UUID, ProfileSummary> people = identity.profileSummaries(personalIds)
                .stream().collect(Collectors.toMap(ProfileSummary::id, p -> p,
                        (a, b) -> a));
        var out = new HashMap<UUID, Organiser>();
        for (Row r : rows) {
            if (r.businessAccountId() != null) {
                var b = businesses.get(r.businessAccountId());
                if (b != null && "ACTIVE".equals(b.status())) {
                    out.put(r.id(), new Organiser(b.accountName(), true));
                }
            } else {
                var p = people.get(r.organizerId());
                if (p != null && "ACTIVE".equals(p.accountStatus())) {
                    String name = p.displayName() == null
                            || p.displayName().isBlank()
                            ? ORGANISER_FALLBACK : p.displayName().trim();
                    out.put(r.id(), new Organiser(name, false));
                }
            }
        }
        return out;
    }

    private Map<UUID, PublicCountry> countries(List<Row> rows) {
        var out = new HashMap<UUID, PublicCountry>();
        for (Row r : rows) {
            out.computeIfAbsent(r.countryId(), id -> taxonomy
                    .findCountryById(id)
                    .map(c -> new PublicCountry(c.id(), c.name(), c.iso2()))
                    .orElse(null));
        }
        return out;
    }

    // =================== cursor ===================

    private record Cursor(Instant ts, UUID id) {
    }

    private static String encode(Instant ts, UUID id) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(
                (ts + "|" + id).getBytes(StandardCharsets.UTF_8));
    }

    private static Cursor decode(String cursor) {
        try {
            var parts = new String(Base64.getUrlDecoder().decode(cursor),
                    StandardCharsets.UTF_8).split("\\|");
            if (parts.length != 2) {
                throw new IllegalArgumentException();
            }
            return new Cursor(Instant.parse(parts[0]),
                    UUID.fromString(parts[1]));
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "INVALID_CURSOR");
        }
    }
}
