package com.diasporum.backend.businessdirectory.internal.application;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.businessaccounts.BusinessAccountsApi.AccountMembershipView;
import com.diasporum.backend.businessdirectory.internal.domain.DirectoryTypes.BusinessView;
import com.diasporum.backend.businessdirectory.internal.domain.DirectoryTypes.CategoryView;
import com.diasporum.backend.businessdirectory.internal.domain.DirectoryTypes.DiscoverPage;
import com.diasporum.backend.businessdirectory.internal.domain.DirectoryTypes.MediaView;
import com.diasporum.backend.businessdirectory.internal.domain.DirectoryTypes.Page;
import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.media.MediaApi;
import com.diasporum.backend.messaging.MessagingApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import java.math.BigDecimal;
import java.net.URI;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Directory profiles, discovery, media, and BUSINESS_PROFILE contact integration. */
@Service
public class BusinessDirectoryService extends DirectorySupport {

    private static final Set<String> VISIBILITIES = Set.of(
            "COUNTRY", "COMMUNITY", "SELECTED_COMMUNITIES");
    private static final Pattern EMAIL = Pattern.compile(
            "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern PHONE = Pattern.compile(
            "^\\+?[0-9][0-9 ()-]{6,24}$");
    private static final String COLS = "b.id,b.country_id,b.owner_user_id,"
            + "b.business_account_id,b.created_by_user_id,b.category_id,b.name,"
            + "b.slug,b.description,b.phone,b.email,b.website_url,"
            + "b.verification_status::text AS verification_status,"
            + "b.status::text AS status,b.visibility_scope::text AS visibility_scope,"
            + "b.community_id,b.average_rating,b.review_count,b.is_sponsored,"
            + "b.created_at,b.updated_at,b.deleted_at";
    private static final String ENRICHED = COLS + ",c.id AS cat_id,"
            + "c.country_id AS cat_country_id,c.name AS cat_name,c.slug AS cat_slug,"
            + "c.icon_key AS cat_icon_key,c.is_active AS cat_active,"
            + "(SELECT bm.media_id FROM business_media bm"
            + " WHERE bm.business_id=b.id AND bm.is_logo LIMIT 1) AS logo_media_id,"
            + "(SELECT bm.media_id FROM business_media bm"
            + " WHERE bm.business_id=b.id AND bm.is_cover LIMIT 1) AS cover_media_id,"
            // Property and vehicle listings were retired (Q1); kept for API compatibility.
            + "0 AS listing_count,"
            + "(SELECT count(*) FROM business_locations bl"
            + " WHERE bl.business_id=b.id AND bl.is_active) AS location_count,"
            // City of the public storefront shown on cards; primary branch first.
            + "(SELECT a.city FROM business_locations bl JOIN addresses a ON a.id=bl.address_id"
            + " WHERE bl.business_id=b.id AND bl.is_active AND a.city IS NOT NULL"
            + " ORDER BY bl.is_primary DESC,bl.created_at,bl.id LIMIT 1) AS primary_city";
    /**
     * "Open right now" for any active branch, evaluated in that branch's own
     * timezone (values are validated IANA ids, default UTC). Overnight
     * intervals (open &gt; close) count both on their start day after opening
     * and, via the previous day's row, in the early hours of the next day.
     */
    private static final String OPEN_NOW_EXISTS =
            "EXISTS (SELECT 1 FROM business_locations bl"
            + " JOIN business_hours h ON h.business_location_id=bl.id"
            + " WHERE bl.business_id=b.id AND bl.is_active AND NOT h.is_closed AND ("
            + "(h.day_of_week=EXTRACT(ISODOW FROM now() AT TIME ZONE bl.timezone)::int"
            + " AND ((h.open_time<h.close_time"
            + " AND (now() AT TIME ZONE bl.timezone)::time>=h.open_time"
            + " AND (now() AT TIME ZONE bl.timezone)::time<h.close_time)"
            + " OR (h.open_time>=h.close_time"
            + " AND (now() AT TIME ZONE bl.timezone)::time>=h.open_time)))"
            + " OR (h.day_of_week=EXTRACT(ISODOW FROM (now() AT TIME ZONE bl.timezone)"
            + " - interval '1 day')::int AND h.open_time>=h.close_time"
            + " AND (now() AT TIME ZONE bl.timezone)::time<h.close_time)))";

    /**
     * Profiles owned by a business account are public only while that account is
     * ACTIVE: closing or suspending a workspace must take its profiles out of
     * discovery, detail, saved lists, reviews and contact.
     */
    private static final String ACCOUNT_ACTIVE =
            " AND (b.business_account_id IS NULL OR EXISTS (SELECT 1 FROM business_accounts ba"
            + " WHERE ba.id=b.business_account_id AND ba.status='ACTIVE'))";
    public static final int MAX_MEDIA = 30;

    private final BusinessAccountsApi businessAccounts;
    private final BillingApi billing;
    private final CommunityApi community;
    private final IdentityApi identity;
    private final TaxonomyApi taxonomy;
    private final MediaApi media;
    private final MessagingApi messaging;

    public BusinessDirectoryService(JdbcTemplate jdbc,
            BusinessAccountsApi businessAccounts, CommunityApi community,
            IdentityApi identity, TaxonomyApi taxonomy, MediaApi media,
            MessagingApi messaging, BillingApi billing) {
        super(jdbc);
        this.businessAccounts = businessAccounts;
        this.community = community;
        this.identity = identity;
        this.taxonomy = taxonomy;
        this.media = media;
        this.messaging = messaging;
        this.billing = billing;
    }

    public record CreateCommand(UUID countryId, UUID businessAccountId,
            UUID categoryId, String name, String description, String phone,
            String email, String websiteUrl, String visibilityScope,
            UUID communityId, List<UUID> selectedCommunityIds) {
    }

    public record UpdateCommand(UUID categoryId, boolean clearCategory, String name,
            String description, String phone, String email, String websiteUrl,
            String visibilityScope, UUID communityId,
            List<UUID> selectedCommunityIds) {
    }

    public record SearchCommand(UUID countryId, UUID communityId, UUID categoryId,
            String city, String search, Boolean verifiedOnly, Boolean sponsoredOnly,
            Double minRating, Boolean openNow, Double latitude,
            Double longitude, Integer radiusMeters, String sort, String cursor,
            int size) {
    }

    record ListingRow(UUID id, UUID countryId, UUID ownerUserId,
            UUID businessAccountId, UUID createdByUserId, UUID categoryId,
            String name, String slug, String description, String phone, String email,
            String websiteUrl, String verificationStatus, String status,
            String visibilityScope, UUID communityId, BigDecimal averageRating,
            int reviewCount, boolean sponsored, Instant createdAt, Instant updatedAt,
            Instant deletedAt) {
    }

    private record Listed(ListingRow listing, CategoryView category, boolean saved,
            UUID logoMediaId, UUID coverMediaId, Double distanceMeters,
            long listingCount, long locationCount, String primaryCity) {
    }

    private record SavedListed(Listed item, Instant savedAt) {
    }

