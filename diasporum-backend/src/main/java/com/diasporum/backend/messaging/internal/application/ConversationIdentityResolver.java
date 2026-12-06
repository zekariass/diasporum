package com.diasporum.backend.messaging.internal.application;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import com.diasporum.backend.messaging.internal.application.MessagingService.ConversationRow;

/**
 * Resolves the customer-facing identity of a business conversation side.
 *
 * <p>A Business Account is a workspace — what the counterparty must see is the
 * public business identity the conversation is actually about: the
 * {@code business_listings} profile for BUSINESS_PROFILE threads, the shop for
 * SHOP* threads, the service provider for SERVICE_REQUEST threads, and the
 * account's primary published listing everywhere else. Falls back to the bare
 * account name when no public surface exists yet. Resolution is batched per
 * page of conversations so inbox reads stay cheap.
 */
@Component
public class ConversationIdentityResolver {

    /**
     * Public identity for a business side. {@code publicProfileType}/{@code
     * publicProfileId} point at the navigable public surface (BUSINESS_LISTING,
     * SHOP, SERVICE_PROVIDER) — {@code ACCOUNT} means no public surface
     * resolved and the bare workspace name is shown.
     */
    public record PublicIdentity(String displayName, UUID avatarMediaId,
            boolean verified, String publicProfileType, UUID publicProfileId,
            boolean showStaffIdentity) {
    }

    /** Key identifying one business side of one conversation. */
    public record SideKey(UUID businessAccountId, String contextType,
            UUID contextId) {
    }

    /**
     * Key identifying a personal (non-business) conversation side that may
     * still carry a public surface — an INDIVIDUAL marketplace seller's
     * shop side is stored as a plain user endpoint.
     */
    public record PersonalSideKey(UUID userId, String contextType,
            UUID contextId) {
    }

    /**
     * Bundled projection: business-side identities plus shop surfaces for
     * INDIVIDUAL-seller personal sides.
     */
    public record Identities(Map<SideKey, PublicIdentity> business,
            Map<PersonalSideKey, PublicIdentity> personalSellers) {
    }

    private final JdbcTemplate jdbc;

