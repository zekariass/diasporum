package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.shopmarketplace.internal.application.CatalogQueryService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.ProductService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingConfigService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PriceInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SearchFilters;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Seller;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerProduct;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingRules;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingZoneView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.VariantInput;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.UnaryOperator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Production moderation mode (MANUAL): editing the moderated content of an approved shop or product sends it
 * back through the review a new submission goes through, while operational edits (price, stock, shipping)
 * leave it live.
 */
@SpringBootTest(properties = {"diasporum.shop.moderation-mode=MANUAL",
        "diasporum.shop.reviews-auto-publish=false", "diasporum.shop.tax-environment=TEST",
        "diasporum.shop.jobs.enabled=false"})
@Testcontainers
class ShopReReviewIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired SellerService sellers;
    @Autowired ProductService products;
    @Autowired CatalogQueryService catalog;
    @Autowired ShippingConfigService shipping;
    @Autowired MarketplaceAdminService admin;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    private UUID sellerUser;
    private UUID buyerUser;
    private UUID moderator;
    private UUID marketCountryId;
    private UUID shopId;
    private UUID categoryId;
    private UUID otherCategoryId;

    @BeforeEach
    void setup() {
        jdbc.execute("TRUNCATE order_items,seller_orders,orders,checkout_items,checkout_sessions,"
                + "inventory_reservations,inventory_movements,inventory_items,product_variant_prices,"
                + "product_variant_attribute_values,product_variants,product_market_availability,"
                + "product_media,product_tag_assignments,products,shipping_method_rules,shipping_methods,"
                + "shipping_zone_countries,shipping_zones,shop_shipping_profiles,inventory_locations,"
                + "shop_policies,shop_media,shops,shopping_cart_items,shopping_carts,"
                + "wishlist_items,wishlists,addresses,marketplace_sellers,media_objects,"
                + "marketplace_country_settings,product_categories CASCADE");
        sellerUser = user("rr-seller");
        buyerUser = user("rr-buyer");
        moderator = user("rr-moderator");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_MODERATOR','GLOBAL')",
                moderator);
        marketCountryId = jdbc.queryForObject("SELECT id FROM countries LIMIT 1", UUID.class);
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,buyer_checkout_enabled,"
                + "seller_onboarding_enabled,shipping_enabled,tax_enabled,default_currency,supported_currencies) "
                + "VALUES(?,'ACTIVE',true,true,true,true,'USD',ARRAY['USD'])", marketCountryId);
        categoryId = category();
        otherCategoryId = category();
        Seller seller = sellers.createSeller(sellerUser, "INDIVIDUAL", null, marketCountryId, "Legal", "Display");
        admin.moderateSeller(moderator, seller.id(), "APPROVE", "ok");
        shopId = sellers.createShop(sellerUser, seller.id(), "Review Shop", "A shop", marketCountryId).shop().id();
        sellers.updateShippingProfile(sellerUser, shopId, new ShippingProfileInput(
                new AddressInput(marketCountryId, "1 Test St", null, "Testville", null, "12345"), 1, 3, null, null, null,
                null));
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Domestic", List.of(marketCountryId));
        shipping.saveMethod(sellerUser, shopId, zone.id(), null, new ShippingMethodInput("Standard", "FLAT_RATE", "USD",
                new ShippingRules(500L, null, null, null, 2, 5)));
        sellers.updatePolicy(sellerUser, shopId, "RETURNS", "30-day returns accepted.");
        assertEquals("PENDING_REVIEW", sellers.submitShop(sellerUser, shopId).shop().status());
        admin.moderateShop(moderator, shopId, "APPROVE", "ok");
        assertEquals("ACTIVE", shopStatus());
    }

    private UUID category() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", id,
                "rr-cat-" + id.toString().substring(0, 8));
        return id;
    }

    private UUID user(String subject) {
        UUID userId = IdentityTestSupport.provision(ctx, ISSUER, subject + "-" + UUID.randomUUID());
        jdbc.update("UPDATE profiles SET profile_completed_at=now() WHERE id=?", userId);
        return userId;
    }

    private UUID media(String purpose) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,?,'PUBLIC','READY','image/jpeg')", id, sellerUser, "k/" + id,
                purpose);
        return id;
    }

    private String shopStatus() {
        return jdbc.queryForObject("SELECT status FROM shops WHERE id=?", String.class, shopId);
    }

    private String status(UUID productId) {
        return jdbc.queryForObject("SELECT status FROM products WHERE id=?", String.class, productId);
    }

    /** A product as a seller has it in the editor: the submitted fields, with price and name as given. */
    private record Draft(String name, String description, String brand, UUID category, List<String> tags,
            List<UUID> media, long price) {
    }

    private ProductInput input(SellerProduct existing, Draft d) {
        UUID variantId = existing == null ? null : existing.variants().getFirst().id();
        return new ProductInput(d.category(), d.name(), d.description(), d.brand(), "NEW", Map.of(), d.tags(), d.media(),
                List.of(marketCountryId), List.of(new VariantInput(variantId, "M", "SKU-1", null, 500, null, null, null,
                        List.of(), List.of(new PriceInput(marketCountryId, "USD", d.price(), null)),
                        existing == null ? 5 : null)));
    }

    /** Submits a new product and has the moderator approve it: the starting point of every edit test. */
    private SellerProduct approvedProduct(Draft draft) {
        SellerProduct created = products.create(sellerUser, shopId, input(null, draft));
        assertEquals("PENDING_REVIEW", products.publish(sellerUser, shopId, created.id()).status());
        admin.moderateProduct(moderator, created.id(), "APPROVE", "ok");
        assertEquals("PUBLISHED", status(created.id()));
        return products.get(sellerUser, shopId, created.id());
    }

    private int visibleProducts() {
        return catalog.search(buyerUser, new SearchFilters(marketCountryId, "USD", null, null, null, List.of(), null, null,
                null, Map.of(), false, null, null), null, null).items().size();
    }

    private int queued(UUID productId) {
        return (int) admin.pendingProducts(moderator, null, 50).items().stream()
                .filter(p -> p.productId().equals(productId)).count();
    }

    @Test
    void editingModeratedProductContentSendsAnApprovedListingBackToReview() {
        UUID image = media("PRODUCT");
        UUID newImage = media("PRODUCT");
        Draft base = new Draft("Denim Jacket", "Nice jacket", "Levis", categoryId, List.of("denim"), List.of(image), 4000);
        SellerProduct product = approvedProduct(base);
        assertEquals(1, visibleProducts());

        // Each edit changes exactly one moderated field of the currently approved content.
        List<UnaryOperator<Draft>> materialEdits = List.of(
                d -> new Draft(d.name() + " XL", d.description(), d.brand(), d.category(), d.tags(), d.media(), d.price()),
                d -> new Draft(d.name(), "Now with a hood", d.brand(), d.category(), d.tags(), d.media(), d.price()),
                d -> new Draft(d.name(), d.description(), "Wrangler", d.category(), d.tags(), d.media(), d.price()),
                d -> new Draft(d.name(), d.description(), d.brand(), otherCategoryId, d.tags(), d.media(), d.price()),
                d -> new Draft(d.name(), d.description(), d.brand(), d.category(), List.of("denim", "vintage"), d.media(),
                        d.price()),
                d -> new Draft(d.name(), d.description(), d.brand(), d.category(), d.tags(), List.of(newImage), d.price()));
        Draft current = base;
        for (UnaryOperator<Draft> edit : materialEdits) {
            current = edit.apply(current);
            SellerProduct edited = products.update(sellerUser, shopId, product.id(), input(product, current));
            assertEquals("PENDING_REVIEW", edited.status(), current.toString());
            assertEquals(0, visibleProducts());
            assertEquals(1, queued(product.id()));
            assertNotNull(jdbc.queryForObject("SELECT published_at FROM products WHERE id=?", Object.class, product.id()));
            admin.moderateProduct(moderator, product.id(), "APPROVE", "ok");
            assertEquals("PUBLISHED", status(product.id()));
            assertEquals(1, visibleProducts());
            product = products.get(sellerUser, shopId, product.id());
        }
    }

    @Test
    void editingPriceStockOrShippingKeepsTheListingApprovedAndLive() {
        UUID image = media("PRODUCT");
        Draft base = new Draft("Denim Jacket", "Nice jacket", "Levis", categoryId, List.of("denim"), List.of(image), 4000);
        SellerProduct product = approvedProduct(base);

        SellerProduct repriced = products.update(sellerUser, shopId, product.id(), input(product,
                new Draft(base.name(), base.description(), base.brand(), base.category(), base.tags(), base.media(), 3500)));
        assertEquals("PUBLISHED", repriced.status());
        assertEquals(3500, repriced.variants().getFirst().prices().getFirst().amount().amountMinor());
        assertEquals(1, visibleProducts());
        // Resubmitting identical content (a save without changes) is not a content change either.
        assertEquals("PUBLISHED", products.update(sellerUser, shopId, product.id(), input(product,
                new Draft(base.name(), "  Nice jacket ", base.brand(), base.category(), List.of("Denim"), base.media(), 3500)))
                .status());
        assertEquals(1, visibleProducts());
        assertEquals(0, queued(product.id()));

        sellers.updateShippingProfile(sellerUser, shopId, new ShippingProfileInput(
                new AddressInput(marketCountryId, "2 Other St", null, "Elsewhere", null, "54321"), 2, 4, null, null, null,
                null));
        assertEquals("ACTIVE", shopStatus());
        assertEquals(1, visibleProducts());
    }

    @Test
    void aPausedApprovedListingEditedWhilePausedIsReviewedWhenPublishedAgain() {
        UUID image = media("PRODUCT");
        Draft base = new Draft("Denim Jacket", "Nice jacket", "Levis", categoryId, List.of("denim"), List.of(image), 4000);
        SellerProduct product = approvedProduct(base);

        // Pausing, changing only the price and publishing again needs no review.
        assertEquals("PAUSED", products.pause(sellerUser, shopId, product.id()).status());
        products.update(sellerUser, shopId, product.id(), input(product, new Draft(base.name(), base.description(),
                base.brand(), base.category(), base.tags(), base.media(), 3000)));
        assertEquals("PAUSED", status(product.id()));
        assertEquals("PUBLISHED", products.publish(sellerUser, shopId, product.id()).status());

        // Pausing, rewriting the description and publishing again goes to the moderator.
        products.pause(sellerUser, shopId, product.id());
        products.update(sellerUser, shopId, product.id(), input(product, new Draft(base.name(), "Totally different",
                base.brand(), base.category(), base.tags(), base.media(), 3000)));
        assertEquals("PAUSED", status(product.id()));
        assertNull(jdbc.queryForObject("SELECT published_at FROM products WHERE id=?", Object.class, product.id()));
        assertEquals("PENDING_REVIEW", products.publish(sellerUser, shopId, product.id()).status());
        assertEquals(0, visibleProducts());
        admin.moderateProduct(moderator, product.id(), "APPROVE", "ok");
        assertEquals(1, visibleProducts());
    }

    @Test
    void pausingAListingAwaitingReReviewDoesNotLetItsUnreviewedContentGoLive() {
        UUID image = media("PRODUCT");
        Draft base = new Draft("Denim Jacket", "Nice jacket", "Levis", categoryId, List.of("denim"), List.of(image), 4000);
        SellerProduct product = approvedProduct(base);

        // The approved listing is rewritten, which sends it back to review; pausing it there and publishing
        // again must still go through the moderator, not straight back to PUBLISHED.
        products.update(sellerUser, shopId, product.id(), input(product, new Draft("Something else entirely",
                "Unreviewed text", base.brand(), base.category(), base.tags(), base.media(), 4000)));
        assertEquals("PENDING_REVIEW", status(product.id()));
        assertEquals("PAUSED", products.pause(sellerUser, shopId, product.id()).status());
        assertEquals("PENDING_REVIEW", products.publish(sellerUser, shopId, product.id()).status());
        assertEquals(0, visibleProducts());
        assertEquals(1, queued(product.id()));
        admin.moderateProduct(moderator, product.id(), "APPROVE", "ok");
        assertEquals("PUBLISHED", status(product.id()));
        assertEquals(1, visibleProducts());

        // Approval is remembered again: a later pause and publish without edits needs no review.
        products.pause(sellerUser, shopId, product.id());
        assertEquals("PUBLISHED", products.publish(sellerUser, shopId, product.id()).status());
    }

    @Test
    void aRejectedReReviewCannotGoLiveByResubmittingAndPausing() {
        UUID image = media("PRODUCT");
        Draft base = new Draft("Denim Jacket", "Nice jacket", "Levis", categoryId, List.of("denim"), List.of(image), 4000);
        SellerProduct product = approvedProduct(base);

        products.update(sellerUser, shopId, product.id(), input(product, new Draft(base.name(), "Prohibited goods",
                base.brand(), base.category(), base.tags(), base.media(), 4000)));
        admin.moderateProduct(moderator, product.id(), "REJECT", "Not allowed");
        assertEquals("REJECTED", status(product.id()));
        // Resubmitting the rejected content and pausing it while it waits must not count as approved.
        assertEquals("PENDING_REVIEW", products.publish(sellerUser, shopId, product.id()).status());
        products.pause(sellerUser, shopId, product.id());
        assertEquals("PENDING_REVIEW", products.publish(sellerUser, shopId, product.id()).status());
        assertEquals(0, visibleProducts());
    }

    @Test
    void pausingANewSubmissionWithdrawsItAndPublishingResubmitsIt() {
        SellerProduct created = products.create(sellerUser, shopId, input(null, new Draft("Denim Jacket", "Nice jacket",
                "Levis", categoryId, List.of("denim"), List.of(media("PRODUCT")), 4000)));
        assertEquals("PENDING_REVIEW", products.publish(sellerUser, shopId, created.id()).status());
        assertEquals("PAUSED", products.pause(sellerUser, shopId, created.id()).status());
        assertEquals(0, queued(created.id()));
        assertEquals("PENDING_REVIEW", products.publish(sellerUser, shopId, created.id()).status());
        assertEquals(1, queued(created.id()));
    }

    @Test
    void editingAnApprovedShopsNameDescriptionOrImagesSendsItBackToReviewAndHidesIt() {
        approvedProduct(new Draft("Denim Jacket", "Nice jacket", "Levis", categoryId, List.of("denim"),
                List.of(media("PRODUCT")), 4000));
        assertEquals(1, visibleProducts());
        UUID logo = media("SHOP");
        UUID cover = media("SHOP");

        // Operational flag only: stays live.
        sellers.updateShop(sellerUser, shopId, "Review Shop", "A shop", true);
        assertEquals("ACTIVE", shopStatus());
        sellers.updateShop(sellerUser, shopId, " Review Shop ", "A shop", null);
        assertEquals("ACTIVE", shopStatus());

        for (Runnable edit : List.<Runnable>of(
                () -> sellers.updateShop(sellerUser, shopId, "Renamed Shop", "A shop", null),
                () -> sellers.updateShop(sellerUser, shopId, "Renamed Shop", "New description", null),
                () -> sellers.updateMedia(sellerUser, shopId, logo, null, List.of()),
                () -> sellers.updateMedia(sellerUser, shopId, logo, cover, List.of()))) {
            edit.run();
            assertEquals("PENDING_REVIEW", shopStatus());
            assertEquals(0, visibleProducts()); // hidden from discovery until re-approved
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> catalog.shop(buyerUser, shopId)).getStatusCode().value());
            assertTrue(admin.pendingShops(moderator, null, 50).items().stream().anyMatch(s -> s.shopId().equals(shopId)));
            admin.moderateShop(moderator, shopId, "APPROVE", "ok");
            assertEquals("ACTIVE", shopStatus());
            assertEquals(1, visibleProducts());
        }

        // Re-saving the same logo/cover is not a change.
        sellers.updateMedia(sellerUser, shopId, logo, cover, List.of());
        assertEquals("ACTIVE", shopStatus());
    }

    @Test
    void aPausedShopEditedWhilePausedIsReviewedWhenItReopens() {
        // Pause and resume without touching content: no review.
        sellers.pauseShop(sellerUser, shopId);
        assertEquals("ACTIVE", sellers.submitShop(sellerUser, shopId).shop().status());

        sellers.pauseShop(sellerUser, shopId);
        sellers.updateShop(sellerUser, shopId, "Review Shop", "Completely new description", null);
        assertEquals("PAUSED", shopStatus());
        assertNull(jdbc.queryForObject("SELECT published_at FROM shops WHERE id=?", Object.class, shopId));
        assertEquals("PENDING_REVIEW", sellers.submitShop(sellerUser, shopId).shop().status());
        admin.moderateShop(moderator, shopId, "APPROVE", "ok");
        assertEquals("ACTIVE", shopStatus());
        assertNotNull(jdbc.queryForObject("SELECT published_at FROM shops WHERE id=?", Object.class, shopId));
        // Approval is remembered: the next pause and resume needs no review again.
        sellers.pauseShop(sellerUser, shopId);
        assertEquals("ACTIVE", sellers.submitShop(sellerUser, shopId).shop().status());
    }
}
