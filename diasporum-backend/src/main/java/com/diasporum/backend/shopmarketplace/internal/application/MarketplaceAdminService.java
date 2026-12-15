package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.instant;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.pageSize;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Page;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Platform moderation and market governance for the shop marketplace. Every write is
 * recorded in the shared moderation_actions/audit tables. Content moderation (sellers, shops,
 * products, reviews) is gated on PLATFORM_ADMIN or PLATFORM_MODERATOR, global or scoped to the
 * target's country; pending queues list only targets in the moderator's countries. Settings
 * that move money (market tax/checkout/currency settings, commission rules) require a global
 * PLATFORM_ADMIN.
 */
@Service
public class MarketplaceAdminService {
    private static final Set<String> MARKET_STATUSES = Set.of("DISABLED", "BROWSING_ONLY", "ACTIVE", "SUSPENDED");
    private static final Set<String> SHOP_ACTIONS = Set.of("APPROVE", "REJECT", "SUSPEND", "RESTRICT", "REINSTATE");
    private static final Set<String> SELLER_ACTIONS = Set.of("APPROVE", "REJECT", "SUSPEND", "RESTRICT", "REINSTATE");
    private static final Set<String> PRODUCT_ACTIONS = Set.of("APPROVE", "REJECT", "REMOVE");
    private static final Set<String> REVIEW_ACTIONS = Set.of("APPROVE", "REJECT", "HIDE", "REMOVE");
    private static final String MODERATOR_ROLES = "role_key IN('PLATFORM_ADMIN','PLATFORM_MODERATOR')";

    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final InventoryService inventory;
    private final SellerAccessPolicy policy;
    private final PaymentsApi payments;

    public MarketplaceAdminService(ShopSupport support, InventoryService inventory, SellerAccessPolicy policy,
            PaymentsApi payments) {
        this.payments = payments;
        this.jdbc = support.jdbc();
        this.support = support;
        this.inventory = inventory;
        this.policy = policy;
    }