    public ConversationIdentityResolver(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static SideKey keyOf(ConversationRow c,
            MessagingService.Endpoint e) {
        return new SideKey(e.businessAccountId(), c.contextType(), c.contextId());
    }

    /** All business sides of a conversation (0–2). */
    static List<SideKey> sideKeysOf(ConversationRow c) {
        var keys = new ArrayList<SideKey>(2);
        if (c.participantABizId() != null) {
            keys.add(keyOf(c, c.endpointA()));
        }
        if (c.participantBBizId() != null) {
            keys.add(keyOf(c, c.endpointB()));
        }
        return keys;
    }

    /**
     * Resolves identities for every business side across the page.
     * Queries are batched by resource kind — never one query per row.
     */
    public Map<SideKey, PublicIdentity> resolveAll(
            Collection<ConversationRow> rows) {
        var wanted = new LinkedHashSet<SideKey>();
        for (ConversationRow c : rows) {
            wanted.addAll(sideKeysOf(c));
        }
        return resolveSides(wanted);
    }

    /** Resolves arbitrary business sides (e.g. message-request endpoints). */
    public Map<SideKey, PublicIdentity> resolveSides(
            Collection<SideKey> wantedKeys) {
        var wanted = new LinkedHashSet<>(wantedKeys);
        var result = new LinkedHashMap<SideKey, PublicIdentity>();
        if (wanted.isEmpty()) {
            return result;
        }

        // Account display names + platform verification for every account.
        Set<UUID> bizIds = new LinkedHashSet<>();
        for (SideKey k : wanted) {
            bizIds.add(k.businessAccountId());
        }
        Map<UUID, AccountBasics> accounts = accountBasics(bizIds);

        // 1. BUSINESS_PROFILE context → the listing itself.
        Set<UUID> profileListingIds = new LinkedHashSet<>();
        for (SideKey k : wanted) {
            if ("BUSINESS_PROFILE".equals(k.contextType()) && k.contextId() != null) {
                profileListingIds.add(k.contextId());
            }
        }
        Map<UUID, ListingRow> listingsById = listingsByIds(profileListingIds);

        // 2. SHOP* context → shop (direct, via product, via seller order).
        Set<UUID> shopIds = new LinkedHashSet<>();
        Set<UUID> productIds = new LinkedHashSet<>();
        Set<UUID> sellerOrderIds = new LinkedHashSet<>();
        for (SideKey k : wanted) {
            if (k.contextId() == null) {
                continue;
            }
            switch (k.contextType()) {
                case "SHOP" -> shopIds.add(k.contextId());
                case "SHOP_PRODUCT" -> productIds.add(k.contextId());
                case "SHOP_ORDER" -> sellerOrderIds.add(k.contextId());
                default -> { }
            }
        }
        Map<UUID, UUID> productShop = productShopIds(productIds);
        Map<UUID, UUID> orderShop = sellerOrderShopIds(sellerOrderIds);
        shopIds.addAll(productShop.values());
        shopIds.addAll(orderShop.values());
        Map<UUID, ShopRow> shopsById = shopsByIds(shopIds);

        // 3. SERVICE_REQUEST → the account's service provider profile.
        Set<UUID> providerAccounts = new LinkedHashSet<>();
        for (SideKey k : wanted) {
            if ("SERVICE_REQUEST".equals(k.contextType())) {
                providerAccounts.add(k.businessAccountId());
            }
        }
        Map<UUID, ProviderRow> providersByAccount = providersByAccounts(providerAccounts);

        // 4. Fallback: earliest published listing per remaining account.
        Set<UUID> fallbackAccounts = new LinkedHashSet<>(bizIds);
        Map<UUID, ListingRow> primaryListing = primaryListingsByAccounts(fallbackAccounts);

        for (SideKey k : wanted) {
            var account = accounts.get(k.businessAccountId());
            result.put(k, resolve(k, account, listingsById, productShop,
                    orderShop, shopsById, providersByAccount, primaryListing));
        }
        return result;
    }

    /** Convenience single-conversation variant. */
    public Map<SideKey, PublicIdentity> resolveAll(ConversationRow c) {
        return resolveAll(List.of(c));
    }

    /**
     * Business-side identities plus shop surfaces for INDIVIDUAL-seller
     * personal sides — one batch over the page.
     */
    public Identities resolveIdentities(Collection<ConversationRow> rows) {
        return new Identities(resolveAll(rows), personalSellerIdentities(rows));
    }

    /**
     * INDIVIDUAL marketplace sellers have no business account, so their
     * conversation side is a personal endpoint — yet for the customer it
     * must still render as the shop. Maps every personal side that owns the
     * context shop (SHOP* contexts only) to that shop's public surface;
     * all other personal sides keep their own profile name.
     */
    public Map<PersonalSideKey, PublicIdentity> personalSellerIdentities(
            Collection<ConversationRow> rows) {
        var shopIds = new LinkedHashSet<UUID>();
        var productIds = new LinkedHashSet<UUID>();
        var sellerOrderIds = new LinkedHashSet<UUID>();
        for (ConversationRow c : rows) {
            if (c.contextId() == null || c.contextType() == null) {
                continue;
            }
            switch (c.contextType()) {
                case "SHOP" -> shopIds.add(c.contextId());
                case "SHOP_PRODUCT" -> productIds.add(c.contextId());
                case "SHOP_ORDER" -> sellerOrderIds.add(c.contextId());
                default -> { }
            }
        }
        var result = new LinkedHashMap<PersonalSideKey, PublicIdentity>();
        if (shopIds.isEmpty() && productIds.isEmpty()
                && sellerOrderIds.isEmpty()) {
            return result;
        }
        Map<UUID, UUID> productShop = productShopIds(productIds);
        Map<UUID, UUID> orderShop = sellerOrderShopIds(sellerOrderIds);
        shopIds.addAll(productShop.values());
        shopIds.addAll(orderShop.values());
        Map<UUID, ShopRow> shopsById = shopsByIds(shopIds);

        for (ConversationRow c : rows) {
            if (c.contextId() == null || c.contextType() == null) {
                continue;
            }
            UUID shopId = switch (c.contextType()) {
                case "SHOP" -> c.contextId();
                case "SHOP_PRODUCT" -> productShop.get(c.contextId());
                case "SHOP_ORDER" -> orderShop.get(c.contextId());
                default -> null;
            };
            var s = shopId == null ? null : shopsById.get(shopId);
            // owner_user_id is only set for INDIVIDUAL sellers (schema CHECK).
            if (s == null || s.ownerUserId() == null) {
                continue;
            }
            var surface = new PublicIdentity(s.name(), s.logoMediaId(),
                    s.verified(), "SHOP", s.id(), false);
            for (var e : new MessagingService.Endpoint[]{
                    c.endpointA(), c.endpointB()}) {
                if (e.businessAccountId() == null
                        && e.userId().equals(s.ownerUserId())) {
                    result.put(new PersonalSideKey(e.userId(),
                            c.contextType(), c.contextId()), surface);
                }
            }
        }
        return result;
    }

    private PublicIdentity resolve(SideKey k, AccountBasics account,
            Map<UUID, ListingRow> listingsById, Map<UUID, UUID> productShop,
            Map<UUID, UUID> orderShop, Map<UUID, ShopRow> shopsById,
            Map<UUID, ProviderRow> providersByAccount,
            Map<UUID, ListingRow> primaryListing) {
        boolean accountVerified = account != null && account.identityVerified();
        boolean showStaff = account != null && account.showStaffIdentity();
        String accountName = account != null ? account.accountName() : "Business";

        PublicIdentity ctxIdentity = null;
        switch (k.contextType()) {
            case "BUSINESS_PROFILE" -> {
                var l = listingsById.get(k.contextId());
                if (l != null) {
                    ctxIdentity = new PublicIdentity(l.name(), l.coverMediaId(),
                            accountVerified || "VERIFIED".equals(l.verificationStatus()),
                            "BUSINESS_LISTING", l.id(), showStaff);
                }
            }
            case "SHOP", "SHOP_PRODUCT", "SHOP_ORDER" -> {
                UUID shopId = switch (k.contextType()) {
                    case "SHOP" -> k.contextId();
                    case "SHOP_PRODUCT" -> productShop.get(k.contextId());
                    default -> orderShop.get(k.contextId());
                };
                var s = shopId == null ? null : shopsById.get(shopId);
                if (s != null) {
                    ctxIdentity = new PublicIdentity(s.name(), s.logoMediaId(),
                            accountVerified || s.verified(),
                            "SHOP", s.id(), showStaff);
                }
            }
            case "SERVICE_REQUEST" -> {
                var p = providersByAccount.get(k.businessAccountId());
                if (p != null) {
                    ctxIdentity = new PublicIdentity(p.displayName(), null,
                            accountVerified || "VERIFIED".equals(p.verificationStatus()),
                            "SERVICE_PROVIDER", p.id(), showStaff);
                }
            }
            default -> { }
        }
        if (ctxIdentity != null) {
            return ctxIdentity;
        }
        var primary = primaryListing.get(k.businessAccountId());
        if (primary != null) {
            return new PublicIdentity(primary.name(), primary.coverMediaId(),
                    accountVerified || "VERIFIED".equals(primary.verificationStatus()),
                    "BUSINESS_LISTING", primary.id(), showStaff);
        }
        return new PublicIdentity(accountName, null, accountVerified,
                "ACCOUNT", k.businessAccountId(), showStaff);
    }

    private record AccountBasics(String accountName, boolean identityVerified,
            boolean showStaffIdentity) {
    }

    private record ListingRow(UUID id, String name, String verificationStatus,
            UUID coverMediaId) {
    }

    private record ShopRow(UUID id, String name, UUID ownerUserId,
            boolean verified, UUID logoMediaId) {
    }

    private record ProviderRow(UUID id, String displayName,
            String verificationStatus) {
    }

    private static String inClause(Collection<UUID> ids) {
        return String.join(",",
                java.util.Collections.nCopies(ids.size(), "?::uuid"));
    }

    private Map<UUID, AccountBasics> accountBasics(Set<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        var out = new LinkedHashMap<UUID, AccountBasics>();
        jdbc.query("SELECT id,account_name,identity_verified,show_staff_identity"
                        + " FROM business_accounts WHERE id IN (" + inClause(ids) + ")",
                rs -> {
                    while (rs.next()) {
                        out.put(rs.getObject("id", UUID.class),
                                new AccountBasics(rs.getString("account_name"),
                                        rs.getBoolean("identity_verified"),
                                        rs.getBoolean("show_staff_identity")));
                    }
                    return null;
                }, ids.toArray());
        return out;
    }

    private Map<UUID, ListingRow> listingsByIds(Set<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        var out = new LinkedHashMap<UUID, ListingRow>();
        jdbc.query("SELECT l.id,l.name,l.verification_status::text,"
                        + "(SELECT m.media_id FROM business_media m"
                        + " WHERE m.business_id=l.id AND m.is_cover) AS cover_media_id"
                        + " FROM business_listings l"
                        + " WHERE l.id IN (" + inClause(ids) + ")"
                        + " AND l.deleted_at IS NULL",
                rs -> {
                    while (rs.next()) {
                        out.put(rs.getObject("id", UUID.class),
                                new ListingRow(rs.getObject("id", UUID.class),
                                        rs.getString("name"),
                                        rs.getString("verification_status"),
                                        rs.getObject("cover_media_id", UUID.class)));
                    }
                    return null;
                }, ids.toArray());
        return out;
    }

    /** Earliest published listing per account — the default public face. */
    private Map<UUID, ListingRow> primaryListingsByAccounts(Set<UUID> accountIds) {
        if (accountIds.isEmpty()) {
            return Map.of();
        }
        var out = new LinkedHashMap<UUID, ListingRow>();
        jdbc.query("SELECT DISTINCT ON (l.business_account_id)"
                        + " l.business_account_id,l.id,l.name,l.verification_status::text,"
                        + "(SELECT m.media_id FROM business_media m"
                        + " WHERE m.business_id=l.id AND m.is_cover) AS cover_media_id"
                        + " FROM business_listings l"
                        + " WHERE l.business_account_id IN (" + inClause(accountIds) + ")"
                        + " AND l.status='PUBLISHED' AND l.deleted_at IS NULL"
                        + " ORDER BY l.business_account_id,l.created_at,l.id",
                rs -> {
                    while (rs.next()) {
                        out.put(rs.getObject("business_account_id", UUID.class),
                                new ListingRow(rs.getObject("id", UUID.class),
                                        rs.getString("name"),
                                        rs.getString("verification_status"),
                                        rs.getObject("cover_media_id", UUID.class)));
                    }
                    return null;
                }, accountIds.toArray());
        return out;
    }

    private Map<UUID, ShopRow> shopsByIds(Set<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        var out = new LinkedHashMap<UUID, ShopRow>();
        jdbc.query("SELECT s.id,s.name,ms.owner_user_id,"
                        + "(ms.verification_status='VERIFIED') AS verified,"
                        + "(SELECT m.media_id FROM shop_media m"
                        + " WHERE m.shop_id=s.id AND m.media_role='LOGO') AS logo_media_id"
                        + " FROM shops s JOIN marketplace_sellers ms"
                        + " ON ms.id=s.seller_id"
                        + " WHERE s.id IN (" + inClause(ids) + ")",
                rs -> {
                    while (rs.next()) {
                        out.put(rs.getObject("id", UUID.class),
                                new ShopRow(rs.getObject("id", UUID.class),
                                        rs.getString("name"),
                                        rs.getObject("owner_user_id", UUID.class),
                                        rs.getBoolean("verified"),
                                        rs.getObject("logo_media_id", UUID.class)));
                    }
                    return null;
                }, ids.toArray());
        return out;
    }

    private Map<UUID, UUID> productShopIds(Set<UUID> productIds) {
        if (productIds.isEmpty()) {
            return Map.of();
        }
        var out = new LinkedHashMap<UUID, UUID>();
        jdbc.query("SELECT id,shop_id FROM products"
                        + " WHERE id IN (" + inClause(productIds) + ")",
                rs -> {
                    while (rs.next()) {
                        out.put(rs.getObject("id", UUID.class),
                                rs.getObject("shop_id", UUID.class));
                    }
                    return null;
                }, productIds.toArray());
        return out;
    }

    private Map<UUID, UUID> sellerOrderShopIds(Set<UUID> sellerOrderIds) {
        if (sellerOrderIds.isEmpty()) {
            return Map.of();
        }
        var out = new LinkedHashMap<UUID, UUID>();
        jdbc.query("SELECT id,shop_id FROM seller_orders"
                        + " WHERE id IN (" + inClause(sellerOrderIds) + ")",
                rs -> {
                    while (rs.next()) {
                        out.put(rs.getObject("id", UUID.class),
                                rs.getObject("shop_id", UUID.class));
                    }
                    return null;
                }, sellerOrderIds.toArray());
        return out;
    }

    private Map<UUID, ProviderRow> providersByAccounts(Set<UUID> accountIds) {
        if (accountIds.isEmpty()) {
            return Map.of();
        }
        var out = new LinkedHashMap<UUID, ProviderRow>();
        jdbc.query("SELECT id,business_account_id,display_name,verification_status"
                        + " FROM service_providers"
                        + " WHERE business_account_id IN (" + inClause(accountIds) + ")",
                rs -> {
                    while (rs.next()) {
                        out.put(rs.getObject("business_account_id", UUID.class),
                                new ProviderRow(rs.getObject("id", UUID.class),
                                        rs.getString("display_name"),
                                        rs.getString("verification_status")));
                    }
                    return null;
                }, accountIds.toArray());
        return out;
    }

    // =================== conversation context card ===================

    /**
     * Compact summary of the resource a conversation is about — rendered as
     * the context card at the top of the thread. Returns {@code null} when
     * the type carries no card (GENERAL, SPARE_BAG_* — spare-bag has its own
     * header), and a card with {@code available=false} when the resource was
     * removed or is otherwise gone — the conversation still opens.
     */
    public ContextSummary contextSummary(String contextType, UUID contextId) {
        var key = new ContextKey(contextType, contextId);
        return summariesFor(new LinkedHashSet<>(List.of(key))).get(key);
    }

    /** Identifies the resource a conversation is about. */
    public record ContextKey(String contextType, UUID contextId) {
    }

    /**
     * SQL per context type: {@code ctx_id,title,subtitle,image,status}
     * for {@code ids}. One query per distinct type on the page, never one per
     * conversation. Aliased tables keep the correlated image subqueries
     * unambiguous.
     */
    private static final Map<String, String> CONTEXT_SQL = Map.ofEntries(
            Map.entry("PROPERTY_LISTING",
                    "SELECT x.id AS ctx_id,x.title,x.price_amount::text||' '||x.currency_code AS subtitle,"
                            + "(SELECT m.media_id FROM property_listing_media m"
                            + " WHERE m.property_listing_id=x.id ORDER BY m.sort_order LIMIT 1) AS image,"
                            + "x.status::text AS status FROM property_listings x WHERE x.id IN (%s)"),
            Map.entry("VEHICLE_LISTING",
                    "SELECT x.id AS ctx_id,x.title,x.price_amount::text||' '||x.currency_code AS subtitle,"
                            + "(SELECT m.media_id FROM vehicle_listing_media m"
                            + " WHERE m.vehicle_listing_id=x.id AND m.is_cover LIMIT 1) AS image,"
                            + "x.status::text AS status FROM vehicle_listings x WHERE x.id IN (%s)"),
            Map.entry("BUSINESS_PROFILE",
                    "SELECT x.id AS ctx_id,x.name AS title,NULL AS subtitle,"
                            + "(SELECT m.media_id FROM business_media m"
                            + " WHERE m.business_id=x.id AND m.is_cover LIMIT 1) AS image,"
                            + "x.status::text AS status FROM business_listings x"
                            + " WHERE x.id IN (%s) AND x.deleted_at IS NULL"),
            Map.entry("EVENT",
                    "SELECT x.id AS ctx_id,x.title,x.location_name AS subtitle,"
                            + "(SELECT m.media_id FROM event_media m"
                            + " WHERE m.event_id=x.id AND m.is_cover LIMIT 1) AS image,"
                            + "x.status::text AS status FROM events x WHERE x.id IN (%s)"),
            Map.entry("JOB_LISTING",
                    "SELECT x.id AS ctx_id,x.title,x.employer_name AS subtitle,NULL AS image,"
                            + "x.status::text AS status FROM job_listings x WHERE x.id IN (%s)"),
            Map.entry("SERVICE_REQUEST",
                    "SELECT x.id AS ctx_id,x.title,NULL AS subtitle,NULL AS image,x.status::text AS status"
                            + " FROM service_requests x WHERE x.id IN (%s) AND x.deleted_at IS NULL"),
            Map.entry("COMMUNITY_HELP_POST",
                    "SELECT x.id AS ctx_id,left(x.body,140) AS title,NULL AS subtitle,NULL AS image,"
                            + "x.status::text AS status FROM feed_posts x"
                            + " WHERE x.id IN (%s) AND x.deleted_at IS NULL"),
            Map.entry("SHOP",
                    "SELECT x.id AS ctx_id,x.name AS title,NULL AS subtitle,"
                            + "(SELECT m.media_id FROM shop_media m"
                            + " WHERE m.shop_id=x.id AND m.media_role='LOGO' LIMIT 1) AS image,"
                            + "x.status::text AS status FROM shops x WHERE x.id IN (%s)"),
            Map.entry("SHOP_PRODUCT",
                    "SELECT p.id AS ctx_id,p.name AS title,s.name AS subtitle,"
                            + "(SELECT m.media_id FROM product_media m"
                            + " WHERE m.product_id=p.id AND m.media_role='IMAGE'"
                            + " ORDER BY m.display_order LIMIT 1) AS image,"
                            + "p.status::text AS status FROM products p JOIN shops s ON s.id=p.shop_id"
                            + " WHERE p.id IN (%s) AND p.deleted_at IS NULL"),
            // The seller-order card names its shop - the shop join was
            // missing, so the thread detail failed for every order thread.
            Map.entry("SHOP_ORDER",
                    "SELECT o.id AS ctx_id,'Order '||o.seller_order_number AS title,"
                            + "s.name AS subtitle,NULL AS image,o.status::text AS status"
                            + " FROM seller_orders o JOIN shops s ON s.id=o.shop_id"
                            + " WHERE o.id IN (%s)"));

    /**
     * Batched context cards for a page of conversations. Types without a
     * card (GENERAL, SPARE_BAG_*) are absent from the result; a context whose
     * resource is gone maps to a card with {@code available=false}.
     */
    public Map<ContextKey, ContextSummary> contextSummaries(
            Collection<ConversationRow> rows) {
        var keys = new LinkedHashSet<ContextKey>();
        for (ConversationRow c : rows) {
            keys.add(new ContextKey(c.contextType(), c.contextId()));
        }
        return summariesFor(keys);
    }

    private Map<ContextKey, ContextSummary> summariesFor(
            Set<ContextKey> keys) {
        var byType = new LinkedHashMap<String, Set<UUID>>();
        for (ContextKey k : keys) {
            if (k.contextId() != null && k.contextType() != null
                    && CONTEXT_SQL.containsKey(k.contextType())) {
                byType.computeIfAbsent(k.contextType(),
                        t -> new LinkedHashSet<>()).add(k.contextId());
            }
        }
        var result = new LinkedHashMap<ContextKey, ContextSummary>();
        byType.forEach((type, ids) -> {
            var found = new LinkedHashMap<UUID, ContextSummary>();
            jdbc.query(CONTEXT_SQL.get(type).formatted(inClause(ids)),
                    rs -> {
                        while (rs.next()) {
                            found.put(rs.getObject("ctx_id", UUID.class),
                                    new ContextSummary(rs.getString("title"),
                                            rs.getString("subtitle"),
                                            rs.getObject("image", UUID.class),
                                            rs.getString("status"), true));
                        }
                        return null;
                    }, ids.toArray());
            for (UUID id : ids) {
                result.put(new ContextKey(type, id), found.getOrDefault(id,
                        new ContextSummary(null, null, null, null, false)));
            }
        });
        return result;
    }

    /**
     * One context card. {@code available=false} marks a deleted or
     * inaccessible target — the client can still open the conversation and
     * shows a graceful placeholder.
     */
    public record ContextSummary(String title, String subtitle,
            UUID imageMediaId, String status, boolean available) {
    }
}