    private static ListingRow listing(ResultSet rs) throws SQLException {
        return new ListingRow(rs.getObject("id", UUID.class),
                rs.getObject("country_id", UUID.class),
                rs.getObject("owner_user_id", UUID.class),
                rs.getObject("business_account_id", UUID.class),
                rs.getObject("created_by_user_id", UUID.class),
                rs.getObject("category_id", UUID.class), rs.getString("name"),
                rs.getString("slug"), rs.getString("description"),
                rs.getString("phone"), rs.getString("email"),
                rs.getString("website_url"), rs.getString("verification_status"),
                rs.getString("status"), rs.getString("visibility_scope"),
                rs.getObject("community_id", UUID.class),
                rs.getBigDecimal("average_rating"), rs.getInt("review_count"),
                rs.getBoolean("is_sponsored"), ts(rs, "created_at"),
                ts(rs, "updated_at"), ts(rs, "deleted_at"));
    }

    private static Listed listed(ResultSet rs, int rowNum) throws SQLException {
        CategoryView category = null;
        if (rs.getObject("cat_id", UUID.class) != null) {
            category = new CategoryView(rs.getObject("cat_id", UUID.class),
                    rs.getObject("cat_country_id", UUID.class),
                    rs.getString("cat_name"), rs.getString("cat_slug"),
                    rs.getString("cat_icon_key"), rs.getBoolean("cat_active"));
        }
        return new Listed(listing(rs), category, rs.getBoolean("saved"),
                rs.getObject("logo_media_id", UUID.class),
                rs.getObject("cover_media_id", UUID.class),
                rs.getObject("distance_m", Double.class),
                rs.getLong("listing_count"), rs.getLong("location_count"),
                rs.getString("primary_city"));
    }

    private BusinessView view(Listed item, boolean canManage, String accountName) {
        return view(item, canManage, accountName, null, null);
    }

    private BusinessView view(Listed item, boolean canManage, String accountName,
            OpenStatus status, List<UUID> selectedCommunityIds) {
        var b = item.listing();
        return new BusinessView(b.id(), b.countryId(), item.category(), b.name(),
                b.slug(), b.description(), b.phone(), b.email(), b.websiteUrl(),
                b.verificationStatus(), b.status(), b.visibilityScope(), b.communityId(),
                b.averageRating(), b.reviewCount(), b.sponsored(), b.createdAt(),
                b.updatedAt(), item.saved(), canManage, b.businessAccountId(),
                accountName, item.logoMediaId(),
                item.coverMediaId(), item.distanceMeters(), item.listingCount(),
                item.locationCount(), item.primaryCity(),
                status == null ? null : status.open(),
                status == null ? null : status.time(),
                status == null ? null : status.day(),
                status == null ? null : status.weekday(),
                selectedCommunityIds);
    }

    // =================== categories ===================

    public List<CategoryView> categories(UUID countryId) {
        return jdbc.query("SELECT id,country_id,name,slug,icon_key,is_active"
                        + " FROM business_categories WHERE is_active"
                        + " AND (?::uuid IS NULL OR country_id IS NULL OR country_id=?)"
                        + " ORDER BY name,slug",
                (rs, i) -> new CategoryView(rs.getObject("id", UUID.class),
                        rs.getObject("country_id", UUID.class), rs.getString("name"),
                        rs.getString("slug"), rs.getString("icon_key"),
                        rs.getBoolean("is_active")), countryId, countryId);
    }

    private CategoryView requireCategory(UUID id, UUID countryId) {
        return jdbc.query("SELECT id,country_id,name,slug,icon_key,is_active"
                        + " FROM business_categories WHERE id=? AND is_active",
                (rs, i) -> new CategoryView(rs.getObject("id", UUID.class),
                        rs.getObject("country_id", UUID.class), rs.getString("name"),
                        rs.getString("slug"), rs.getString("icon_key"),
                        rs.getBoolean("is_active")), id).stream().findFirst()
                .filter(c -> c.countryId() == null || c.countryId().equals(countryId))
                .orElseThrow(() -> bad("INVALID_CATEGORY"));
    }

    // =================== authorization and visibility ===================

    public boolean canManage(UUID actor, ListingRow b) {
        if (actor.equals(b.ownerUserId())) {
            return true;
        }
        if (b.businessAccountId() == null) {
            return false;
        }
        return DirectoryAuthorization.isActiveManager(
                businessAccounts.membership(actor, b.businessAccountId()).orElse(null));
    }

    /**
     * The owner or any accepted member of the owning account, whatever the role.
     * Wider than {@link #canManage}: a LISTING_MANAGER or BILLING_MANAGER cannot edit
     * the profile but still works for the business and must not rate it.
     */
    public boolean isAffiliated(UUID actor, ListingRow b) {
        if (actor.equals(b.ownerUserId())) {
            return true;
        }
        return b.businessAccountId() != null
                && businessAccounts.membership(actor, b.businessAccountId()).isPresent();
    }

    public boolean canView(UUID viewer, ListingRow b) {
        if (b.deletedAt() != null || "DELETED".equals(b.status())) {
            return false;
        }
        if (b.businessAccountId() != null && !businessAccounts
                .accountSummary(b.businessAccountId())
                .map(a -> "ACTIVE".equals(a.status())).orElse(false)) {
            return false;
        }
        if (canManage(viewer, b)) {
            return true;
        }
        if (!"PUBLISHED".equals(b.status())) {
            return false;
        }
        if ("COMMUNITY".equals(b.visibilityScope())) {
            return b.communityId() != null && community.canAccess(viewer, b.communityId());
        }
        if ("SELECTED_COMMUNITIES".equals(b.visibilityScope())) {
            Set<UUID> memberships = new HashSet<>();
            community.membershipsOf(viewer).forEach(m -> memberships.add(m.communityId()));
            if (memberships.isEmpty()) {
                return false;
            }
            String placeholders = String.join(",", java.util.Collections.nCopies(
                    memberships.size(), "?"));
            var args = new ArrayList<Object>();
            args.add(b.id());
            args.addAll(memberships);
            Integer count = jdbc.queryForObject(
                    "SELECT count(*) FROM business_listing_communities"
                            + " WHERE business_listing_id=? AND community_id IN ("
                            + placeholders + ")", Integer.class, args.toArray());
            return count != null && count > 0;
        }
        var profile = identity.profileSummary(viewer).orElse(null);
        return profile != null && b.countryId().equals(profile.currentCountryId());
    }

    ListingRow requireListing(UUID id) {
        return jdbc.query("SELECT " + COLS + " FROM business_listings b WHERE b.id=?",
                        (rs, i) -> listing(rs), id).stream().findFirst()
                .orElseThrow(() -> notFound("BUSINESS_NOT_FOUND"));
    }

    public ListingRow requireViewable(UUID viewer, UUID id) {
        var b = requireListing(id);
        if (!canView(viewer, b)) {
            throw notFound("BUSINESS_NOT_FOUND");
        }
        return b;
    }

    public ListingRow requirePubliclyViewable(UUID viewer, UUID id) {
        var b = requireViewable(viewer, id);
        if (!"PUBLISHED".equals(b.status())) {
            throw notFound("BUSINESS_NOT_FOUND");
        }
        return b;
    }

    public ListingRow requireManaged(UUID actor, UUID id) {
        var b = requireListing(id);
        if (b.deletedAt() != null || "DELETED".equals(b.status())) {
            throw notFound("BUSINESS_NOT_FOUND");
        }
        if (!canManage(actor, b)) {
            throw forbidden("NOT_BUSINESS_MANAGER");
        }
        return b;
    }