    /** Global PLATFORM_ADMIN only: money-moving configuration is never delegated to moderators. */
    private void requireAdmin(UUID actorUserId) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles WHERE user_id=? "
                + "AND role_key='PLATFORM_ADMIN' AND scope_type='GLOBAL' AND revoked_at IS NULL)",
                Boolean.class, actorUserId))) {
            throw forbidden("PLATFORM_ADMIN_REQUIRED");
        }
    }

    /**
     * Queue access: {@code true} for a global moderator, {@code false} for a country-scoped one
     * (queues are then narrowed with {@link #countryScope}); forbidden otherwise.
     */
    boolean requireQueueModerator(UUID actorUserId) {
        Boolean global = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles WHERE user_id=? AND "
                + MODERATOR_ROLES + " AND scope_type='GLOBAL' AND revoked_at IS NULL)", Boolean.class, actorUserId);
        if (Boolean.TRUE.equals(global)) {
            return true;
        }
        if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles WHERE user_id=? AND "
                + MODERATOR_ROLES + " AND scope_type='COUNTRY' AND revoked_at IS NULL)", Boolean.class, actorUserId))) {
            return false;
        }
        throw forbidden("MODERATOR_REQUIRED");
    }

    /** Predicate taking two parameters (global flag, actor) that limits {@code column} to the actor's countries. */
    static String countryScope(String column) {
        return "AND (? OR " + column + " IN (SELECT country_id FROM global_user_roles WHERE user_id=? AND "
                + MODERATOR_ROLES + " AND scope_type='COUNTRY' AND revoked_at IS NULL)) ";
    }

    /** Positional arguments for a scoped, cursor-paginated queue query. */
    static Object[] queueArgs(boolean global, UUID actor, String[] cursor, int limit) {
        List<Object> args = new ArrayList<>(List.of(global, actor));
        if (cursor != null) {
            args.add(cursor[1]);
            args.add(UUID.fromString(cursor[2]));
        }
        args.add(limit + 1);
        return args.toArray();
    }

    void requireModerator(UUID actorUserId, UUID countryId) {
        Boolean global = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles WHERE user_id=? "
                + "AND role_key IN('PLATFORM_ADMIN','PLATFORM_MODERATOR') AND scope_type='GLOBAL' "
                + "AND revoked_at IS NULL)", Boolean.class, actorUserId);
        if (Boolean.TRUE.equals(global)) {
            return;
        }
        if (countryId != null && Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles "
                + "WHERE user_id=? AND country_id=? AND scope_type='COUNTRY' "
                + "AND role_key IN('PLATFORM_ADMIN','PLATFORM_MODERATOR') AND revoked_at IS NULL)",
                Boolean.class, actorUserId, countryId))) {
            return;
        }
        throw forbidden("MODERATOR_REQUIRED");
    }

    public record MarketSetting(UUID countryId, String countryName, String iso2, String marketStatus,
            boolean buyerCheckoutEnabled, boolean sellerOnboardingEnabled, boolean shippingEnabled,
            boolean taxEnabled, String defaultCurrency, List<String> supportedCurrencies,
            Instant enabledAt, String disabledReason, String taxLiableParty) {
    }

    /** Columns of {@link #marketSetting}; {@code taxLiableParty} null = automatic (see TaxService.liableParty). */
    private static final String MARKET_COLUMNS = "SELECT s.country_id,c.name,c.iso2,s.market_status,"
            + "s.buyer_checkout_enabled,s.seller_onboarding_enabled,s.shipping_enabled,s.tax_enabled,"
            + "s.default_currency::text,s.supported_currencies,s.enabled_at,s.disabled_reason,s.tax_liable_party "
            + "FROM marketplace_country_settings s JOIN countries c ON c.id=s.country_id ";

    private static MarketSetting marketSetting(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new MarketSetting(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                rs.getBoolean(5), rs.getBoolean(6), rs.getBoolean(7), rs.getBoolean(8), rs.getString(9),
                List.of((String[]) rs.getArray(10).getArray()), instant(rs, "enabled_at"), rs.getString(12),
                rs.getString(13));
    }

    public List<MarketSetting> markets(UUID actor) {
        requireModerator(actor, null);
        return jdbc.query(MARKET_COLUMNS + "ORDER BY c.name", (rs, i) -> marketSetting(rs));
    }

    public record MarketUpdate(String marketStatus, Boolean buyerCheckoutEnabled, Boolean sellerOnboardingEnabled,
            Boolean shippingEnabled, Boolean taxEnabled, String defaultCurrency, List<String> supportedCurrencies,
            String disabledReason, String taxLiableParty) {
        /** Without the tax liability (left unchanged). */
        public MarketUpdate(String marketStatus, Boolean buyerCheckoutEnabled, Boolean sellerOnboardingEnabled,
                Boolean shippingEnabled, Boolean taxEnabled, String defaultCurrency, List<String> supportedCurrencies,
                String disabledReason) {
            this(marketStatus, buyerCheckoutEnabled, sellerOnboardingEnabled, shippingEnabled, taxEnabled,
                    defaultCurrency, supportedCurrencies, disabledReason, null);
        }
    }

    /** {@link MarketUpdate#taxLiableParty()} value that returns the market to the automatic decision. */
    public static final String TAX_LIABILITY_AUTOMATIC = "AUTO";

    @Transactional
    public MarketSetting updateMarket(UUID actor, UUID countryId, MarketUpdate in) {
        requireAdmin(actor);
        MarketSetting current = jdbc.query(MARKET_COLUMNS + "WHERE s.country_id=? FOR UPDATE OF s",
                rs -> rs.next() ? marketSetting(rs) : null, countryId);
        if (current == null) {
            throw notFound("MARKET_NOT_FOUND");
        }
        String status = in.marketStatus() != null ? in.marketStatus() : current.marketStatus();
        if (!MARKET_STATUSES.contains(status)) {
            throw badRequest("INVALID_MARKET_STATUS");
        }
        boolean checkout = in.buyerCheckoutEnabled() != null ? in.buyerCheckoutEnabled() : current.buyerCheckoutEnabled();
        boolean onboarding = in.sellerOnboardingEnabled() != null ? in.sellerOnboardingEnabled()
                : current.sellerOnboardingEnabled();
        boolean shipping = in.shippingEnabled() != null ? in.shippingEnabled() : current.shippingEnabled();
        boolean tax = in.taxEnabled() != null ? in.taxEnabled() : current.taxEnabled();
        List<String> currencies = in.supportedCurrencies() != null ? in.supportedCurrencies()
                : current.supportedCurrencies();
        String currency = in.defaultCurrency() != null ? in.defaultCurrency() : current.defaultCurrency();
        String reason = in.disabledReason() != null ? in.disabledReason()
                : (status.equals("DISABLED") || status.equals("SUSPENDED") ? current.disabledReason() : null);
        // No FX: a currency newly offered in this market must be one a platform provider account can
        // settle as it is. Currencies already enabled are left alone (they are switched off by hand).
        List<String> added = new ArrayList<>();
        if (currency != null && !currency.equals(current.defaultCurrency())) {
            added.add(currency);
        }
        for (String c : currencies) {
            if (c != null && (current.supportedCurrencies() == null || !current.supportedCurrencies().contains(c))) {
                added.add(c);
            }
        }
        for (String c : added) {
            if (!payments.currencySettleable(c.trim().toUpperCase())) {
                throw conflict("MARKET_CURRENCY_NOT_SETTLEABLE:" + c.trim().toUpperCase());
            }
        }
        // Tax liability: PLATFORM, SELLER, or AUTO (the tax provider decides). Only new orders follow a
        // change; placed orders keep the liability they were placed under.
        String taxLiable = current.taxLiableParty();
        if (in.taxLiableParty() != null) {
            String requested = in.taxLiableParty().trim().toUpperCase();
            if (TAX_LIABILITY_AUTOMATIC.equals(requested)) {
                taxLiable = null;
            } else if (TaxService.LIABLE_PLATFORM.equals(requested) || TaxService.LIABLE_SELLER.equals(requested)) {
                taxLiable = requested;
            } else {
                throw badRequest("INVALID_TAX_LIABLE_PARTY");
            }
        }
        if (jdbc.update("UPDATE marketplace_country_settings SET market_status=?,buyer_checkout_enabled=?,"
                + "seller_onboarding_enabled=?,shipping_enabled=?,tax_enabled=?,default_currency=?,"
                + "supported_currencies=?,disabled_reason=?,enabled_at=CASE WHEN ?='ACTIVE' AND enabled_at IS NULL "
                + "THEN now() ELSE enabled_at END,tax_liable_party=?,updated_at=now() WHERE country_id=?",
                status, checkout, onboarding, shipping, tax, currency,
                currencies.toArray(new String[0]), reason, status, taxLiable, countryId) == 0) {
            throw notFound("MARKET_NOT_FOUND");
        }
        audit(actor, "SHOP_MARKET_UPDATED", "SHOP_MARKET", countryId);
        return jdbc.query(MARKET_COLUMNS + "WHERE s.country_id=?", rs -> rs.next() ? marketSetting(rs) : null,
                countryId);
    }

    public record PendingShop(UUID shopId, String shopName, String slug, UUID sellerId, String sellerDisplayName,
            String sellerType, String status, String marketCountry, Instant submittedAt) {
    }

    public Page<PendingShop> pendingShops(UUID actor, String cursor, Integer size) {
        boolean global = requireQueueModerator(actor);
        int limit = pageSize(size);
        String[] c = ShopSupport.decodeCursor(cursor, "CREATED");
        List<PendingShop> items = new java.util.ArrayList<>(jdbc.query("SELECT s.id,s.name,s.slug,ms.id,"
                + "ms.display_name,ms.seller_type,s.status,c.name,s.created_at FROM shops s "
                + "JOIN marketplace_sellers ms ON ms.id=s.seller_id JOIN countries c ON c.id=s.primary_market_country_id "
                + "WHERE s.status='PENDING_REVIEW' " + countryScope("s.primary_market_country_id")
                + (c == null ? "" : "AND (s.created_at,s.id)<(?::timestamptz,?) ")
                + "ORDER BY s.created_at DESC,s.id DESC LIMIT ?",
                (rs, i) -> new PendingShop(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getObject(4, UUID.class), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8),
                        rs.getTimestamp(9).toInstant()), queueArgs(global, actor, c, limit)));
        String next = null;
        if (items.size() > limit) {
            items = new java.util.ArrayList<>(items.subList(0, limit));
            PendingShop last = items.getLast();
            next = ShopSupport.cursor("CREATED", last.submittedAt().toString(), last.shopId());
        }
        return new Page<>(items, next);
    }

    @Transactional
    public void moderateShop(UUID actor, UUID shopId, String action, String reason) {
        String normalized = action == null ? "" : action.toUpperCase();
        if (!SHOP_ACTIONS.contains(normalized)) {
            throw badRequest("INVALID_MODERATION_ACTION");
        }
        if (reason == null || reason.isBlank()) {
            throw badRequest("REASON_REQUIRED");
        }
        UUID countryId = jdbc.query("SELECT primary_market_country_id FROM shops WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, shopId);
        if (countryId == null) {
            throw notFound("SHOP_NOT_FOUND");
        }
        requireModerator(actor, countryId);
        String newStatus = switch (normalized) {
            case "APPROVE" -> "ACTIVE";
            case "REJECT" -> "REJECTED";
            case "SUSPEND" -> "SUSPENDED";
            case "RESTRICT" -> "RESTRICTED";
            default -> "ACTIVE";
        };
        int updated = switch (normalized) {
            // published_at records that the shop's content was approved (a paused shop resumes without
            // review only while it is set).
            case "APPROVE" -> jdbc.update("UPDATE shops SET status='ACTIVE',published_at=COALESCE(published_at,now()),"
                    + "updated_at=now() WHERE id=? AND status='PENDING_REVIEW'", shopId);
            case "REINSTATE" -> jdbc.update("UPDATE shops SET status='ACTIVE',updated_at=now() WHERE id=? "
                    + "AND status IN ('SUSPENDED','RESTRICTED')", shopId);
            default -> jdbc.update("UPDATE shops SET status=?,updated_at=now() WHERE id=? AND status<>'CLOSED'",
                    newStatus, shopId);
        };
        if (updated == 0) {
            throw notFound("SHOP_NOT_FOUND_OR_STATE");
        }
        jdbc.update("INSERT INTO moderation_actions(moderator_id,country_id,target_type,target_id,action_type,reason,"
                + "metadata) VALUES(?,?,'SHOP',?,?::moderation_action_type,?,?::jsonb)", actor, countryId, shopId,
                moderationActionType(normalized), reason.trim(), "{}");
        notifyShopOwner(shopId, "Your shop was " + pastTense(normalized), reason.trim(),
                "shop-mod:" + shopId + ":" + normalized + ":" + Instant.now().toEpochMilli());
        audit(actor, "SHOP_MODERATED", "SHOP", shopId);
    }

    public record PendingSeller(UUID sellerId, String displayName, String sellerType, String legalCountry,
            String status, Instant createdAt) {
    }

    public Page<PendingSeller> pendingSellers(UUID actor, String cursor, Integer size) {
        boolean global = requireQueueModerator(actor);
        int limit = pageSize(size);
        String[] c = ShopSupport.decodeCursor(cursor, "CREATED");
        List<PendingSeller> items = new java.util.ArrayList<>(jdbc.query("SELECT ms.id,ms.display_name,ms.seller_type,"
                + "c.name,ms.status,ms.created_at FROM marketplace_sellers ms JOIN countries c ON c.id=ms.legal_country_id "
                + "WHERE ms.status='PENDING_REVIEW' " + countryScope("ms.legal_country_id")
                + (c == null ? "" : "AND (ms.created_at,ms.id)<(?::timestamptz,?) ")
                + "ORDER BY ms.created_at DESC,ms.id DESC LIMIT ?",
                (rs, i) -> new PendingSeller(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getString(5), rs.getTimestamp(6).toInstant()),
                queueArgs(global, actor, c, limit)));
        String next = null;
        if (items.size() > limit) {
            items = new java.util.ArrayList<>(items.subList(0, limit));
            PendingSeller last = items.getLast();
            next = ShopSupport.cursor("CREATED", last.createdAt().toString(), last.sellerId());
        }
        return new Page<>(items, next);
    }

    @Transactional
    public void moderateSeller(UUID actor, UUID sellerId, String action, String reason) {
        String normalized = action == null ? "" : action.toUpperCase();
        if (!SELLER_ACTIONS.contains(normalized)) {
            throw badRequest("INVALID_MODERATION_ACTION");
        }
        if (reason == null || reason.isBlank()) {
            throw badRequest("REASON_REQUIRED");
        }
        UUID countryId = jdbc.query("SELECT legal_country_id FROM marketplace_sellers WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sellerId);
        if (countryId == null) {
            throw notFound("SELLER_NOT_FOUND");
        }
        requireModerator(actor, countryId);
        int updated = switch (normalized) {
            case "APPROVE" -> jdbc.update("UPDATE marketplace_sellers SET status='ACTIVE',updated_at=now() "
                    + "WHERE id=? AND status='PENDING_REVIEW'", sellerId);
            case "REJECT" -> jdbc.update("UPDATE marketplace_sellers SET status='REJECTED',updated_at=now() "
                    + "WHERE id=? AND status='PENDING_REVIEW'", sellerId);
            case "REINSTATE" -> jdbc.update("UPDATE marketplace_sellers SET status='ACTIVE',updated_at=now() "
                    + "WHERE id=? AND status IN ('SUSPENDED','RESTRICTED')", sellerId);
            default -> jdbc.update("UPDATE marketplace_sellers SET status=?,updated_at=now() WHERE id=? "
                    + "AND status NOT IN ('CLOSED','REJECTED')", normalized.equals("SUSPEND") ? "SUSPENDED"
                            : "RESTRICTED", sellerId);
        };
        if (updated == 0) {
            throw notFound("SELLER_NOT_FOUND_OR_STATE");
        }
        jdbc.update("INSERT INTO moderation_actions(moderator_id,country_id,target_type,target_id,action_type,reason,"
                + "metadata) VALUES(?,?,'SHOP',?,?::moderation_action_type,?,?::jsonb)", actor, countryId, sellerId,
                moderationActionType(normalized), reason.trim(), "{\"seller\":true}");
        audit(actor, "SHOP_SELLER_MODERATED", "SELLER", sellerId);
    }

    // ------------------------------------------------------------------ product moderation

    public record PendingProduct(UUID productId, String name, String brand, String condition, UUID shopId,
            String shopName, String categoryName, String marketCountry, String status, Instant submittedAt) {
    }

    /** Products awaiting review under MANUAL moderation, newest submission first. */
    public Page<PendingProduct> pendingProducts(UUID actor, String cursor, Integer size) {
        boolean global = requireQueueModerator(actor);
        int limit = pageSize(size);
        String[] c = ShopSupport.decodeCursor(cursor, "UPDATED");
        List<PendingProduct> items = new ArrayList<>(jdbc.query("SELECT p.id,p.name,p.brand,p.condition,s.id,s.name,"
                + "COALESCE((SELECT t.name FROM product_category_translations t WHERE t.category_id=pc.id "
                + "AND t.language_code='en'),pc.category_key),c.name,p.status,p.updated_at FROM products p "
                + "JOIN shops s ON s.id=p.shop_id "
                + "JOIN product_categories pc ON pc.id=p.category_id JOIN countries c ON c.id=s.primary_market_country_id "
                + "WHERE p.status='PENDING_REVIEW' AND p.deleted_at IS NULL " + countryScope("s.primary_market_country_id")
                + (c == null ? "" : "AND (p.updated_at,p.id)<(?::timestamptz,?) ")
                + "ORDER BY p.updated_at DESC,p.id DESC LIMIT ?",
                (rs, i) -> new PendingProduct(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6), rs.getString(7), rs.getString(8),
                        rs.getString(9), rs.getTimestamp(10).toInstant()), queueArgs(global, actor, c, limit)));
        String next = null;
        if (items.size() > limit) {
            items = new ArrayList<>(items.subList(0, limit));
            PendingProduct last = items.getLast();
            next = ShopSupport.cursor("UPDATED", last.submittedAt().toString(), last.productId());
        }
        return new Page<>(items, next);
    }

    /**
     * APPROVE publishes a PENDING_REVIEW product; REJECT returns it to the seller, who may edit and
     * resubmit; REMOVE is a takedown from any state except REMOVED/ARCHIVED and cannot be undone
     * by the seller (publish only accepts DRAFT, REJECTED and PAUSED).
     */
    @Transactional
    public void moderateProduct(UUID actor, UUID productId, String action, String reason) {
        String normalized = action == null ? "" : action.toUpperCase();
        if (!PRODUCT_ACTIONS.contains(normalized)) {
            throw badRequest("INVALID_MODERATION_ACTION");
        }
        if (reason == null || reason.isBlank()) {
            throw badRequest("REASON_REQUIRED");
        }
        Object[] product = jdbc.query("SELECT p.status,s.primary_market_country_id,p.shop_id,p.name FROM products p "
                + "JOIN shops s ON s.id=p.shop_id WHERE p.id=? AND p.deleted_at IS NULL FOR UPDATE OF p",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
                        rs.getString(4)} : null, productId);
        if (product == null) {
            throw notFound("PRODUCT_NOT_FOUND");
        }
        String status = (String) product[0];
        UUID countryId = (UUID) product[1];
        UUID shopId = (UUID) product[2];
        requireModerator(actor, countryId);
        boolean allowed = switch (normalized) {
            case "APPROVE", "REJECT" -> "PENDING_REVIEW".equals(status);
            default -> !Set.of("REMOVED", "ARCHIVED").contains(status);
        };
        if (!allowed) {
            throw ShopSupport.conflict("PRODUCT_NOT_MODERATABLE_FROM_" + status);
        }
        String target = switch (normalized) {
            case "APPROVE" -> "PUBLISHED";
            case "REJECT" -> "REJECTED";
            default -> "REMOVED";
        };
        jdbc.update("UPDATE products SET status=?,published_at=CASE WHEN ?='PUBLISHED' THEN COALESCE(published_at,now()) "
                + "ELSE published_at END,updated_at=now() WHERE id=?", target, target, productId);
        if ("PUBLISHED".equals(target)) {
            // Settles PUBLISHED vs OUT_OF_STOCK exactly as a seller publish under AUTO_APPROVE does.
            inventory.refreshProductStock(productId);
        }
        jdbc.update("INSERT INTO moderation_actions(moderator_id,country_id,target_type,target_id,action_type,reason,"
                + "metadata) VALUES(?,?,'PRODUCT',?,?::moderation_action_type,?,?::jsonb)", actor, countryId, productId,
                contentActionType(normalized), reason.trim(), ShopSupport.json(Map.of("shopId", shopId.toString())));
        notifyShopOwner(shopId, "Listing " + pastTense(normalized) + ": " + product[3], reason.trim(),
                "product-mod:" + productId + ":" + normalized + ":" + Instant.now().toEpochMilli());
        audit(actor, "SHOP_PRODUCT_MODERATED", "PRODUCT", productId);
    }

    // ------------------------------------------------------------------ review moderation

    public record PendingReview(UUID reviewId, String reviewType, UUID targetId, String targetName, UUID shopId,
            String shopName, UUID reviewerUserId, int rating, String text, String status, Instant createdAt) {
    }

    /** Reviews awaiting review; {@code type} is PRODUCT (default) or SHOP. */
    public Page<PendingReview> pendingReviews(UUID actor, String type, String cursor, Integer size) {
        boolean global = requireQueueModerator(actor);
        boolean shopReview = shopReviewType(type);
        int limit = pageSize(size);
        String[] c = ShopSupport.decodeCursor(cursor, "CREATED");
        String select = shopReview
                ? "SELECT r.id,r.shop_id,s.name,s.id,s.name,r.reviewer_user_id,r.rating,r.review_text,r.status,"
                        + "r.created_at FROM shop_reviews r JOIN shops s ON s.id=r.shop_id "
                : "SELECT r.id,r.product_id,p.name,s.id,s.name,r.reviewer_user_id,r.rating,r.review_text,r.status,"
                        + "r.created_at FROM product_reviews r JOIN products p ON p.id=r.product_id "
                        + "JOIN shops s ON s.id=p.shop_id ";
        List<PendingReview> items = new ArrayList<>(jdbc.query(select + "WHERE r.status='PENDING_REVIEW' "
                + countryScope("s.primary_market_country_id")
                + (c == null ? "" : "AND (r.created_at,r.id)<(?::timestamptz,?) ")
                + "ORDER BY r.created_at DESC,r.id DESC LIMIT ?",
                (rs, i) -> new PendingReview(rs.getObject(1, UUID.class), shopReview ? "SHOP" : "PRODUCT",
                        rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5),
                        rs.getObject(6, UUID.class), rs.getInt(7), rs.getString(8), rs.getString(9),
                        rs.getTimestamp(10).toInstant()), queueArgs(global, actor, c, limit)));
        String next = null;
        if (items.size() > limit) {
            items = new ArrayList<>(items.subList(0, limit));
            PendingReview last = items.getLast();
            next = ShopSupport.cursor("CREATED", last.createdAt().toString(), last.reviewId());
        }
        return new Page<>(items, next);
    }

    /**
     * APPROVE publishes a pending (or previously hidden) review; REJECT declines a pending one;
     * HIDE takes a published review out of the catalogue; REMOVE is final. The seller is told
     * when a review first becomes public.
     */
    @Transactional
    public void moderateReview(UUID actor, String type, UUID reviewId, String action, String reason) {
        boolean shopReview = shopReviewType(type);
        String normalized = action == null ? "" : action.toUpperCase();
        if (!REVIEW_ACTIONS.contains(normalized)) {
            throw badRequest("INVALID_MODERATION_ACTION");
        }
        if (reason == null || reason.isBlank()) {
            throw badRequest("REASON_REQUIRED");
        }
        Object[] review = jdbc.query(shopReview
                ? "SELECT r.status,s.primary_market_country_id,s.id,s.seller_id FROM shop_reviews r "
                        + "JOIN shops s ON s.id=r.shop_id WHERE r.id=? FOR UPDATE OF r"
                : "SELECT r.status,s.primary_market_country_id,s.id,s.seller_id FROM product_reviews r "
                        + "JOIN products p ON p.id=r.product_id JOIN shops s ON s.id=p.shop_id WHERE r.id=? FOR UPDATE OF r",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class)} : null, reviewId);
        if (review == null) {
            throw notFound("REVIEW_NOT_FOUND");
        }
        String status = (String) review[0];
        UUID countryId = (UUID) review[1];
        requireModerator(actor, countryId);
        String target = switch (normalized) {
            case "APPROVE" -> Set.of("PENDING_REVIEW", "HIDDEN").contains(status) ? "PUBLISHED" : null;
            case "REJECT" -> "PENDING_REVIEW".equals(status) ? "REJECTED" : null;
            case "HIDE" -> "PUBLISHED".equals(status) ? "HIDDEN" : null;
            default -> "REMOVED".equals(status) ? null : "REMOVED";
        };
        if (target == null) {
            throw ShopSupport.conflict("REVIEW_NOT_MODERATABLE_FROM_" + status);
        }
        jdbc.update("UPDATE " + (shopReview ? "shop_reviews" : "product_reviews")
                + " SET status=?,updated_at=now() WHERE id=?", target, reviewId);
        jdbc.update("INSERT INTO moderation_actions(moderator_id,country_id,target_type,target_id,action_type,reason,"
                + "metadata) VALUES(?,?,?::report_target_type,?,?::moderation_action_type,?,?::jsonb)", actor, countryId,
                shopReview ? "SHOP_REVIEW" : "PRODUCT_REVIEW", reviewId, contentActionType(normalized), reason.trim(),
                "{}");
        if ("PUBLISHED".equals(target) && "PENDING_REVIEW".equals(status)) {
            notifySellerOfReview((UUID) review[3], (UUID) review[2], reviewId);
        }
        audit(actor, "SHOP_REVIEW_MODERATED", shopReview ? "SHOP_REVIEW" : "PRODUCT_REVIEW", reviewId);
    }

    /** Tells the seller's recipients that a review of their shop or one of its products is now public. */
    void notifySellerOfReview(UUID sellerId, UUID shopId, UUID reviewId) {
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MARKETPLACE_ORDER_UPDATE", "New review",
                    "A customer left a review. You can respond from your seller reviews.", "SHOP", shopId,
                    "review-published:" + reviewId + ":" + recipient);
        }
    }

    private static boolean shopReviewType(String type) {
        String normalized = type == null ? "PRODUCT" : type.toUpperCase();
        if (!Set.of("PRODUCT", "SHOP").contains(normalized)) {
            throw badRequest("INVALID_REVIEW_TYPE");
        }
        return "SHOP".equals(normalized);
    }

    private static String contentActionType(String action) {
        return switch (action) {
            case "APPROVE" -> "APPROVE_CONTENT";
            case "REJECT" -> "REJECT_LISTING";
            case "HIDE" -> "HIDE_CONTENT";
            default -> "REMOVE_CONTENT";
        };
    }

    private static String pastTense(String action) {
        return switch (action) {
            case "APPROVE" -> "approved";
            case "REJECT" -> "rejected";
            case "SUSPEND" -> "suspended";
            case "RESTRICT" -> "restricted";
            case "REINSTATE" -> "reinstated";
            case "HIDE" -> "hidden";
            default -> "removed";
        };
    }

    public record CommissionRuleView(UUID id, UUID shopId, UUID categoryId, Integer basisPoints, Long fixedFeeMinor,
            String currencyCode, int priority, Instant effectiveFrom, Instant effectiveUntil, String status) {
    }

    public List<CommissionRuleView> commissionRules(UUID actor, UUID shopId, UUID categoryId) {
        requireModerator(actor, null);
        return jdbc.query("SELECT id,shop_id,category_id,commission_basis_points,fixed_fee_minor,currency_code::text,"
                + "priority,effective_from,effective_until,status FROM marketplace_commission_rules "
                + "WHERE (?::uuid IS NULL OR shop_id=?) AND (?::uuid IS NULL OR category_id=?) ORDER BY priority DESC,"
                + "effective_from DESC", (rs, i) -> new CommissionRuleView(rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
                        rs.getObject(4, Integer.class) == null ? null : rs.getInt(4),
                        rs.getObject(5, Long.class) == null ? null : rs.getLong(5), rs.getString(6), rs.getInt(7),
                        instant(rs, "effective_from"), instant(rs, "effective_until"), rs.getString(10)),
                shopId, shopId, categoryId, categoryId);
    }

    public record CommissionRuleInput(UUID shopId, UUID categoryId, Integer basisPoints, Long fixedFeeMinor,
            String currencyCode, Integer priority, Instant effectiveFrom, Instant effectiveUntil) {
    }

    @Transactional
    public CommissionRuleView createCommissionRule(UUID actor, CommissionRuleInput in) {
        requireAdmin(actor);
        if ((in.basisPoints() == null) == (in.fixedFeeMinor() == null)) {
            throw badRequest("COMMISSION_RATE_REQUIRED");
        }
        if (in.basisPoints() != null && (in.basisPoints() < 0 || in.basisPoints() > 10000)) {
            throw badRequest("INVALID_BASIS_POINTS");
        }
        if (in.fixedFeeMinor() != null) {
            if (in.fixedFeeMinor() < 0) {
                throw badRequest("INVALID_FIXED_FEE");
            }
            if (in.currencyCode() == null || !in.currencyCode().matches("^[A-Z]{3}$")) {
                throw badRequest("FIXED_FEE_CURRENCY_REQUIRED");
            }
        }
        if (in.shopId() != null && !Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM shops WHERE id=?)", Boolean.class, in.shopId()))) {
            throw notFound("SHOP_NOT_FOUND");
        }
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO marketplace_commission_rules(id,shop_id,category_id,commission_basis_points,"
                + "fixed_fee_minor,currency_code,priority,effective_from,effective_until) VALUES(?,?,?,?,?,?,?,?,?)",
                id, in.shopId(), in.categoryId(), in.basisPoints(), in.fixedFeeMinor(), in.currencyCode(),
                // JDBC cannot bind an Instant without a type: bind timestamps (this insert used to fail).
                in.priority() == null ? 0 : in.priority(), java.sql.Timestamp.from(in.effectiveFrom() == null
                        ? Instant.now() : in.effectiveFrom()),
                in.effectiveUntil() == null ? null : java.sql.Timestamp.from(in.effectiveUntil()));
        audit(actor, "SHOP_COMMISSION_RULE_CREATED", "COMMISSION_RULE", id);
        return commissionRules(actor, null, null).stream().filter(r -> r.id().equals(id)).findFirst().orElseThrow();
    }

    @Transactional
    public void deactivateCommissionRule(UUID actor, UUID ruleId) {
        requireAdmin(actor);
        if (jdbc.update("UPDATE marketplace_commission_rules SET status='INACTIVE' WHERE id=? AND status='ACTIVE'",
                ruleId) == 0) {
            throw notFound("COMMISSION_RULE_NOT_FOUND");
        }
        audit(actor, "SHOP_COMMISSION_RULE_DEACTIVATED", "COMMISSION_RULE", ruleId);
    }

    private static String moderationActionType(String action) {
        return switch (action) {
            case "APPROVE" -> "APPROVE_CONTENT";
            case "REJECT" -> "REJECT_LISTING";
            case "SUSPEND" -> "SUSPEND";
            case "REINSTATE" -> "RESTORE_CONTENT";
            default -> "WARN";
        };
    }

    /**
     * Moderation outcomes use the shared {@code MODERATION} notification type (V1 enum). Sending a
     * value outside {@code notification_type} fails the cast and aborts the whole PostgreSQL
     * transaction, so never derive the type from a status.
     */
    private void notifyShopOwner(UUID shopId, String title, String body, String dedupeKey) {
        UUID sellerId = jdbc.query("SELECT seller_id FROM shops WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, shopId);
        if (sellerId == null) {
            return;
        }
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MODERATION", title, body, "SHOP", shopId, dedupeKey + ":" + recipient);
        }
    }

    void audit(UUID actor, String actionKey, String targetType, UUID targetId) {
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id) "
                + "VALUES(?,'ADMIN',?,?,?)", actor, actionKey, targetType, targetId);
    }
}
