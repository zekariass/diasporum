package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.diasporum.backend.shopmarketplace.internal.application.CartService;
import com.diasporum.backend.shopmarketplace.internal.application.CatalogQueryService;
import com.diasporum.backend.shopmarketplace.internal.application.CheckoutService;
import com.diasporum.backend.shopmarketplace.internal.application.DiscountService;
import com.diasporum.backend.shopmarketplace.internal.application.InventoryService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.ProductService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingConfigService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Cart;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutQuote;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.DiscountCode;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.DiscountCodeInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.InventoryLocation;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Page;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PriceInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductCard;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.QuoteRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Seller;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerShopDetail;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SearchFilters;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerProduct;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingRules;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingZoneView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.VariantInput;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Shop marketplace on real migrated PostgreSQL/PostGIS: V28 migration invariants plus the
 * seller→shop→product→cart→checkout-quote pipeline with AUTO_APPROVE moderation and the
 * approved no-collection tax provider. Payment/label providers are intentionally
 * unconfigured — those paths must fail closed, not silently succeed.
 */
@SpringBootTest(properties = {"diasporum.shop.moderation-mode=AUTO_APPROVE",
        "diasporum.shop.reviews-auto-publish=true", "diasporum.shop.tax-environment=TEST",
        "diasporum.shop.jobs.enabled=false",
        "diasporum.shop.payment-return-url=https://api.test/api/v1/shop/checkout/return?result=success&orderId={ORDER_ID}",
        "diasporum.shop.payment-cancel-url=https://api.test/api/v1/shop/checkout/return?result=cancelled&orderId={ORDER_ID}"})
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class ShopMarketplaceIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired SellerService sellers;
    @Autowired ProductService products;
    @Autowired CatalogQueryService catalog;
    @Autowired CartService carts;
    @Autowired CheckoutService checkout;
    @Autowired InventoryService inventory;
    @Autowired ShippingConfigService shipping;
    @Autowired DiscountService discounts;
    @Autowired MarketplaceAdminService admin;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID sellerUser;
    private UUID buyerUser;
    private UUID marketCountryId;
    private UUID shopId;
    private UUID categoryId;

    @BeforeEach
    void setup() {
        jdbc.execute("TRUNCATE order_items,seller_orders,orders,checkout_items,checkout_sessions,"
                + "inventory_reservations,inventory_movements,inventory_items,product_variant_prices,"
                + "product_variant_attribute_values,product_variants,product_market_availability,"
                + "product_media,products,shipping_method_rules,shipping_methods,"
                + "shipping_zone_countries,shipping_zones,shop_shipping_profiles,inventory_locations,"
                + "shop_policies,shop_media,shops,shopping_cart_items,shopping_carts,"
                + "wishlist_items,wishlists,discount_redemptions,discount_codes,addresses,"
                + "tax_calculations,marketplace_sellers,media_objects,marketplace_webhook_events,"
                + "marketplace_country_settings,tax_provider_configurations,"
                + "marketplace_commission_rules,product_categories CASCADE");
        sellerUser = user("shop-seller");
        buyerUser = user("shop-buyer");
        marketCountryId = jdbc.queryForObject("SELECT id FROM countries LIMIT 1", UUID.class);
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,"
                + "buyer_checkout_enabled,seller_onboarding_enabled,shipping_enabled,tax_enabled,"
                + "default_currency,supported_currencies) VALUES(?,'ACTIVE',true,true,true,true,"
                + "'USD',ARRAY['USD'])", marketCountryId);
        jdbc.update("INSERT INTO tax_provider_configurations(provider_key,country_id,environment,"
                + "is_enabled,non_secret_configuration) VALUES('NO_COLLECTION',?,'TEST',true,"
                + "'{\"approvalReference\":\"test-approval\"}'::jsonb)", marketCountryId);
        categoryId = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)",
                categoryId, "test-cat-" + categoryId.toString().substring(0, 8));
        Seller seller = sellers.createSeller(sellerUser, "INDIVIDUAL", null, marketCountryId,
                "Seller Legal", "Seller Display");
        SellerShopDetail shop = sellers.createShop(sellerUser, seller.id(), "Test Shop",
                "A test shop", marketCountryId);
        shopId = shop.shop().id();
        // submitShop requires shipping profile, an active shipping method and a returns policy.
        sellers.updateShippingProfile(sellerUser, shopId, new ShippingProfileInput(
                new AddressInput(marketCountryId, "1 Test St", null, "Testville", null, "12345"),
                1, 3, null, null, null, null));
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Domestic",
                List.of(marketCountryId));
        shipping.saveMethod(sellerUser, shopId, zone.id(), null, new ShippingMethodInput(
                "Standard", "FLAT_RATE", "USD",
                new ShippingRules(500L, null, null, null, 2, 5)));
        sellers.updatePolicy(sellerUser, shopId, "RETURNS", "30-day returns accepted.");
        sellers.submitShop(sellerUser, shopId);
    }

    private UUID user(String subject) {
        UUID userId = IdentityTestSupport.provision(ctx, ISSUER, subject + "-" + UUID.randomUUID());
        jdbc.update("UPDATE profiles SET profile_completed_at=now() WHERE id=?", userId);
        return userId;
    }

    private RequestPostProcessor asUser(UUID userId) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(),
                        userId + "@test.invalid", List.of()), null, List.of()));
    }

    private UUID media(UUID owner) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,"
                + "access_scope,status,mime_type) VALUES(?,?,'test-bucket',?,'PRODUCT','PUBLIC',"
                + "'READY','image/jpeg')", id, owner, "k/" + id);
        return id;
    }

    private SellerProduct publishedProduct(UUID imageId) {
        SellerProduct created = products.create(sellerUser, shopId, new ProductInput(categoryId,
                "Vintage Denim Jacket", "Nice jacket", "Levis", "USED_GOOD", Map.of(), List.of("denim"),
                List.of(imageId), List.of(marketCountryId),
                List.of(new VariantInput(null, "M", "SKU-1", null, 500, null, null, null,
                        List.of(), List.of(new PriceInput(marketCountryId, "USD", 4000, null)),
                                5))));
        return products.publish(sellerUser, shopId, created.id());
    }

    @Test
    void migrationCreatesMarketplaceTables() {
        Integer tables = jdbc.queryForObject("SELECT count(*) FROM information_schema.tables "
                + "WHERE table_schema='public' AND table_name IN ('shops','products','orders',"
                + "'seller_orders','marketplace_payments','shipping_labels','return_requests',"
                + "'marketplace_commission_rules','inventory_reservations','marketplace_webhook_events')",
                Integer.class);
        assertEquals(10, tables);
    }

    @Test
    void sellerOnboardingShopAndProductFlowPublishesToCatalog() {
        assertEquals("ACTIVE", jdbc.queryForObject("SELECT status FROM shops WHERE id=?",
                String.class, shopId));
        UUID imageId = media(sellerUser);
        SellerProduct product = publishedProduct(imageId);
        assertEquals("PUBLISHED", product.status());
        Page<ProductCard> page = catalog.search(buyerUser,
                new SearchFilters(marketCountryId, "USD", "denim", null, null, List.of(), null,
                        null, null, Map.of(), false, null, null), null, null);
        assertEquals(1, page.items().size());
        assertEquals("Vintage Denim Jacket", page.items().getFirst().name());
        assertEquals(4000, page.items().getFirst().price().amountMinor());
    }

    @Test
    void cartGroupsItemsByShopAndRejectsForeignMarket() {
        UUID imageId = media(sellerUser);
        SellerProduct product = publishedProduct(imageId);
        UUID variantId = product.variants().getFirst().id();
        Cart cart = carts.add(buyerUser, variantId, 2, marketCountryId, "USD");
        assertEquals(1, cart.groups().size());
        assertEquals(2, cart.groups().getFirst().items().getFirst().quantity());
        assertEquals(8000, cart.subtotal().amountMinor());
        assertEquals(2, carts.count(buyerUser));
        cart = carts.updateQuantity(buyerUser, cart.groups().getFirst().items().getFirst().id(),
                1, marketCountryId);
        assertEquals(1, cart.groups().getFirst().items().getFirst().quantity());
    }

    @Test
    void productAndCartShowListedDeliveryPricesWithoutQuoting() {
        SellerProduct product = publishedProduct(media(sellerUser));
        var detail = catalog.product(buyerUser, product.id(), marketCountryId, "USD");
        var standard = detail.shipping().methods().getFirst();
        assertTrue(standard.shipsToMarket());
        assertEquals(500, standard.price().amountMinor());

        // A cheaper method that turns free above 60.00: the cart follows its subtotal.
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Offers",
                List.of(marketCountryId));
        shipping.saveMethod(sellerUser, shopId, zone.id(), null, new ShippingMethodInput(
                "Saver", "FREE_ABOVE_THRESHOLD", "USD",
                new ShippingRules(300L, null, 6000L, null, 3, 7)));
        UUID variantId = product.variants().getFirst().id();
        Cart cart = carts.add(buyerUser, variantId, 1, marketCountryId, "USD");
        assertEquals(300, cart.groups().getFirst().deliveryFrom().amountMinor());
        cart = carts.add(buyerUser, variantId, 1, marketCountryId, "USD");
        assertEquals(0, cart.groups().getFirst().deliveryFrom().amountMinor());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM checkout_sessions", Integer.class));
    }

    @Test
    void variantsListInTheOrderTheSellerEnteredThem() {
        List<String> sizes = List.of("S", "M", "L", "XL", "XXL", "3XL");
        SellerProduct created = products.create(sellerUser, shopId, new ProductInput(categoryId,
                "Sized shirt", "Shirt", null, "NEW", Map.of(), List.of(),
                List.of(media(sellerUser)), List.of(marketCountryId),
                sizes.stream().map(size -> new VariantInput(null, size, "SKU-" + size, null, 200,
                        null, null, null, List.of(),
                        List.of(new PriceInput(marketCountryId, "USD", 1000, null)), 1)).toList()));
        products.publish(sellerUser, shopId, created.id());

        assertEquals(sizes, catalog.product(buyerUser, created.id(), marketCountryId, "USD")
                .variants().stream().map(v -> v.label()).toList());
    }

    @Test
    void wishlistTogglesFavourites() {
        SellerProduct product = publishedProduct(media(sellerUser));
        carts.addToWishlist(buyerUser, product.id());
        assertFalse(carts.wishlist(buyerUser, marketCountryId, "USD").isEmpty());
        assertTrue(catalog.search(buyerUser, new SearchFilters(marketCountryId, "USD", null, null,
                null, List.of(), null, null, null, Map.of(), false, null, null), null, null)
                .items().getFirst().favourited());
        carts.removeFromWishlist(buyerUser, product.id());
        assertTrue(carts.wishlist(buyerUser, marketCountryId, "USD").isEmpty());
    }

    @Test
    void shippingZoneAndFlatRateMethodQuoteCheckout() {
        SellerProduct product = publishedProduct(media(sellerUser));
        UUID variantId = product.variants().getFirst().id();
        sellers.updateShippingProfile(sellerUser, shopId,
                new com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput(
                        new AddressInput(marketCountryId, "1 Seller St", null, "Town", null, "10001"),
                        1, 3, 500, 300, 200, 50));
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Domestic B",
                List.of(marketCountryId));
        ShippingMethodView method = shipping.saveMethod(sellerUser, shopId, zone.id(), null,
                new ShippingMethodInput("Standard", "FLAT_RATE", "USD",
                        new ShippingRules(500L, null, null, null, 3, 5)));
        carts.add(buyerUser, variantId, 1, marketCountryId, "USD");
        var address = carts.createAddress(buyerUser,
                new AddressInput(marketCountryId, "9 Buyer Rd", null, "Town", null, "10001"));
        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(marketCountryId, "USD",
                address.id(), "Buyer Name", null, Map.of(shopId, "METHOD:" + method.id()),
                List.of()));
        // Shipping and totals quote correctly (shipping 500, no tax). No payment provider or
        // collection route is configured, so the quote offers no payment method and is not
        // placeable — checkout fails closed rather than creating an unpayable order.
        assertEquals(500, quote.totals().shipping().amountMinor(),
                () -> "blocking=" + quote.blockingIssues());
        assertEquals(4500, quote.totals().total().amountMinor());
        assertFalse(quote.canPlaceOrder());
        assertTrue(quote.paymentMethods().isEmpty());
        assertTrue(quote.blockingIssues().contains("PAYMENT_UNAVAILABLE:NO_COLLECTION_ROUTE"),
                quote.blockingIssues()::toString);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> checkout.place(buyerUser, quote.checkoutSessionId()));
        assertEquals(409, ex.getStatusCode().value());
    }

    @Test
    void buyersSeeTheDeliveryDaysOfFreeDeliveryToo() {
        UUID zoneId = shipping.config(sellerUser, shopId).zones().getFirst().id();
        shipping.saveMethod(sellerUser, shopId, zoneId, null, new ShippingMethodInput("Free", "FREE", null,
                new ShippingRules(0L, null, null, null, 4, 6)));
        // One order of 40.00 is above the first amount and below the second.
        shipping.saveMethod(sellerUser, shopId, zoneId, null, new ShippingMethodInput("Reached", "FREE_ABOVE_THRESHOLD",
                "USD", new ShippingRules(300L, null, 1000L, null, 2, 3)));
        shipping.saveMethod(sellerUser, shopId, zoneId, null, new ShippingMethodInput("Below", "FREE_ABOVE_THRESHOLD",
                "USD", new ShippingRules(300L, null, 9000L, null, 5, 7)));
        carts.add(buyerUser, publishedProduct(media(sellerUser)).variants().getFirst().id(), 1, marketCountryId, "USD");
        var address = carts.createAddress(buyerUser,
                new AddressInput(marketCountryId, "9 Buyer Rd", null, "Town", null, "10001"));
        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(marketCountryId, "USD", address.id(),
                "Buyer Name", null, Map.of(), List.of()));
        assertEquals(List.of("Below 300 5-7", "Free 0 4-6", "Reached 0 2-3"), quote.groups().getFirst().shippingOptions()
                .stream().filter(o -> !"FLAT_RATE".equals(o.methodType()))
                .map(o -> o.name() + " " + o.amount().amountMinor() + " " + o.estimatedMinDays() + "-" + o.estimatedMaxDays())
                .sorted().toList());
    }

    @Test
    void aDeliveryMethodCanBeChangedWithoutNamingItsZone() throws Exception {
        ShippingZoneView zone = shipping.config(sellerUser, shopId).zones().getFirst();
        ShippingMethodView method = zone.methods().getFirst();
        String path = "/api/v1/shop/seller/shops/" + shopId + "/shipping/methods/";
        String body = """
                {"name":"Express","methodType":"FREE","currencyCode":null,
                 "rules":{"baseRateMinor":0,"transitMinDays":1,"transitMaxDays":2}}""";
        mvc.perform(put(path + method.id()).with(asUser(sellerUser)).contentType("application/json").content(body))
                .andExpect(status().isOk());
        List<ShippingMethodView> now = shipping.config(sellerUser, shopId).zones().getFirst().methods();
        assertEquals(List.of(method.id()), now.stream().map(ShippingMethodView::id).toList());
        assertEquals("Express", now.getFirst().name());
        // Free delivery keeps its days next to a rate of 0.
        assertEquals(new ShippingRules(0L, null, null, null, 1, 2), now.getFirst().rules());

        // A deleted one stays deleted.
        shipping.deleteMethod(sellerUser, shopId, method.id());
        for (UUID gone : List.of(method.id(), UUID.randomUUID())) {
            mvc.perform(put(path + gone).with(asUser(sellerUser)).contentType("application/json").content(body))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("METHOD_NOT_FOUND"));
        }
    }

    @Test
    void namesOfDeletedDeliveryAreasAndMethodsCanBeUsedAgain() {
        ShippingMethodInput post = new ShippingMethodInput("Post", "FREE", null, null);
        UUID zoneId = shipping.saveZone(sellerUser, shopId, null, "Europe", List.of(marketCountryId)).id();
        UUID methodId = shipping.saveMethod(sellerUser, shopId, zoneId, null, post).id();
        assertEquals(409, assertThrows(ResponseStatusException.class,
                () -> shipping.saveMethod(sellerUser, shopId, zoneId, null, post)).getStatusCode().value());
        assertEquals(409, assertThrows(ResponseStatusException.class,
                () -> shipping.saveZone(sellerUser, shopId, null, "Europe", List.of(marketCountryId))).getStatusCode().value());

        shipping.deleteMethod(sellerUser, shopId, methodId);
        assertEquals("Post", shipping.saveMethod(sellerUser, shopId, zoneId, null, post).name());
        shipping.deleteZone(sellerUser, shopId, zoneId);
        ShippingZoneView again = shipping.saveZone(sellerUser, shopId, null, "Europe", List.of(marketCountryId));
        assertEquals("Europe", again.name());
        assertTrue(again.methods().isEmpty());
    }

    @Test
    void discountCodeAppliesAndDeactivates() {
        DiscountCode code = discounts.create(sellerUser, shopId, new DiscountCodeInput("SAVE10",
                "PERCENTAGE", new BigDecimal("10"), "USD", null, null, null,
                java.time.Instant.now().minusSeconds(60), java.time.Instant.now().plusSeconds(86400)));
        assertEquals("ACTIVE", code.status());
        long applied = discounts.apply(sellerUser, shopId, "save10", 4000, "USD");
        assertEquals(400, applied);
        discounts.setStatus(sellerUser, shopId, code.id(), "PAUSED");
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> discounts.apply(sellerUser, shopId, "SAVE10", 4000, "USD"));
        assertEquals(400, ex.getStatusCode().value());
    }

    @Test
    void inventoryAdjustmentWritesBalancedMovements() {
        SellerProduct product = publishedProduct(media(sellerUser));
        UUID variantId = product.variants().getFirst().id();
        InventoryLocation location = sellers.createLocation(sellerUser, shopId, "Main",
                new AddressInput(marketCountryId, "1 Depot", null, "Town", null, "10001"));
        var row = inventory.adjust(sellerUser, shopId, variantId, location.id(), 3, "ADJUSTMENT",
                "count fix", null);
        assertEquals(3, row.onHand());
        assertFalse(inventory.movements(sellerUser, shopId, row.inventoryItemId()).isEmpty());
    }

    @Test
    void productPagesNameTheDispatchTownOnlyWhenTheSellerChoosesTo() throws Exception {
        SellerProduct product = publishedProduct(media(sellerUser));
        assertFalse(sellers.shopDetail(sellerUser, shopId).shop().showOriginTown());
        assertNull(catalog.product(buyerUser, product.id(), marketCountryId, "USD").shipping().originTown());

        mvc.perform(put("/api/v1/shop/seller/shops/" + shopId).with(asUser(sellerUser))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Test Shop\",\"showOriginTown\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.shop.showOriginTown").value(true));
        assertEquals("Testville",
                catalog.product(buyerUser, product.id(), marketCountryId, "USD").shipping().originTown());

        // Saving the name without the field leaves the choice alone.
        sellers.updateShop(sellerUser, shopId, "Test Shop", "Renamed", null);
        assertTrue(sellers.shopDetail(sellerUser, shopId).shop().showOriginTown());

        mvc.perform(put("/api/v1/shop/seller/shops/" + shopId).with(asUser(buyerUser))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Mine now\",\"showOriginTown\":false}"))
                .andExpect(status().isNotFound());
        sellers.updateShop(sellerUser, shopId, "Test Shop", null, false);
        assertNull(catalog.product(buyerUser, product.id(), marketCountryId, "USD").shipping().originTown());
    }

    @Test
    void strangersCannotManageShopAndRestExposesCatalogue() throws Exception {
        ResponseStatusException denied = assertThrows(ResponseStatusException.class,
                () -> sellers.shopDetail(buyerUser, shopId));
        assertEquals(404, denied.getStatusCode().value());
        SellerProduct product = publishedProduct(media(sellerUser));
        jdbc.update("UPDATE products SET attributes='{\"colour\":\"navy\"}'::jsonb WHERE id=?", product.id());
        mvc.perform(get("/api/v1/shop/products")
                        .param("marketCountryId", marketCountryId.toString())
                        .param("q", "denim").param("size", "20")
                        .with(asUser(buyerUser)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].name").value("Vintage Denim Jacket"))
                .andExpect(jsonPath("$.items[0].price.amountMinor").value(4000));
        mvc.perform(get("/api/v1/shop/products")
                        .param("marketCountryId", marketCountryId.toString())
                        .param("attribute", "colour=navy")
                        .with(asUser(buyerUser)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].name").value("Vintage Denim Jacket"));
        mvc.perform(get("/api/v1/shop/products")
                        .param("marketCountryId", marketCountryId.toString())
                        .param("attribute", "colour=red")
                        .with(asUser(buyerUser)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get("/api/v1/shop/products")
                        .param("marketCountryId", marketCountryId.toString())
                        .param("attribute", "colour")
                        .with(asUser(buyerUser)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void hostedCheckoutReturnPageHandsTheBuyerBackToTheAppWithoutAuth() throws Exception {
        UUID orderId = UUID.randomUUID();
        mvc.perform(get("/api/v1/shop/checkout/return")
                        .param("orderId", orderId.toString()).param("result", "cancelled"))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.containsString(
                        "diasporummobile://shop/orders/" + orderId + "?payment=cancelled")));
        mvc.perform(get("/api/v1/shop/checkout/return").param("orderId", "not-a-uuid"))
                .andExpect(status().isBadRequest());
        // Everything else under /api/v1/shop still requires a session.
        mvc.perform(get("/api/v1/shop/me/returns")).andExpect(status().isUnauthorized());
    }

    // ------------------------------------------------------------------ seller roles

    /** Turns the test shop's seller into a Business Account seller whose members hold the given roles. */
    private UUID businessSeller(Map<UUID, String> members) {
        UUID business = jdbc.queryForObject("INSERT INTO business_accounts(account_name,created_by_user_id) "
                + "VALUES('Biz Co',?) RETURNING id", UUID.class, sellerUser);
        // The creator becomes the accepted OWNER through the database trigger.
        members.forEach((user, role) -> jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,"
                + "role_key,invited_by_user_id,updated_by_user_id,accepted_at) VALUES(?,?,?,?,?,now())", business, user,
                role, sellerUser, sellerUser));
        jdbc.update("UPDATE marketplace_sellers SET seller_type='BUSINESS',owner_user_id=NULL,business_account_id=? "
                + "WHERE id=(SELECT seller_id FROM shops WHERE id=?)", business, shopId);
        return business;
    }

    private ProductInput inputFor(SellerProduct product, String name, List<VariantInput> variants) {
        return new ProductInput(categoryId, name, "Nice jacket", "Levis", "USED_GOOD", Map.of(), List.of("denim"),
                product.media().stream().map(m -> m.mediaId()).toList(), List.of(marketCountryId), variants);
    }

    private VariantInput variant(SellerProduct product, long priceMinor) {
        var v = product.variants().getFirst();
        return new VariantInput(v.id(), v.label(), v.sku(), null, 500, null, null, null, List.of(),
                List.of(new PriceInput(marketCountryId, "USD", priceMinor, null)), null);
    }

    @Test
    void onlyShopAdministratorsChangePricesOrCreateDiscountCodes() {
        SellerProduct product = publishedProduct(media(sellerUser));
        UUID editor = user("shop-editor");
        UUID manager = user("shop-listing-manager");
        UUID administrator = user("shop-administrator");
        businessSeller(Map.of(editor, "EDITOR", manager, "LISTING_MANAGER", administrator, "ADMINISTRATOR"));
        UUID variantId = product.variants().getFirst().id();

        for (UUID catalogueEditor : List.of(editor, manager)) {
            // Descriptive edits that resubmit the same prices are fine.
            products.update(catalogueEditor, shopId, product.id(), inputFor(product, "Denim Jacket", List.of(variant(product, 4000))));
            // A different price, a withdrawn price or a price on a new variant is refused.
            assertEquals("SELLER_PERMISSION_REQUIRED", assertThrows(ResponseStatusException.class, () -> products.update(
                    catalogueEditor, shopId, product.id(), inputFor(product, "Denim Jacket", List.of(variant(product, 1))))).getReason());
            assertEquals("SELLER_PERMISSION_REQUIRED", assertThrows(ResponseStatusException.class, () -> products.update(
                    catalogueEditor, shopId, product.id(), inputFor(product, "Denim Jacket", List.of(
                            new VariantInput(variantId, "M", "SKU-1", null, 500, null, null, null, List.of(), List.of(),
                                    null))))).getReason());
            assertEquals("SELLER_PERMISSION_REQUIRED", assertThrows(ResponseStatusException.class, () -> products.update(
                    catalogueEditor, shopId, product.id(), inputFor(product, "Denim Jacket", List.of(variant(product, 4000),
                            new VariantInput(null, "L", "SKU-L", null, null, null, null, null, List.of(),
                                    List.of(new PriceInput(marketCountryId, "USD", 0, null)), null))))).getReason());
            assertEquals(4000, jdbc.queryForObject("SELECT amount_minor FROM product_variant_prices WHERE variant_id=? "
                    + "AND status='ACTIVE' AND effective_until IS NULL", Long.class, variantId));
            // 100%-off codes (and any other code) are a pricing decision as well.
            DiscountCodeInput free = new DiscountCodeInput("FREE" + catalogueEditor.toString().substring(0, 4), "PERCENTAGE",
                    new BigDecimal("100"), null, null, null, null, java.time.Instant.now().minusSeconds(60),
                    java.time.Instant.now().plusSeconds(86400));
            assertEquals("SELLER_PERMISSION_REQUIRED", assertThrows(ResponseStatusException.class,
                    () -> discounts.create(catalogueEditor, shopId, free)).getReason());
        }
        DiscountCode code = discounts.create(sellerUser, shopId, new DiscountCodeInput("TEN", "PERCENTAGE",
                new BigDecimal("10"), null, null, null, null, java.time.Instant.now().minusSeconds(60),
                java.time.Instant.now().plusSeconds(86400)));
        assertEquals("SELLER_PERMISSION_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> discounts.setStatus(editor, shopId, code.id(), "PAUSED")).getReason());
        assertEquals("ACTIVE", discounts.list(editor, shopId).getFirst().status()); // reading stays open

        // Administrators (and the owner) price freely.
        SellerProduct repriced = products.update(administrator, shopId, product.id(),
                inputFor(product, "Denim Jacket", List.of(variant(product, 3500))));
        assertEquals(3500, repriced.variants().getFirst().prices().getFirst().amount().amountMinor());
        assertEquals("PAUSED", discounts.setStatus(administrator, shopId, code.id(), "PAUSED").status());
    }

    @Test
    void theShopDispatchAddressCannotBeEditedThroughThePersonalAddressBook() throws Exception {
        UUID administrator = user("shop-address-admin");
        businessSeller(Map.of(administrator, "ADMINISTRATOR"));
        sellers.updateShippingProfile(administrator, shopId, new ShippingProfileInput(
                new AddressInput(marketCountryId, "5 Dispatch Way", null, "Depot City", null, "55555"), 1, 3, null, null,
                null, null));
        UUID addressId = sellers.shippingProfile(shopId).origin().id();
        jdbc.update("UPDATE business_account_members SET revoked_at=now(),revoked_by_user_id=? WHERE user_id=?",
                sellerUser, administrator);

        AddressInput tampered = new AddressInput(marketCountryId, "1 Elsewhere", null, "Nowhere", null, "00000");
        assertEquals("ADDRESS_MANAGED_BY_SHOP", assertThrows(ResponseStatusException.class,
                () -> carts.updateAddress(administrator, addressId, tampered)).getReason());
        assertEquals("ADDRESS_MANAGED_BY_SHOP", assertThrows(ResponseStatusException.class,
                () -> carts.deleteAddress(administrator, addressId)).getReason());
        mvc.perform(put("/api/v1/shop/me/addresses/" + addressId).with(asUser(administrator))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"countryId\":\"" + marketCountryId + "\",\"line1\":\"1 Elsewhere\","
                                + "\"city\":\"Nowhere\",\"postalCode\":\"00000\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ADDRESS_MANAGED_BY_SHOP"));
        assertEquals("5 Dispatch Way", sellers.shippingProfile(shopId).origin().line1());
        // The seller route is policy-checked: a removed member cannot reach it either.
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> sellers.updateShippingProfile(administrator,
                shopId, new ShippingProfileInput(tampered, 1, 3, null, null, null, null))).getStatusCode().value());

        // Ordinary address-book entries are still editable and deletable.
        UUID mine = carts.createAddress(administrator, new AddressInput(marketCountryId, "2 Home St", null, "Town", null,
                "10001")).id();
        assertEquals("3 Home St", carts.updateAddress(administrator, mine, new AddressInput(marketCountryId, "3 Home St",
                null, "Town", null, "10001")).line1());
        carts.deleteAddress(administrator, mine);
    }
}