    /**
     * Refuses one more when the business plan's limit is reached. What an account already has
     * stays, also after it moves to a smaller plan.
     */
    void requirePlanRoom(UUID accountId, String featureKey, String countSql, String code) {
        var plan = billing.businessAccess(accountId, featureKey);
        if (!plan.included() || plan.limit() == null) {
            return;
        }
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", rs -> null,
                featureKey + ":" + accountId);
        Long used = jdbc.queryForObject(countSql, Long.class, accountId);
        if (used != null && used >= plan.limit()) {
            throw conflict(code);
        }
    }

    private Set<UUID> manageableAccounts(UUID actor) {
        Set<UUID> ids = new HashSet<>();
        businessAccounts.membershipsOf(actor).stream()
                .filter(DirectoryAuthorization::isActiveManager)
                .forEach(m -> ids.add(m.accountId()));
        return ids;
    }

    // =================== profile lifecycle ===================

    @Transactional
    public BusinessView create(UUID actor, CreateCommand command) {
        UUID countryId = command.countryId() != null ? command.countryId()
                : identity.profileSummary(actor).map(ProfileSummary::currentCountryId)
                        .orElseThrow(() -> bad("COUNTRY_REQUIRED"));
        if (!taxonomy.isCountryActive(countryId)) {
            throw bad("INVALID_COUNTRY");
        }
        validateProfile(command.name(), command.description(), command.phone(),
                command.email(), command.websiteUrl());
        requireCategory(command.categoryId(), countryId);
        AccountMembershipView membership = null;
        if (command.businessAccountId() != null) {
            membership = businessAccounts.membership(actor, command.businessAccountId())
                    .orElse(null);
            if (!DirectoryAuthorization.isActiveManager(membership)) {
                throw forbidden("BUSINESS_ROLE_REQUIRED");
            }
            requirePlanRoom(command.businessAccountId(), "BUSINESS_PROFILE_CREATE",
                    "SELECT count(*) FROM business_listings WHERE business_account_id=?"
                            + " AND deleted_at IS NULL AND status<>'DELETED'", "BUSINESS_PROFILE_LIMIT");
        }
        String visibility = command.visibilityScope() == null ? "COUNTRY"
                : command.visibilityScope();
        validateVisibility(actor, countryId, visibility, command.communityId(),
                command.selectedCommunityIds());
        UUID id = UUID.randomUUID();
        String slug = slug(command.name(), id);
        jdbc.update("INSERT INTO business_listings(id,country_id,owner_user_id,"
                        + "business_account_id,created_by_user_id,category_id,name,slug,"
                        + "description,phone,email,website_url,status,visibility_scope,"
                        + "community_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'DRAFT',"
                        + "?::visibility_scope,?)",
                id, countryId, membership == null ? actor : null,
                membership == null ? null : membership.accountId(), actor,
                command.categoryId(), command.name().trim(), slug,
                command.description().trim(), clean(command.phone()), clean(command.email()),
                clean(command.websiteUrl()), visibility,
                "COMMUNITY".equals(visibility) ? command.communityId() : null);
        replaceSelectedCommunities(id, visibility, command.selectedCommunityIds());
        audit(actor, "BUSINESS_PROFILE_CREATED", "BUSINESS", id);
        return detail(actor, id);
    }

    @Transactional
    public BusinessView update(UUID actor, UUID id, UpdateCommand command) {
        var b = requireManaged(actor, id);
        String name = command.name() == null ? b.name() : command.name();
        String description = command.description() == null ? b.description()
                : command.description();
        String phone = command.phone() == null ? b.phone() : clean(command.phone());
        String email = command.email() == null ? b.email() : clean(command.email());
        String website = command.websiteUrl() == null ? b.websiteUrl()
                : clean(command.websiteUrl());
        validateProfile(name, description, phone, email, website);
        UUID category = command.clearCategory() ? null
                : command.categoryId() == null ? b.categoryId() : command.categoryId();
        // Only a category being set must still be active: re-checking the stored one would
        // block every edit of a profile whose category was later deactivated.
        if (category != null && !category.equals(b.categoryId())) {
            requireCategory(category, b.countryId());
        }
        String visibility = command.visibilityScope() == null ? b.visibilityScope()
                : command.visibilityScope();
        UUID communityId = command.visibilityScope() == null && command.communityId() == null
                ? b.communityId() : command.communityId();
        List<UUID> stored = "SELECTED_COMMUNITIES".equals(b.visibilityScope())
                ? jdbc.queryForList("SELECT community_id FROM business_listing_communities"
                        + " WHERE business_listing_id=?", UUID.class, id)
                : List.of();
        List<UUID> selected = command.selectedCommunityIds();
        if (selected == null && "SELECTED_COMMUNITIES".equals(visibility)) {
            selected = stored;
        }
        // Membership is only re-checked when the audience actually changes; otherwise a
        // manager who has since left the community could no longer edit the profile.
        boolean sameAudience = visibility.equals(b.visibilityScope())
                && java.util.Objects.equals(communityId, b.communityId())
                && (!"SELECTED_COMMUNITIES".equals(visibility)
                        || new HashSet<>(selected == null ? List.<UUID>of() : selected)
                                .equals(new HashSet<>(stored)));
        if (!sameAudience) {
            validateVisibility(actor, b.countryId(), visibility, communityId, selected);
        }
        // category_id stays out of the SET list when unchanged: the category trigger fires on
        // "UPDATE OF category_id" and would reject a profile whose category was deactivated.
        boolean categoryChanged = !java.util.Objects.equals(category, b.categoryId());
        jdbc.update("UPDATE business_listings SET "
                        + (categoryChanged ? "category_id=?," : "") + "name=?,description=?,"
                        + "phone=?,email=?,website_url=?,visibility_scope=?::visibility_scope,"
                        + "community_id=?,updated_at=now() WHERE id=?",
                java.util.stream.Stream.of(categoryChanged ? new Object[]{category} : new Object[0],
                        new Object[]{name.trim(), description.trim(), phone, email, website,
                                visibility, "COMMUNITY".equals(visibility) ? communityId : null,
                                id}).flatMap(java.util.Arrays::stream).toArray());
        if (selected != null || !"SELECTED_COMMUNITIES".equals(visibility)) {
            replaceSelectedCommunities(id, visibility, selected);
        }
        audit(actor, "BUSINESS_PROFILE_UPDATED", "BUSINESS", id);
        return detail(actor, id);
    }

    @Transactional
    public BusinessView publish(UUID actor, UUID id) {
        var b = requireManaged(actor, id);
        if (!"DRAFT".equals(b.status())) {
            throw conflict("BUSINESS_NOT_DRAFT");
        }
        if (b.categoryId() == null) {
            throw bad("CATEGORY_REQUIRED");
        }
        requireCategory(b.categoryId(), b.countryId());
        jdbc.update("UPDATE business_listings SET status='PUBLISHED',updated_at=now()"
                + " WHERE id=?", id);
        audit(actor, "BUSINESS_PROFILE_PUBLISHED", "BUSINESS", id);
        return detail(actor, id);
    }

    @Transactional
    public BusinessView unpublish(UUID actor, UUID id) {
        var b = requireManaged(actor, id);
        if (!"PUBLISHED".equals(b.status())) {
            throw conflict("BUSINESS_NOT_PUBLISHED");
        }
        jdbc.update("UPDATE business_listings SET status='DRAFT',updated_at=now()"
                + " WHERE id=?", id);
        audit(actor, "BUSINESS_PROFILE_UNPUBLISHED", "BUSINESS", id);
        return detail(actor, id);
    }

    @Transactional
    public void delete(UUID actor, UUID id) {
        requireManaged(actor, id);
        jdbc.update("UPDATE business_listings SET status='DELETED',deleted_at=now(),"
                + "updated_at=now() WHERE id=?", id);
        audit(actor, "BUSINESS_PROFILE_DELETED", "BUSINESS", id);
    }

    private void validateProfile(String name, String description, String phone,
            String email, String website) {
        if (name == null || name.trim().isEmpty() || name.trim().length() > 180) {
            throw bad("NAME_INVALID");
        }
        if (description == null || description.trim().isEmpty()
                || description.trim().length() > 8000) {
            throw bad("DESCRIPTION_INVALID");
        }
        if (phone != null && !phone.isBlank() && !PHONE.matcher(phone.trim()).matches()) {
            throw bad("PHONE_INVALID");
        }
        if (email != null && !email.isBlank()
                && (email.length() > 320 || !EMAIL.matcher(email.trim()).matches())) {
            throw bad("EMAIL_INVALID");
        }
        if (website != null && !website.isBlank()) {
            try {
                URI uri = URI.create(website.trim());
                if (!("http".equalsIgnoreCase(uri.getScheme())
                        || "https".equalsIgnoreCase(uri.getScheme()))
                        || uri.getHost() == null) {
                    throw bad("WEBSITE_INVALID");
                }
            } catch (IllegalArgumentException e) {
                throw bad("WEBSITE_INVALID");
            }
        }
    }

    static String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static String slug(String name, UUID id) {
        String base = name.trim().toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        if (base.isEmpty()) {
            base = "business";
        }
        return base.substring(0, Math.min(base.length(), 150)) + "-"
                + id.toString().substring(0, 8);
    }

    private void validateVisibility(UUID actor, UUID countryId, String visibility,
            UUID communityId, List<UUID> selected) {
        if (!VISIBILITIES.contains(visibility)) {
            throw bad("INVALID_VISIBILITY");
        }
        if ("COMMUNITY".equals(visibility)) {
            if (communityId == null || !community.canAccess(actor, communityId)) {
                throw forbidden("NOT_A_MEMBER");
            }
            validateCommunityCountry(communityId, countryId);
        } else if (communityId != null) {
            throw bad("COMMUNITY_NOT_ALLOWED");
        }
        if ("SELECTED_COMMUNITIES".equals(visibility)) {
            if (selected == null || selected.isEmpty()) {
                throw bad("COMMUNITIES_REQUIRED");
            }
            for (UUID id : new LinkedHashSet<>(selected)) {
                if (!community.canAccess(actor, id)) {
                    throw forbidden("NOT_A_MEMBER");
                }
                validateCommunityCountry(id, countryId);
            }
        }
    }

    private void validateCommunityCountry(UUID communityId, UUID countryId) {
        var c = taxonomy.findCommunityById(communityId)
                .orElseThrow(() -> bad("COMMUNITY_NOT_FOUND"));
        if (!c.active() || !countryId.equals(c.destinationCountryId())) {
            throw bad("COMMUNITY_COUNTRY_MISMATCH");
        }
    }

    private void replaceSelectedCommunities(UUID id, String visibility,
            List<UUID> selected) {
        jdbc.update("DELETE FROM business_listing_communities WHERE business_listing_id=?", id);
        if (!"SELECTED_COMMUNITIES".equals(visibility) || selected == null) {
            return;
        }
        for (UUID communityId : new LinkedHashSet<>(selected)) {
            jdbc.update("INSERT INTO business_listing_communities(business_listing_id,"
                    + "community_id) VALUES(?,?)", id, communityId);
        }
    }

    // =================== detail and managed profiles ===================

    public BusinessView detail(UUID viewer, UUID id) {
        var b = requireViewable(viewer, id);
        var item = jdbc.query("SELECT " + ENRICHED + ",(s.user_id IS NOT NULL) AS saved,"
                        + "NULL::double precision AS distance_m FROM business_listings b"
                        + " LEFT JOIN business_categories c ON c.id=b.category_id"
                        + " LEFT JOIN business_saves s ON s.business_id=b.id AND s.user_id=?"
                        + " WHERE b.id=?", BusinessDirectoryService::listed, viewer, id)
                .stream().findFirst().orElseThrow(() -> notFound("BUSINESS_NOT_FOUND"));
        String accountName = b.businessAccountId() == null ? null
                : businessAccounts.accountSummary(b.businessAccountId())
                        .map(BusinessAccountsApi.BusinessAccountSummary::accountName)
                        .orElse(null);
        boolean manager = canManage(viewer, b);
        // The edit form needs the current audience; only managers ever see it.
        List<UUID> selected = manager && "SELECTED_COMMUNITIES".equals(b.visibilityScope())
                ? jdbc.queryForList("SELECT community_id FROM business_listing_communities"
                        + " WHERE business_listing_id=? ORDER BY community_id", UUID.class, id)
                : null;
        return view(item, manager, accountName, openStatuses(List.of(item)).get(id), selected);
    }

    public Page<BusinessView> managed(UUID actor, UUID businessAccountId,
            String cursor, int size) {
        int limit = clamp(size);
        Set<UUID> accounts = manageableAccounts(actor);
        if (businessAccountId != null) {
            if (!accounts.contains(businessAccountId)) {
                throw forbidden("BUSINESS_ROLE_REQUIRED");
            }
            accounts = Set.of(businessAccountId);
        }
        var args = new ArrayList<Object>();
        args.add(actor);
        args.add(actor);
        String accountFilter = "FALSE";
        if (!accounts.isEmpty()) {
            accountFilter = "b.business_account_id IN ("
                    + String.join(",", java.util.Collections.nCopies(accounts.size(), "?")) + ")";
            accounts.forEach(args::add);
        }
        String where = " WHERE b.deleted_at IS NULL AND b.status<>'DELETED'"
                + " AND (b.owner_user_id=? OR " + accountFilter + ")";
        if (cursor != null) {
            var c = decodeTimeCursor(cursor);
            where += " AND (b.created_at,b.id) < (?,?)";
            args.add(Timestamp.from(c.createdAt()));
            args.add(c.id());
        }
        args.add(limit + 1);
        var rows = jdbc.query("SELECT " + ENRICHED + ",(s.user_id IS NOT NULL) AS saved,"
                        + "NULL::double precision AS distance_m FROM business_listings b"
                        + " LEFT JOIN business_categories c ON c.id=b.category_id"
                        + " LEFT JOIN business_saves s ON s.business_id=b.id AND s.user_id=?"
                        + where + " ORDER BY b.created_at DESC,b.id DESC LIMIT ?",
                BusinessDirectoryService::listed, args.toArray());
        return businessPage(rows, actor, accounts, limit, "newest", true, openStatuses(rows));
    }

    // =================== discovery ===================

    public DiscoverPage<BusinessView> discover(UUID viewer, SearchCommand command) {
        int limit = clamp(command.size());
        boolean distance = "distance".equalsIgnoreCase(command.sort());
        boolean relevant = "relevant".equalsIgnoreCase(command.sort());
        boolean hasLatitude = command.latitude() != null;
        boolean hasLongitude = command.longitude() != null;
        if (hasLatitude != hasLongitude || (distance && !hasLatitude)
                || (command.radiusMeters() != null && !hasLatitude)) {
            throw bad("COORDINATES_REQUIRED");
        }
        // "NaN" parses as a Double and slips past every range comparison below.
        if (hasLatitude && (!Double.isFinite(command.latitude())
                || !Double.isFinite(command.longitude())
                || command.latitude() < -90 || command.latitude() > 90
                || command.longitude() < -180 || command.longitude() > 180)) {
            throw bad("INVALID_COORDINATES");
        }
        if (command.radiusMeters() != null && (command.radiusMeters() <= 0
                || command.radiusMeters() > 100000)) {
            throw bad("INVALID_RADIUS");
        }
        if (command.sort() != null && !distance && !relevant
                && !"newest".equalsIgnoreCase(command.sort())) {
            throw bad("INVALID_SORT");
        }
        if (command.minRating() != null && (!Double.isFinite(command.minRating())
                || command.minRating() < 1 || command.minRating() > 5)) {
            throw bad("INVALID_MIN_RATING");
        }
        Set<UUID> manageable = manageableAccounts(viewer);
        var memberships = community.membershipsOf(viewer);
        // Filter predicates and their arguments are collected separately so the
        // total count can run the identical WHERE without the cursor clause.
        var whereArgs = new ArrayList<Object>();
        String lateral;
        var lateralArgs = new ArrayList<Object>();
        if (hasLatitude) {
            lateral = " LEFT JOIN LATERAL (SELECT MIN(ST_Distance(a.discovery_location,"
                    + "ST_SetSRID(ST_MakePoint(?,?),4326)::geography)) AS distance_m"
                    + " FROM business_locations bl JOIN addresses a ON a.id=bl.address_id"
                    + " WHERE bl.business_id=b.id AND bl.is_active"
                    + " AND a.discovery_location IS NOT NULL) d ON TRUE";
            lateralArgs.add(command.longitude());
            lateralArgs.add(command.latitude());
        } else {
            lateral = " CROSS JOIN (SELECT NULL::double precision AS distance_m) d";
        }
        String where = " WHERE b.status='PUBLISHED' AND b.deleted_at IS NULL" + ACCOUNT_ACTIVE;
        if (command.communityId() != null) {
            if (!community.canAccess(viewer, command.communityId())) {
                throw forbidden("NOT_A_MEMBER");
            }
            where += " AND ((b.visibility_scope='COMMUNITY' AND b.community_id=?)"
                    + " OR (b.visibility_scope='SELECTED_COMMUNITIES' AND EXISTS"
                    + " (SELECT 1 FROM business_listing_communities bc"
                    + " WHERE bc.business_listing_id=b.id AND bc.community_id=?)))";
            whereArgs.add(command.communityId());
            whereArgs.add(command.communityId());
        } else {
            var profileCountry = identity.profileSummary(viewer)
                    .map(ProfileSummary::currentCountryId).orElse(null);
            String countryVisibility = profileCountry == null ? "FALSE"
                    : "(b.visibility_scope='COUNTRY' AND b.country_id=?)";
            if (profileCountry != null) {
                whereArgs.add(profileCountry);
            }
            String communityVisibility = "FALSE";
            if (!memberships.isEmpty()) {
                String ph = String.join(",", java.util.Collections.nCopies(
                        memberships.size(), "?"));
                communityVisibility = "((b.visibility_scope='COMMUNITY' AND b.community_id IN ("
                        + ph + ")) OR (b.visibility_scope='SELECTED_COMMUNITIES' AND EXISTS"
                        + " (SELECT 1 FROM business_listing_communities bc"
                        + " WHERE bc.business_listing_id=b.id AND bc.community_id IN (" + ph + "))))";
                memberships.forEach(m -> whereArgs.add(m.communityId()));
                memberships.forEach(m -> whereArgs.add(m.communityId()));
            }
            where += " AND (" + countryVisibility + " OR " + communityVisibility + ")";
        }
        if (command.countryId() != null) {
            where += " AND b.country_id=?";
            whereArgs.add(command.countryId());
        }
        if (command.categoryId() != null) {
            where += " AND b.category_id=?";
            whereArgs.add(command.categoryId());
        }
        if (command.city() != null && !command.city().isBlank()) {
            where += " AND EXISTS (SELECT 1 FROM business_locations bl"
                    + " JOIN addresses a ON a.id=bl.address_id WHERE bl.business_id=b.id"
                    + " AND bl.is_active AND lower(a.city)=lower(?))";
            whereArgs.add(command.city().trim());
        }
        if (Boolean.TRUE.equals(command.verifiedOnly())) {
            where += " AND b.verification_status='VERIFIED'";
        }
        if (Boolean.TRUE.equals(command.sponsoredOnly())) {
            where += " AND b.is_sponsored";
        }
        if (command.minRating() != null) {
            where += " AND b.average_rating IS NOT NULL AND b.average_rating>=?";
            whereArgs.add(command.minRating());
        }
        if (Boolean.TRUE.equals(command.openNow())) {
            where += " AND " + OPEN_NOW_EXISTS;
        } else if (Boolean.FALSE.equals(command.openNow())) {
            // "Closed now" = publishes hours and is not currently open.
            where += " AND EXISTS (SELECT 1 FROM business_locations bl"
                    + " JOIN business_hours h ON h.business_location_id=bl.id"
                    + " WHERE bl.business_id=b.id AND bl.is_active)"
                    + " AND NOT " + OPEN_NOW_EXISTS;
        }
        if (command.search() != null && !command.search().isBlank()) {
            String q = command.search().trim();
            where += " AND (to_tsvector('english',b.name||' '||b.description)"
                    + " @@ websearch_to_tsquery('english',?) OR b.name ILIKE ? ESCAPE '\\')";
            whereArgs.add(q);
            // Treat % and _ typed by users literally rather than as wildcards.
            whereArgs.add("%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                    + "%");
        }
        if (command.radiusMeters() != null) {
            where += " AND EXISTS (SELECT 1 FROM business_locations bl"
                    + " JOIN addresses a ON a.id=bl.address_id WHERE bl.business_id=b.id"
                    + " AND bl.is_active AND a.discovery_location IS NOT NULL"
                    + " AND ST_DWithin(a.discovery_location,ST_SetSRID(ST_MakePoint(?,?),"
                    + "4326)::geography,?))";
            whereArgs.add(command.longitude());
            whereArgs.add(command.latitude());
            whereArgs.add(command.radiusMeters());
        }
        // Cursor predicates live outside `where` so the total count can reuse
        // the identical filter WHERE without any pagination clause.
        String order;
        String cursorWhere = "";
        var cursorArgs = new ArrayList<Object>();
        if (distance) {
            order = "d.distance_m,b.id";
            where += " AND d.distance_m IS NOT NULL";
            if (command.cursor() != null) {
                var c = decodeDistanceCursor(command.cursor());
                cursorWhere = " AND (d.distance_m,b.id) > (?,?)";
                cursorArgs.add(c.distance());
                cursorArgs.add(c.id());
            }
        } else if (relevant) {
            order = "COALESCE(b.average_rating,-1) DESC,b.review_count DESC,"
                    + "b.created_at DESC,b.id DESC";
            if (command.cursor() != null) {
                var c = decodeRelevanceCursor(command.cursor());
                cursorWhere = " AND (COALESCE(b.average_rating,-1),b.review_count,"
                        + "b.created_at,b.id) < (?,?,?,?)";
                cursorArgs.add(c.rating());
                cursorArgs.add(c.reviewCount());
                cursorArgs.add(Timestamp.from(c.createdAt()));
                cursorArgs.add(c.id());
            }
        } else {
            order = "b.created_at DESC,b.id DESC";
            if (command.cursor() != null) {
                var c = decodeTimeCursor(command.cursor());
                cursorWhere = " AND (b.created_at,b.id) < (?,?)";
                cursorArgs.add(Timestamp.from(c.createdAt()));
                cursorArgs.add(c.id());
            }
        }
        var args = new ArrayList<Object>();
        args.add(viewer);
        args.addAll(lateralArgs);
        args.addAll(whereArgs);
        args.addAll(cursorArgs);
        args.add(limit + 1);
        var rows = jdbc.query("SELECT " + ENRICHED + ",(s.user_id IS NOT NULL) AS saved,"
                        + "d.distance_m FROM business_listings b"
                        + " LEFT JOIN business_categories c ON c.id=b.category_id"
                        + " LEFT JOIN business_saves s ON s.business_id=b.id AND s.user_id=?"
                        + lateral + where + cursorWhere + " ORDER BY " + order + " LIMIT ?",
                BusinessDirectoryService::listed, args.toArray());
        var countArgs = new ArrayList<Object>();
        if (distance) {
            countArgs.addAll(lateralArgs);
        }
        countArgs.addAll(whereArgs);
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM business_listings b"
                        + " LEFT JOIN business_categories c ON c.id=b.category_id"
                        + (distance ? lateral : "") + where,
                Long.class, countArgs.toArray());
        var page = businessPage(rows, viewer, manageable, limit,
                distance ? "distance" : relevant ? "relevant" : "newest", false,
                openStatuses(rows));
        return new DiscoverPage<>(page.items(), page.nextCursor(),
                total == null ? 0 : total);
    }

    private Page<BusinessView> businessPage(List<Listed> source, UUID viewer,
            Set<UUID> manageable, int limit, String sortMode, boolean accountNames) {
        return businessPage(source, viewer, manageable, limit, sortMode,
                accountNames, Map.of());
    }

    private Page<BusinessView> businessPage(List<Listed> source, UUID viewer,
            Set<UUID> manageable, int limit, String sortMode, boolean accountNames,
            Map<UUID, OpenStatus> statuses) {
        var rows = new ArrayList<>(source);
        String next = null;
        if (rows.size() > limit) {
            rows = new ArrayList<>(rows.subList(0, limit));
            var last = rows.get(rows.size() - 1);
            if ("distance".equals(sortMode)) {
                next = encodeDistanceCursor(last.distanceMeters(), last.listing().id());
            } else if ("relevant".equals(sortMode)) {
                var b = last.listing();
                next = encodeRelevanceCursor(
                        b.averageRating() == null ? -1 : b.averageRating().doubleValue(),
                        b.reviewCount(), b.createdAt(), b.id());
            } else {
                next = encodeTimeCursor(last.listing().createdAt(), last.listing().id());
            }
        }
        // Managers see which Business Account owns each profile; resolved once per account.
        Map<UUID, String> names = new java.util.HashMap<>();
        var items = rows.stream().map(item -> {
            var b = item.listing();
            boolean canManage = viewer.equals(b.ownerUserId())
                    || b.businessAccountId() != null
                    && manageable.contains(b.businessAccountId());
            String accountName = accountNames && b.businessAccountId() != null
                    ? names.computeIfAbsent(b.businessAccountId(), id -> businessAccounts
                            .accountSummary(id)
                            .map(BusinessAccountsApi.BusinessAccountSummary::accountName)
                            .orElse(""))
                    : null;
            return view(item, canManage,
                    accountName == null || accountName.isEmpty() ? null : accountName,
                    statuses.get(b.id()), null);
        }).toList();
        return new Page<>(items, next);
    }

    /**
     * Opening status per listed business, computed from the first active
     * branch that publishes hours (primary branch preferred — same ordering
     * as primary_city). One batched query per page; businesses without hours
     * get no status so cards hide the line instead of guessing.
     */
    private Map<UUID, OpenStatus> openStatuses(List<Listed> rows) {
        if (rows.isEmpty()) {
            return Map.of();
        }
        var ids = rows.stream().map(item -> item.listing().id()).distinct().toList();
        String placeholders = String.join(",", java.util.Collections.nCopies(
                ids.size(), "?"));
        var hours = jdbc.query("SELECT bl.business_id,bl.id AS location_id,bl.timezone,"
                        + "h.day_of_week,h.open_time,h.close_time,h.is_closed"
                        + " FROM business_locations bl"
                        + " JOIN business_hours h ON h.business_location_id=bl.id"
                        + " WHERE bl.business_id IN (" + placeholders + ")"
                        + " AND bl.is_active"
                        + " ORDER BY bl.business_id,bl.is_primary DESC,bl.created_at,"
                        + "bl.id,h.day_of_week",
                (rs, i) -> new BranchHour(rs.getObject("business_id", UUID.class),
                        rs.getObject("location_id", UUID.class), rs.getString("timezone"),
                        rs.getInt("day_of_week"), time(rs, "open_time"),
                        time(rs, "close_time"), rs.getBoolean("is_closed")),
                ids.toArray());
        // First branch (in ORDER BY sequence) per business wins its hours.
        Map<UUID, UUID> branchOf = new HashMap<>();
        Map<UUID, List<BranchHour>> byBusiness = new HashMap<>();
        for (var hour : hours) {
            branchOf.putIfAbsent(hour.businessId(), hour.locationId());
            byBusiness.computeIfAbsent(hour.businessId(), k -> new ArrayList<>())
                    .add(hour);
        }
        Map<UUID, OpenStatus> statuses = new HashMap<>();
        byBusiness.forEach((businessId, branchHours) -> {
            UUID branch = branchOf.get(businessId);
            var first = branchHours.stream()
                    .filter(hour -> hour.locationId().equals(branch)).toList();
            if (first.isEmpty()) {
                return;
            }
            statuses.put(businessId, evaluate(first.get(0).timezone(), first));
        });
        return statuses;
    }

    /**
     * Resolve "open now / closes at / next opens at" for one branch in its
     * timezone. day_of_week uses ISO 1–7 (Mon–Sun), matching business_hours.
     * Overnight intervals (open &gt; close) stay open past midnight.
     */
    static OpenStatus evaluate(String timezone, List<BranchHour> hours) {
        ZonedDateTime now;
        try {
            now = ZonedDateTime.now(ZoneId.of(timezone == null || timezone.isBlank()
                    ? "UTC" : timezone.trim()));
        } catch (RuntimeException e) {
            return null;
        }
        Map<Integer, BranchHour> byDay = new HashMap<>();
        for (var hour : hours) {
            byDay.put(hour.dayOfWeek(), hour);
        }
        int dow = now.getDayOfWeek().getValue();
        LocalTime t = now.toLocalTime();
        var today = byDay.get(dow);
        if (today != null && !today.closed()) {
            if (today.open().isBefore(today.close())) {
                if (!t.isBefore(today.open()) && t.isBefore(today.close())) {
                    return new OpenStatus(true, fmt(today.close()), 0,
                            weekday(dow));
                }
            } else if (!t.isBefore(today.open())) {
                // Overnight interval: opened today, closes tomorrow.
                return new OpenStatus(true, fmt(today.close()), 1,
                        weekday(dow == 7 ? 1 : dow + 1));
            }
        }
        // Continuation of yesterday's overnight interval.
        var yesterday = byDay.get(dow == 1 ? 7 : dow - 1);
        if (yesterday != null && !yesterday.closed()
                && !yesterday.open().isBefore(yesterday.close())
                && t.isBefore(yesterday.close())) {
            return new OpenStatus(true, fmt(yesterday.close()), 0, weekday(dow));
        }
        for (int offset = 0; offset <= 7; offset++) {
            int boundaryDay = ((dow - 1 + offset) % 7) + 1;
            var row = byDay.get(boundaryDay);
            if (row == null || row.closed()) {
                continue;
            }
            if (offset == 0 && !t.isBefore(row.open())) {
                continue;
            }
            return new OpenStatus(false, fmt(row.open()), offset,
                    weekday(boundaryDay));
        }
        // Hours exist but every day is marked closed — "Closed now" with no
        // upcoming opening time.
        return new OpenStatus(false, null, 0, null);
    }

    private static String weekday(int isoDayOfWeek) {
        return java.time.DayOfWeek.of(isoDayOfWeek).name().charAt(0)
                + java.time.DayOfWeek.of(isoDayOfWeek).name()
                        .substring(1).toLowerCase(Locale.ROOT);
    }

    private static String fmt(LocalTime time) {
        return time.format(DateTimeFormatter.ofPattern("HH:mm"));
    }

    private static LocalTime time(ResultSet rs, String column) throws SQLException {
        var value = rs.getTime(column);
        return value == null ? null : value.toLocalTime();
    }

    record BranchHour(UUID businessId, UUID locationId, String timezone,
            int dayOfWeek, LocalTime open, LocalTime close, boolean closed) {
    }

    record OpenStatus(boolean open, String time, int day, String weekday) {
    }

    /** Saved listings with the same current public visibility policy as discovery. */
    public Page<BusinessView> saved(UUID viewer, String cursor, int size) {
        int limit = clamp(size);
        var manageable = manageableAccounts(viewer);
        var memberships = community.membershipsOf(viewer);
        var args = new ArrayList<Object>();
        args.add(viewer);
        String where = " WHERE sv.user_id=? AND b.status='PUBLISHED'"
                + " AND b.deleted_at IS NULL" + ACCOUNT_ACTIVE;
        var profileCountry = identity.profileSummary(viewer)
                .map(ProfileSummary::currentCountryId).orElse(null);
        String countryVisibility = profileCountry == null ? "FALSE"
                : "(b.visibility_scope='COUNTRY' AND b.country_id=?)";
        if (profileCountry != null) {
            args.add(profileCountry);
        }
        String communityVisibility = "FALSE";
        if (!memberships.isEmpty()) {
            String ph = String.join(",", java.util.Collections.nCopies(
                    memberships.size(), "?"));
            communityVisibility = "((b.visibility_scope='COMMUNITY' AND b.community_id IN ("
                    + ph + ")) OR (b.visibility_scope='SELECTED_COMMUNITIES' AND EXISTS"
                    + " (SELECT 1 FROM business_listing_communities bc"
                    + " WHERE bc.business_listing_id=b.id AND bc.community_id IN (" + ph + "))))";
            memberships.forEach(m -> args.add(m.communityId()));
            memberships.forEach(m -> args.add(m.communityId()));
        }
        where += " AND (" + countryVisibility + " OR " + communityVisibility + ")";
        if (cursor != null) {
            var c = decodeTimeCursor(cursor);
            where += " AND (sv.created_at,b.id) < (?,?)";
            args.add(Timestamp.from(c.createdAt()));
            args.add(c.id());
        }
        args.add(limit + 1);
        var rows = new ArrayList<>(jdbc.query("SELECT " + ENRICHED + ",TRUE AS saved,"
                        + "NULL::double precision AS distance_m,sv.created_at AS saved_at"
                        + " FROM business_saves sv JOIN business_listings b ON b.id=sv.business_id"
                        + " LEFT JOIN business_categories c ON c.id=b.category_id" + where
                        + " ORDER BY sv.created_at DESC,b.id DESC LIMIT ?",
                (rs, i) -> new SavedListed(listed(rs, i), ts(rs, "saved_at")),
                args.toArray()));
        String next = null;
        if (rows.size() > limit) {
            rows = new ArrayList<>(rows.subList(0, limit));
            var last = rows.get(rows.size() - 1);
            next = encodeTimeCursor(last.savedAt(), last.item().listing().id());
        }
        var statuses = openStatuses(rows.stream().map(SavedListed::item).toList());
        return new Page<>(rows.stream().map(row -> {
            var item = row.item();
            var b = item.listing();
            boolean canManage = viewer.equals(b.ownerUserId())
                    || b.businessAccountId() != null && manageable.contains(b.businessAccountId());
            return view(item, canManage, null, statuses.get(b.id()), null);
        }).toList(), next);
    }

    // =================== media ===================

    public List<MediaView> media(UUID viewer, UUID businessId) {
        requireViewable(viewer, businessId);
        return jdbc.query("SELECT media_id,sort_order,is_cover,is_logo FROM business_media"
                        + " WHERE business_id=? ORDER BY sort_order,media_id",
                (rs, i) -> new MediaView(rs.getObject("media_id", UUID.class),
                        rs.getInt("sort_order"), role(rs.getBoolean("is_cover"),
                                rs.getBoolean("is_logo"))), businessId);
    }

    @Transactional
    public MediaView attachMedia(UUID actor, UUID businessId, UUID mediaId,
            int sortOrder, String requestedRole) {
        requireManaged(actor, businessId);
        if (sortOrder < 0 || sortOrder > 10000) {
            throw bad("INVALID_SORT_ORDER");
        }
        String role = requestedRole == null ? "GALLERY" : requestedRole;
        validateRole(role);
        validateBusinessMedia(actor, mediaId);
        lockListing(businessId);
        Integer attached = jdbc.queryForObject("SELECT count(*) FROM business_media"
                + " WHERE business_id=? AND media_id<>?", Integer.class, businessId, mediaId);
        if (attached != null && attached >= MAX_MEDIA) {
            throw conflict("BUSINESS_MEDIA_LIMIT");
        }
        int order = sortOrderTaken(businessId, mediaId, sortOrder)
                ? jdbc.queryForObject("SELECT COALESCE(MAX(sort_order),-1)+1 FROM business_media"
                        + " WHERE business_id=? AND media_id<>?", Integer.class, businessId, mediaId)
                : sortOrder;
        if (!"GALLERY".equals(role)) {
            jdbc.update("UPDATE business_media SET is_cover=false,is_logo=false"
                            + " WHERE business_id=? AND media_id<>? AND "
                            + ("COVER".equals(role) ? "is_cover" : "is_logo"),
                    businessId, mediaId);
        }
        jdbc.update("INSERT INTO business_media(business_id,media_id,sort_order,is_cover,"
                        + "is_logo) VALUES(?,?,?,?,?) ON CONFLICT(business_id,media_id)"
                        + " DO UPDATE SET sort_order=EXCLUDED.sort_order,"
                        + "is_cover=EXCLUDED.is_cover,is_logo=EXCLUDED.is_logo",
                businessId, mediaId, order, "COVER".equals(role), "LOGO".equals(role));
        audit(actor, "BUSINESS_MEDIA_ATTACHED", "BUSINESS", businessId);
        return new MediaView(mediaId, order, role);
    }

    @Transactional
    public MediaView updateMedia(UUID actor, UUID businessId, UUID mediaId,
            Integer sortOrder, String requestedRole) {
        requireManaged(actor, businessId);
        lockListing(businessId);
        var current = media(actor, businessId).stream()
                .filter(m -> m.mediaId().equals(mediaId)).findFirst()
                .orElseThrow(() -> notFound("BUSINESS_MEDIA_NOT_FOUND"));
        int order = sortOrder == null ? current.sortOrder() : sortOrder;
        String role = requestedRole == null ? current.role() : requestedRole;
        if (order < 0 || order > 10000) {
            throw bad("INVALID_SORT_ORDER");
        }
        validateRole(role);
        if (order != current.sortOrder() && sortOrderTaken(businessId, mediaId, order)) {
            // Swap with the occupant; -1 parks this row so UNIQUE(business_id,sort_order) holds.
            jdbc.update("UPDATE business_media SET sort_order=-1 WHERE business_id=? AND media_id=?",
                    businessId, mediaId);
            jdbc.update("UPDATE business_media SET sort_order=? WHERE business_id=? AND sort_order=?",
                    current.sortOrder(), businessId, order);
        }
        if (!"GALLERY".equals(role)) {
            jdbc.update("UPDATE business_media SET is_cover=false,is_logo=false"
                            + " WHERE business_id=? AND media_id<>? AND "
                            + ("COVER".equals(role) ? "is_cover" : "is_logo"),
                    businessId, mediaId);
        }
        jdbc.update("UPDATE business_media SET sort_order=?,is_cover=?,is_logo=?"
                        + " WHERE business_id=? AND media_id=?", order, "COVER".equals(role),
                "LOGO".equals(role), businessId, mediaId);
        audit(actor, "BUSINESS_MEDIA_UPDATED", "BUSINESS", businessId);
        return new MediaView(mediaId, order, role);
    }

    @Transactional
    public List<MediaView> replaceMedia(UUID actor, UUID businessId, UUID logo, UUID cover,
            List<UUID> gallery) {
        requireManaged(actor, businessId);
        lockListing(businessId);
        var wanted = new ArrayList<MediaView>();
        if (logo != null) {
            wanted.add(new MediaView(logo, 0, "LOGO"));
        }
        if (cover != null) {
            wanted.add(new MediaView(cover, wanted.size(), "COVER"));
        }
        for (UUID id : gallery) {
            wanted.add(new MediaView(id, wanted.size(), "GALLERY"));
        }
        var ids = wanted.stream().map(MediaView::mediaId).collect(Collectors.toSet());
        if (ids.size() < wanted.size()) {
            throw bad("BUSINESS_MEDIA_REPEATED");
        }
        if (ids.size() > MAX_MEDIA) {
            throw conflict("BUSINESS_MEDIA_LIMIT");
        }
        var stored = media(actor, businessId).stream().map(MediaView::mediaId).collect(Collectors.toSet());
        ids.stream().filter(id -> !stored.contains(id)).forEach(id -> validateBusinessMedia(actor, id));
        jdbc.update("DELETE FROM business_media WHERE business_id=?", businessId);
        for (var item : wanted) {
            jdbc.update("INSERT INTO business_media(business_id,media_id,sort_order,is_cover,is_logo)"
                            + " VALUES(?,?,?,?,?)", businessId, item.mediaId(), item.sortOrder(),
                    "COVER".equals(item.role()), "LOGO".equals(item.role()));
        }
        // As when one photo is taken off: whoever uploaded it gets it deleted, a colleague doesn't.
        for (UUID id : stored) {
            if (!ids.contains(id) && media.asset(id).filter(a -> actor.equals(a.ownerId())).isPresent()) {
                media.deleteAsset(actor, id);
            }
        }
        audit(actor, "BUSINESS_MEDIA_REPLACED", "BUSINESS", businessId);
        return wanted;
    }

    @Transactional
    public void detachMedia(UUID actor, UUID businessId, UUID mediaId) {
        requireManaged(actor, businessId);
        var asset = media.asset(mediaId).orElseThrow(() -> notFound("MEDIA_NOT_FOUND"));
        if (jdbc.update("DELETE FROM business_media WHERE business_id=? AND media_id=?",
                businessId, mediaId) == 0) {
            throw notFound("BUSINESS_MEDIA_NOT_FOUND");
        }
        if (actor.equals(asset.ownerId())) {
            media.deleteAsset(actor, mediaId);
        }
        audit(actor, "BUSINESS_MEDIA_DETACHED", "BUSINESS", businessId);
    }

    public String mediaDownloadUrl(UUID viewer, UUID businessId, UUID mediaId) {
        requireViewable(viewer, businessId);
        Integer count = jdbc.queryForObject("SELECT count(*) FROM business_media"
                + " WHERE business_id=? AND media_id=?", Integer.class, businessId, mediaId);
        if (count == null || count == 0) {
            throw notFound("BUSINESS_MEDIA_NOT_FOUND");
        }
        return media.authorizedDownloadUrl(mediaId);
    }

    /**
     * Serializes writes per business: media sort-order checks and swaps, branch counts and
     * the review aggregates all read-then-write and would otherwise race.
     */
    void lockListing(UUID businessId) {
        jdbc.query("SELECT id FROM business_listings WHERE id=? FOR UPDATE",
                (rs, i) -> rs.getObject(1, UUID.class), businessId);
    }

    private boolean sortOrderTaken(UUID businessId, UUID mediaId, int sortOrder) {
        Integer count = jdbc.queryForObject("SELECT count(*) FROM business_media"
                + " WHERE business_id=? AND sort_order=? AND media_id<>?", Integer.class,
                businessId, sortOrder, mediaId);
        return count != null && count > 0;
    }

    private void validateBusinessMedia(UUID actor, UUID mediaId) {
        var asset = media.asset(mediaId).orElseThrow(() -> bad("MEDIA_NOT_FOUND"));
        if (!actor.equals(asset.ownerId())) {
            throw forbidden("MEDIA_NOT_OWNED");
        }
        if (!"READY".equals(asset.status())) {
            throw bad("MEDIA_NOT_READY");
        }
        if (!"BUSINESS".equals(asset.purpose())) {
            throw bad("MEDIA_WRONG_PURPOSE");
        }
    }

    private static void validateRole(String role) {
        if (!Set.of("LOGO", "COVER", "GALLERY").contains(role)) {
            throw bad("INVALID_MEDIA_ROLE");
        }
    }

    private static String role(boolean cover, boolean logo) {
        return cover ? "COVER" : logo ? "LOGO" : "GALLERY";
    }

    // =================== messaging ===================

    public UUID contact(UUID actor, UUID businessId) {
        var b = requirePubliclyViewable(actor, businessId);
        if (canManage(actor, b)) {
            throw conflict("CANNOT_CONTACT_OWN_BUSINESS");
        }
        return messaging.ensureContextConversation(actor, null, "BUSINESS_PROFILE",
                businessId, b.ownerUserId(), b.businessAccountId());
    }
}
