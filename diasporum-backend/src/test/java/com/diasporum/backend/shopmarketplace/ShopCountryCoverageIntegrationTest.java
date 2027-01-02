package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.BalanceSweepService;
import com.diasporum.backend.shopmarketplace.internal.application.EarningsService;
import com.diasporum.backend.shopmarketplace.internal.application.ManualPayoutSettlementService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerPayoutService;
import com.diasporum.backend.shopmarketplace.internal.application.CartService;
import com.diasporum.backend.shopmarketplace.internal.application.DiscountService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.MarketUpdate;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceFinanceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceFinanceAdminService.AdjustmentInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.DiscountCodeInput;
import com.diasporum.backend.shopmarketplace.internal.application.CatalogQueryService;
import com.diasporum.backend.shopmarketplace.internal.application.CheckoutService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderLifecycleService;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentService;
import com.diasporum.backend.shopmarketplace.internal.application.ProductService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingConfigService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Cart;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CartGroup;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutQuote;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PriceInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductCard;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PayoutAccountView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PayoutSettings;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.QuoteRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.RegisterPayoutAccountRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SearchFilters;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerProduct;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingRules;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingZoneView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShopDetail;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.VariantInput;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Shop country coverage on real migrated PostgreSQL: a payer country separate from the delivery
 * market, per-shop payout readiness, the manual payout rail and the settlement-currency guard.
 * The diaspora path is an Ethiopian market that also prices in USD, bought by a member paying from
 * GB, with the platform contracted in GB. The payment provider is the recording test double.
 */
@SpringBootTest(properties = {"diasporum.shop.moderation-mode=AUTO_APPROVE",
        "diasporum.shop.jobs.enabled=false", "diasporum.shop.tax-environment=TEST",
        "diasporum.payments.payout-data-key=" + ShopCountryCoverageIntegrationTest.PAYOUT_KEY,
        "diasporum.shop.connect-return-url=https://app.test/connect/return",
        "diasporum.shop.connect-refresh-url=https://app.test/connect/refresh",
        "diasporum.shop.connect-web-url=https://site.test/business/payouts",
        "diasporum.shop.payment-return-url=https://api.test/api/v1/shop/checkout/return?result=success&orderId={ORDER_ID}",
        "diasporum.shop.payment-cancel-url=https://api.test/api/v1/shop/checkout/return?result=cancelled&orderId={ORDER_ID}"})
@Testcontainers
@Import(ShopPaymentLifecycleIntegrationTest.ProviderConfig.class)
class ShopCountryCoverageIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String KEY = RecordingPaymentProvider.KEY;
    static final String PAYOUT_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired RecordingPaymentProvider provider;
    @Autowired SellerService sellers;
    @Autowired ProductService products;
    @Autowired CartService carts;
    @Autowired CheckoutService checkout;
    @Autowired ShippingConfigService shipping;
    @Autowired CatalogQueryService catalog;
    @Autowired OrderLifecycleService lifecycle;
    @Autowired PaymentService payments;
    @Autowired PaymentsApi paymentsApi;
    @Autowired SellerPayoutService sellerPayouts;
    @Autowired DiscountService discounts;
    @Autowired MarketplaceAdminService marketAdmin;
    @Autowired ShopPaymentLifecycleIntegrationTest.OtherPaymentProvider otherProvider;
    @Autowired PaymentsAdminService paymentsAdmin;
    @Autowired ManualPayoutSettlementService manualPayouts;
    @Autowired MarketplaceFinanceAdminService finance;
    @Autowired BalanceSweepService sweeps;
    @Autowired EarningsService earnings;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    UUID et;
    UUID gb;
    UUID us;
    UUID sellerUser;
    UUID buyerUser;
    UUID sellerId;
    UUID shopId;
    UUID methodId;
    UUID variantId;
    UUID productId;
    UUID categoryId;
    UUID providerAccountId;

    @BeforeEach
    void setup() {
        provider.reset();
        jdbc.execute("TRUNCATE tax_transaction_reversals,payment_reconciliation_items,payment_reconciliation_runs,"
                + "marketplace_payout_attempts,marketplace_payout_items,marketplace_payouts,payee_payout_account_events,"
                + "payee_payout_accounts,settlement_funding_routes,marketplace_payout_routes,marketplace_collection_routes,"
                + "marketplace_payment_corridors,payment_provider_accounts,payment_provider_capability_history,"
                + "payment_provider_capabilities,marketplace_ledger_entries,marketplace_ledger_transactions,"
                + "seller_payout_records,seller_transfers,marketplace_refunds,marketplace_payment_transactions,"
                + "marketplace_payments,marketplace_chargeback_allocations,marketplace_disputes,seller_payment_accounts,"
                + "order_items,seller_orders,orders,checkout_items,checkout_sessions,inventory_reservations,"
                + "inventory_movements,inventory_items,product_variant_prices,product_variant_attribute_values,"
                + "product_variants,product_market_availability,product_media,products,shipping_method_rules,"
                + "shipping_methods,shipping_zone_countries,shipping_zones,shop_shipping_profiles,inventory_locations,"
                + "shop_policies,shop_media,shop_communities,shops,shopping_cart_items,shopping_carts,wishlist_items,"
                + "wishlists,discount_redemptions,discount_codes,addresses,tax_calculations,marketplace_sellers,"
                + "media_objects,marketplace_webhook_events,marketplace_country_settings,tax_provider_configurations,"
                + "marketplace_commission_rules,product_categories CASCADE");
        et = country("ET");
        gb = country("GB");
        us = country("US");
        sellerUser = user("cc-seller");
        buyerUser = user("cc-buyer");
        // The ET market prices in ETB and, for the diaspora, in USD.
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,buyer_checkout_enabled,"
                + "seller_onboarding_enabled,shipping_enabled,tax_enabled,default_currency,supported_currencies) "
                + "VALUES(?,'ACTIVE',true,true,true,true,'ETB',ARRAY['ETB','USD'])", et);
        jdbc.update("INSERT INTO tax_provider_configurations(provider_key,country_id,environment,is_enabled,"
                + "non_secret_configuration) VALUES('NO_COLLECTION',?,'TEST',true,"
                + "'{\"approvalReference\":\"test-approval\"}'::jsonb)", et);
        categoryId = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", categoryId,
                "cc-cat-" + categoryId.toString().substring(0, 8));
        sellerId = sellers.createSeller(sellerUser, "INDIVIDUAL", null, et, "Addis Legal", "Addis Crafts").id();
        shopId = sellers.createShop(sellerUser, sellerId, "Addis Crafts", "Handmade", et).shop().id();
        sellers.updateShippingProfile(sellerUser, shopId, new ShippingProfileInput(
                new AddressInput(et, "1 Bole Rd", null, "Addis Ababa", null, "1000"), 1, 3, null, null, null, null));
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Ethiopia", List.of(et));
        ShippingMethodView method = shipping.saveMethod(sellerUser, shopId, zone.id(), null,
                new ShippingMethodInput("Courier", "FLAT_RATE", "USD", new ShippingRules(500L, null, null, null, 2, 5)));
        methodId = method.id();
        sellers.updatePolicy(sellerUser, shopId, "RETURNS", "14-day returns.");
        sellers.submitShop(sellerUser, shopId);
        UUID image = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,'PRODUCT','PUBLIC','READY','image/jpeg')", image, sellerUser,
                "k/" + image);
        SellerProduct product = products.create(sellerUser, shopId, new ProductInput(categoryId, "Scarf", "Woven",
                "Brand", "NEW", Map.of(), List.of(), List.of(image), List.of(et),
                List.of(new VariantInput(null, "One size", "SKU-SC", null, 200, null, null, null, List.of(),
                        List.of(new PriceInput(et, "USD", 3000, null)), 5))));
        products.publish(sellerUser, shopId, product.id());
        productId = product.id();
        variantId = product.variants().getFirst().id();
        configureRouting();
    }

    /**
     * The platform contracts the test provider in GB. ET sellers are paid by a (test-only) connected
     * account in USD; GB payers may pay the ET market by card in USD.
     */
    private void configureRouting() {
        jdbc.update("INSERT INTO payment_providers(provider_key,display_name,integration_type,is_active,adapter_status,"
                + "operational_status) VALUES(?,'Test pay','API',true,'IMPLEMENTED','OPERATIONAL') "
                + "ON CONFLICT (provider_key) DO UPDATE SET is_active=true,adapter_status='IMPLEMENTED',"
                + "operational_status='OPERATIONAL'", KEY);
        capability(KEY, "COLLECT_PAYMENT", gb, "USD", "CARD");
        capability(KEY, "CONNECTED_ACCOUNT_ONBOARDING", et, "USD", null);
        capability(KEY, "CREATE_TRANSFER", et, "USD", null);
        providerAccountId = account(KEY, "platform");
        jdbc.update("INSERT INTO marketplace_collection_routes(market_country_id,buyer_country_id,currency_code,"
                + "payment_method,provider_account_id,is_active) VALUES(?,?,'USD','CARD',?,true)", et, gb,
                providerAccountId);
        jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,destination_type,"
                + "provider_account_id,is_active) VALUES(?,'USD','CONNECTED_ACCOUNT',?,true)", et, providerAccountId);
        jdbc.update("INSERT INTO settlement_funding_routes(collection_account_id,payout_account_id,currency_code,"
                + "funding_mechanism,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'USD','SAME_PROVIDER_BALANCE',true,now(),'TEST-APPROVAL')", providerAccountId,
                providerAccountId);
        UUID spa = jdbc.queryForObject("INSERT INTO seller_payment_accounts(seller_id,provider_key,connected_account_id,"
                + "account_type,onboarding_status,charges_enabled,payouts_enabled,details_submitted) "
                + "VALUES(?,?,'acct_et','EXPRESS','COMPLETE',true,true,true) RETURNING id", UUID.class, sellerId, KEY);
        paymentsApi.upsertConnectedAccount(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, et), KEY, spa,
                "acct_et", et, sellerUser);
        paymentsApi.syncConnectedAccount(spa, true, true, false, false);
    }

    UUID capability(String providerKey, String capability, UUID country, String currency, String method) {
        return jdbc.queryForObject("INSERT INTO payment_provider_capabilities(provider_key,capability,platform_country_id,"
                + "country_id,currency_code,payment_method,verification_status,source_url,verified_on,is_enabled) "
                + "VALUES(?,?,?,?,?,?,'VERIFIED_SUPPORTED','https://example.invalid/docs',current_date,true) RETURNING id",
                UUID.class, providerKey, capability, gb, country, currency, method);
    }

    UUID account(String providerKey, String label) {
        return jdbc.queryForObject("INSERT INTO payment_provider_accounts(provider_key,account_label,merchant_country_id,"
                + "environment,secret_reference,status,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,?,'TEST','TEST_SECRET','ACTIVE',now(),'TEST-APPROVAL') RETURNING id", UUID.class,
                providerKey, label, gb);
    }

    UUID country(String iso2) {
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
    }

    UUID user(String subject) {
        UUID userId = IdentityTestSupport.provision(ctx, ISSUER, subject + "-" + UUID.randomUUID());
        jdbc.update("UPDATE profiles SET profile_completed_at=now() WHERE id=?", userId);
        return userId;
    }

    UUID admin() {
        UUID admin = user("cc-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')", admin);
        return admin;
    }

    UUID etAddress() {
        return carts.createAddress(buyerUser, new AddressInput(et, "9 Piassa", null, "Addis Ababa", null, "1000")).id();
    }

    CheckoutQuote quote(String payerCountry) {
        carts.add(buyerUser, variantId, 1, et, "USD");
        return checkout.quote(buyerUser, new QuoteRequest(et, "USD", etAddress(), "Buyer", null,
                Map.of(shopId, "METHOD:" + methodId), List.of(), payerCountry));
    }

    // ------------------------------------------------------------------ payer country

    @Test
    void aGbPayerPaysByCardForDeliveryInTheEthiopianMarketInUsd() {
        CheckoutQuote quote = quote("GB");
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        assertEquals("GB", quote.payerCountry());
        assertEquals("USD", quote.currencyCode());
        assertEquals(3500, quote.totals().total().amountMinor());
        assertEquals(1, quote.paymentMethods().size());
        assertEquals("CARD", quote.paymentMethods().getFirst().paymentMethod());

        UUID orderId = checkout.place(buyerUser, quote.checkoutSessionId(), null, "gb").orderId();
        assertEquals(gb, jdbc.queryForObject("SELECT r.buyer_country_id FROM marketplace_payments mp "
                + "JOIN marketplace_collection_routes r ON r.id=mp.collection_route_id WHERE mp.order_id=?", UUID.class,
                orderId));
        assertEquals("ET", jdbc.queryForObject("SELECT country_code FROM order_addresses WHERE order_id=? LIMIT 1",
                String.class, orderId).trim());
    }

    @Test
    void aPayerCountryWithoutACollectionRouteGetsAClearReason() {
        CheckoutQuote quote = quote("US");
        assertFalse(quote.canPlaceOrder());
        assertEquals("US", quote.payerCountry());
        assertTrue(quote.blockingIssues().contains("PAYMENT_UNAVAILABLE:NO_COLLECTION_ROUTE_FOR_PAYER_COUNTRY"),
                () -> "blocking=" + quote.blockingIssues());
        assertTrue(quote.paymentMethods().isEmpty());
    }

    @Test
    void theBuyersResidenceIsThePayerCountryByDefault() {
        jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", gb, buyerUser);
        CheckoutQuote quote = quote(null);
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        assertEquals("GB", quote.payerCountry());
    }

    @Test
    void theDeliveryAddressMustStillBeInTheMarketAndThePayerCountryIsValidated() {
        carts.add(buyerUser, variantId, 1, et, "USD");
        UUID london = carts.createAddress(buyerUser, new AddressInput(gb, "1 Strand", null, "London", null, "WC2")).id();
        ResponseStatusException mismatch = assertThrows(ResponseStatusException.class, () -> checkout.quote(buyerUser,
                new QuoteRequest(et, "USD", london, "Buyer", null, Map.of(), List.of(), "GB")));
        assertEquals("ADDRESS_MARKET_MISMATCH", mismatch.getReason());
        ResponseStatusException invalid = assertThrows(ResponseStatusException.class, () -> checkout.quote(buyerUser,
                new QuoteRequest(et, "USD", etAddress(), "Buyer", null, Map.of(), List.of(), "ZZ")));
        assertEquals("INVALID_PAYER_COUNTRY", invalid.getReason());

        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(et, "USD", etAddress(), "Buyer", null,
                Map.of(shopId, "METHOD:" + methodId), List.of(), "GB"));
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        ResponseStatusException changed = assertThrows(ResponseStatusException.class,
                () -> checkout.place(buyerUser, quote.checkoutSessionId(), null, "US"));
        assertEquals("CHECKOUT_PAYER_COUNTRY_CHANGED", changed.getReason());
    }

    // ------------------------------------------------------------------ per-shop payout readiness

    void makeUnpayable(UUID seller) {
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='PENDING_VERIFICATION',is_default=false "
                + "WHERE marketplace_seller_id=?", seller);
    }

    /** A second, payable ET shop: {shopId, methodId, variantId}. */
    UUID[] secondShop() {
        UUID owner = user("cc-seller2");
        UUID seller = sellers.createSeller(owner, "INDIVIDUAL", null, et, "Gondar Legal", "Gondar Weaves").id();
        UUID shop = sellers.createShop(owner, seller, "Gondar Weaves", "Weaving", et).shop().id();
        sellers.updateShippingProfile(owner, shop, new ShippingProfileInput(
                new AddressInput(et, "2 Piazza", null, "Gondar", null, "2000"), 1, 3, null, null, null, null));
        ShippingZoneView zone = shipping.saveZone(owner, shop, null, "Ethiopia", List.of(et));
        UUID method = shipping.saveMethod(owner, shop, zone.id(), null,
                new ShippingMethodInput("Courier", "FLAT_RATE", "USD", new ShippingRules(500L, null, null, null, 2, 5))).id();
        sellers.updatePolicy(owner, shop, "RETURNS", "14-day returns.");
        sellers.submitShop(owner, shop);
        UUID image = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,'PRODUCT','PUBLIC','READY','image/jpeg')", image, owner,
                "k/" + image);
        SellerProduct product = products.create(owner, shop, new ProductInput(categoryId, "Basket", "Woven",
                "Brand", "NEW", Map.of(), List.of(), List.of(image), List.of(et),
                List.of(new VariantInput(null, "One size", "SKU-BK", null, 200, null, null, null, List.of(),
                        List.of(new PriceInput(et, "USD", 2000, null)), 5))));
        products.publish(owner, shop, product.id());
        UUID spa = jdbc.queryForObject("INSERT INTO seller_payment_accounts(seller_id,provider_key,connected_account_id,"
                + "account_type,onboarding_status,charges_enabled,payouts_enabled,details_submitted) "
                + "VALUES(?,?,'acct_et2','EXPRESS','COMPLETE',true,true,true) RETURNING id", UUID.class, seller, KEY);
        paymentsApi.upsertConnectedAccount(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, seller, et), KEY, spa,
                "acct_et2", et, owner);
        paymentsApi.syncConnectedAccount(spa, true, true, false, false);
        return new UUID[] {shop, method, product.variants().getFirst().id()};
    }

    @Test
    void aShopWhoseSellerCannotBePaidStaysVisibleButIsNotPurchasable() {
        assertTrue(catalog.shop(buyerUser, shopId).purchasable());
        assertTrue(catalog.product(buyerUser, productId, et, "USD").marketAvailability().purchasable());
        makeUnpayable(sellerId);

        ShopDetail shop = catalog.shop(buyerUser, shopId);
        assertFalse(shop.purchasable());
        assertEquals("SELLER_NOT_PAYABLE", shop.unavailableReason());
        var availability = catalog.product(buyerUser, productId, et, "USD").marketAvailability();
        assertFalse(availability.purchasable());
        assertEquals("SELLER_NOT_PAYABLE", availability.reason());
        List<ProductCard> cards = catalog.search(buyerUser, new SearchFilters(et, "USD", null, null, shopId, List.of(),
                null, null, null, Map.of(), false, null, null), null, 20).items();
        assertEquals(1, cards.size(), "the product stays listed");
        assertFalse(cards.getFirst().purchasable());
        assertEquals("SELLER_NOT_PAYABLE", cards.getFirst().unavailableReason());

        Cart cart = carts.add(buyerUser, variantId, 1, et, "USD"); // adding is still allowed
        assertEquals("SELLER_NOT_PAYABLE", cart.groups().getFirst().items().getFirst().issue());
        assertTrue(cart.hasIssues());
    }

    @Test
    void checkoutNamesTheUnpayableShopAndTheRestOfTheCartCanBeBoughtOnceItIsRemoved() {
        UUID[] other = secondShop();
        makeUnpayable(sellerId);
        carts.add(buyerUser, variantId, 1, et, "USD");
        carts.add(buyerUser, other[2], 1, et, "USD");
        UUID address = etAddress();
        Map<UUID, String> methods = Map.of(shopId, "METHOD:" + methodId, other[0], "METHOD:" + other[1]);
        CheckoutQuote blocked = checkout.quote(buyerUser, new QuoteRequest(et, "USD", address, "Buyer", null, methods,
                List.of(), "GB"));
        assertFalse(blocked.canPlaceOrder());
        // Only the unpayable shop blocks; both shops are still fully quoted (3000+500 and 2000+500).
        assertEquals(List.of("SELLER_NOT_PAYABLE:Addis Crafts"), blocked.blockingIssues());
        assertEquals(6000, blocked.totals().total().amountMinor());

        Cart cart = carts.cart(buyerUser, et, "USD");
        CartGroup unpayable = cart.groups().stream().filter(g -> g.shopId().equals(shopId)).findFirst().orElseThrow();
        carts.remove(buyerUser, unpayable.items().getFirst().id(), et);
        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(et, "USD", address, "Buyer", null,
                Map.of(other[0], "METHOD:" + other[1]), List.of(), "GB"));
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        assertEquals(2500, quote.totals().total().amountMinor());
    }

    @Test
    void aSellerThatLosesItsPayoutAccountAfterTheQuoteCannotBePaidAtPlaceTime() {
        CheckoutQuote quote = quote("GB");
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        makeUnpayable(sellerId);
        ResponseStatusException e = assertThrows(ResponseStatusException.class,
                () -> checkout.place(buyerUser, quote.checkoutSessionId(), null, null));
        assertEquals("SELLER_NOT_PAYABLE:Addis Crafts", e.getReason());
    }

    // ------------------------------------------------------------------ manual payout rail

    UUID manualAccountId;

    /** Finance pays ET sellers' banks in USD from the treasury, funded from the GB collection account. */
    void configureManualRail() {
        jdbc.update("UPDATE payment_providers SET is_active=true,operational_status='OPERATIONAL' WHERE provider_key=?",
                PaymentsApi.MANUAL_PAYOUT_PROVIDER);
        capability(PaymentsApi.MANUAL_PAYOUT_PROVIDER, "PAYOUT_TO_BANK", et, "USD", null);
        manualAccountId = account(PaymentsApi.MANUAL_PAYOUT_PROVIDER, "treasury");
        jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,destination_type,"
                + "provider_account_id,is_active) VALUES(?,'USD','BANK_ACCOUNT',?,true)", et, manualAccountId);
        jdbc.update("INSERT INTO settlement_funding_routes(collection_account_id,payout_account_id,currency_code,"
                + "funding_mechanism,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'USD','PLATFORM_TREASURY_TRANSFER',true,now(),'TREASURY-APPROVAL')", providerAccountId,
                manualAccountId);
    }

    PayoutSettings registerBank(String accountNumber) {
        return sellerPayouts.register(sellerUser, shopId, new RegisterPayoutAccountRequest("BANK_ACCOUNT",
                "MANUAL_PAYOUT", "USD", "Dashen Bank", "Abebe Kebede", accountNumber, null));
    }

    /** A seller paid only by the manual rail: connected account not usable, bank details verified. */
    UUID manualOnlySeller(UUID admin) {
        configureManualRail();
        makeUnpayable(sellerId);
        UUID account = registerBank("1000 2345 6789").accounts().stream()
                .filter(a -> "MANUAL_PAYOUT".equals(a.providerKey())).findFirst().orElseThrow().id();
        paymentsAdmin.setPayeeAccountStatus(admin, account, "VERIFIED", "Bank letter checked by finance");
        return account;
    }

    long balance(String account) {
        String sign = "PLATFORM.CASH".equals(account) ? "CASE entry_side WHEN 'DEBIT' THEN 1 ELSE -1 END"
                : "CASE entry_side WHEN 'CREDIT' THEN 1 ELSE -1 END";
        return jdbc.queryForObject("SELECT COALESCE(sum(" + sign + "*amount_minor),0) FROM marketplace_ledger_entries "
                + "WHERE ledger_account_code=?", Long.class, account);
    }

    /** Places, pays and releases one 35.00 USD order; returns the seller order. */
    UUID releasedOrder() {
        CheckoutQuote quote = quote("GB");
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        UUID orderId = checkout.place(buyerUser, quote.checkoutSessionId(), null, null).orderId();
        provider.markPaid(jdbc.queryForObject("SELECT provider_checkout_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId));
        payments.reconcilePayment(orderId);
        UUID so = jdbc.queryForObject("SELECT id FROM seller_orders WHERE order_id=?", UUID.class, orderId);
        lifecycle.releaseSellerOrder(so);
        return so;
    }

    UUID awaitingPayout() {
        return jdbc.queryForObject("SELECT id FROM marketplace_payouts WHERE status='AWAITING_MANUAL_PAYMENT'",
                UUID.class);
    }

    @Test
    void bankDetailsAreStoredEncryptedShownMaskedAndCountOnceAnAdminVerifiesThem() {
        configureManualRail();
        makeUnpayable(sellerId);
        PayoutSettings settings = registerBank("1000 2345 6789");
        assertTrue(settings.availableMethods().stream().anyMatch(m -> "MANUAL_PAYOUT".equals(m.providerKey())
                && "BANK_ACCOUNT".equals(m.destinationType())));
        PayoutAccountView account = settings.accounts().stream().filter(a -> "MANUAL_PAYOUT".equals(a.providerKey()))
                .findFirst().orElseThrow();
        assertEquals("Dashen Bank ****6789", account.displayLabel());
        assertEquals("PENDING_VERIFICATION", account.verificationStatus());
        assertFalse(account.eligibleForPayout());
        String stored = jdbc.queryForObject("SELECT account_number_encrypted FROM payee_manual_payout_details "
                + "WHERE payout_account_id=?", String.class, account.id());
        assertTrue(stored.startsWith("v1:") && !stored.contains("6789"), stored);
        assertFalse(catalog.shop(buyerUser, shopId).purchasable(), "unverified details do not make a seller payable");

        UUID admin = admin();
        paymentsAdmin.setPayeeAccountStatus(admin, account.id(), "VERIFIED", "Bank letter checked by finance");
        assertTrue(catalog.shop(buyerUser, shopId).purchasable());
        assertTrue(sellers.shopDetail(sellerUser, shopId).readiness().stream()
                .anyMatch(c -> "PAYMENT_ACCOUNT".equals(c.key()) && c.ok()));
        assertEquals("100023456789", paymentsAdmin.manualPayoutDetails(admin, account.id()).get("accountNumber"));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action_key="
                + "'PAYMENTS_MANUAL_PAYOUT_DETAILS_VIEWED' AND target_id=? AND metadata::text NOT LIKE '%6789%'",
                Integer.class, account.id()));
        assertEquals("PLATFORM_ADMIN_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> paymentsAdmin.manualPayoutDetails(sellerUser, account.id())).getReason());

        assertEquals("ACCOUNT_NUMBER_INVALID", assertThrows(ResponseStatusException.class,
                () -> registerBank("12")).getReason());
        assertEquals("PAYOUT_METHOD_NOT_AVAILABLE", assertThrows(ResponseStatusException.class,
                () -> sellerPayouts.register(sellerUser, shopId, new RegisterPayoutAccountRequest("MOBILE_MONEY",
                        "MANUAL_PAYOUT", "USD", null, "Abebe Kebede", null, "+251911223344"))).getReason());
    }

    @Test
    void aManualPayoutIsReservedThenMarkedPaidLikeATransfer() {
        UUID admin = admin();
        manualOnlySeller(admin);
        UUID so = releasedOrder();
        UUID payoutId = awaitingPayout();
        assertEquals(3500L, jdbc.queryForObject("SELECT amount_minor FROM marketplace_payouts WHERE id=?", Long.class,
                payoutId));
        assertEquals(so, jdbc.queryForObject("SELECT seller_order_id FROM marketplace_payout_items WHERE payout_id=?",
                UUID.class, payoutId));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
        assertEquals(3500, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        var listed = manualPayouts.awaiting(admin);
        assertEquals(1, listed.size());
        assertEquals("Dashen Bank ****6789", listed.getFirst().get("destination_label"));
        assertEquals("PLATFORM_ADMIN_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> manualPayouts.markPaid(sellerUser, payoutId, "FT26001", null)).getReason());

        var paid = manualPayouts.markPaid(admin, payoutId, "FT26001", "CBE treasury transfer");
        assertEquals("SUCCEEDED", paid.get("status"));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("PLATFORM.CASH"), "the 35.00 collected left the platform once");
        manualPayouts.markPaid(admin, payoutId, "FT26001", null); // replay: no second posting
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE event_type='PAYOUT_COMPLETED' AND marketplace_payout_id=?", Integer.class, payoutId));
        assertEquals("MANUAL_PAYOUT_NOT_AWAITING", assertThrows(ResponseStatusException.class,
                () -> manualPayouts.markFailed(admin, payoutId, "bank returned it", false)).getReason());
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action_key="
                + "'SHOP_MANUAL_PAYOUT_PAID' AND target_id=?", Integer.class, payoutId));
        assertTrue(provider.transferAmountByKey.isEmpty(), "nothing was sent to a provider");
    }

    @Test
    void aFailedManualPayoutReleasesTheMoneyAndTheBalanceSweepPaysItOnTheSameRail() {
        UUID admin = admin();
        manualOnlySeller(admin);
        releasedOrder();
        UUID first = awaitingPayout();
        manualPayouts.markFailed(admin, first, "Bank returned the transfer", false);
        assertEquals("FAILED", jdbc.queryForObject("SELECT status FROM marketplace_payouts WHERE id=?", String.class,
                first));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(3500, balance("SELLER.PAYABLE"));

        UUID sweep = sweeps.createSweep(sellerId, "USD");
        assertEquals("AWAITING_MANUAL_PAYMENT", jdbc.queryForObject("SELECT status FROM marketplace_payouts WHERE id=?",
                String.class, sweep));
        // The seller sees both payouts on the manual rail: the failed order payout and the balance payout.
        var history = earnings.earnings(sellerUser, shopId).payoutHistory();
        var failed = history.stream().filter(p -> first.equals(p.id())).findFirst().orElseThrow();
        assertEquals("MANUAL_PAYOUT", failed.kind());
        assertEquals("FAILED", failed.status());
        assertEquals("MANUAL_PAYOUT_FAILED", failed.reason());
        assertEquals("Dashen Bank ****6789", failed.destinationLabel());
        assertEquals(3500, failed.breakdown().sellerNet().amountMinor());
        assertTrue(failed.sellerOrderId() != null);
        var awaiting = history.stream().filter(p -> sweep.equals(p.id())).findFirst().orElseThrow();
        assertEquals("MANUAL_PAYOUT", awaiting.kind());
        assertEquals("AWAITING_MANUAL_PAYMENT", awaiting.status());
        assertEquals(null, awaiting.sellerOrderId());
        assertEquals(3500, awaiting.amount().amountMinor());
        assertEquals("BALANCE_SWEEP", jdbc.queryForObject("SELECT payout_type FROM marketplace_payouts WHERE id=?",
                String.class, sweep));
        assertEquals(3500, balance("SELLER.RESERVED"));
        assertEquals(null, sweeps.createSweep(sellerId, "USD"), "one unpaid sweep at a time");
        assertEquals(0, sweeps.processSweeps(), "a manual sweep is never sent to a provider");

        manualPayouts.markPaid(admin, sweep, "FT26002", null);
        var paid = earnings.earnings(sellerUser, shopId).payoutHistory().stream().filter(p -> sweep.equals(p.id()))
                .findFirst().orElseThrow();
        assertEquals("PAID", paid.status());
        assertTrue(paid.paidAt() != null);
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("PLATFORM.CASH"));
    }

    @Test
    void rejectingTheDetailsOfAFailedPayoutStopsFurtherPayoutsToThem() {
        UUID admin = admin();
        UUID account = manualOnlySeller(admin);
        releasedOrder();
        manualPayouts.markFailed(admin, awaitingPayout(), "Account closed at the bank", true);
        assertEquals("REJECTED", jdbc.queryForObject("SELECT verification_status FROM payee_payout_accounts WHERE id=?",
                String.class, account));
        assertEquals(null, sweeps.createSweep(sellerId, "USD"));
        assertEquals(3500, balance("SELLER.PAYABLE"), "the money waits for new details");
        assertFalse(catalog.shop(buyerUser, shopId).purchasable());
    }

    String refusedPayout(UUID admin, UUID payoutId) {
        return assertThrows(ResponseStatusException.class, () -> manualPayouts.markPaid(admin, payoutId, "FT26009",
                null)).getReason();
    }

    @Test
    void aChargebackHoldsTheManualPayoutAndALossTakesTheSellersShareOutOfIt() {
        UUID admin = admin();
        manualOnlySeller(admin);
        UUID so = releasedOrder();
        UUID payoutId = awaitingPayout();
        UUID dispute = jdbc.queryForObject("INSERT INTO marketplace_disputes(payment_id,provider_dispute_id,dispute_type,"
                + "amount_minor,currency_code,status) SELECT mp.id,'dp_manual','CHARGEBACK',1000,'USD','OPEN' FROM "
                + "marketplace_payments mp JOIN seller_orders so ON so.order_id=mp.order_id WHERE so.id=? RETURNING id",
                UUID.class, so);
        lifecycle.holdForChargeback(dispute);
        assertEquals(-1000, balance("SELLER.PAYABLE"), "the seller's share is held from the available balance");
        assertEquals("MANUAL_PAYOUT_CHARGEBACK_OPEN", refusedPayout(admin, payoutId));

        jdbc.update("UPDATE marketplace_disputes SET status='LOST',resolved_at=now() WHERE id=?", dispute);
        lifecycle.settleChargeback(dispute, false);
        assertEquals(2500L, jdbc.queryForObject("SELECT amount_minor FROM marketplace_payouts WHERE id=?", Long.class,
                payoutId), "the lost chargeback comes out of the payout finance has not sent yet");
        assertEquals(2500, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));

        manualPayouts.markPaid(admin, payoutId, "FT26010", null);
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
    }

    @Test
    void aBalancePayoutIsNotMarkedPaidOnceTheSellerOwesPartOfIt() {
        UUID admin = admin();
        manualOnlySeller(admin);
        releasedOrder();
        manualPayouts.markFailed(admin, awaitingPayout(), "Bank returned the transfer", false);
        UUID sweep = sweeps.createSweep(sellerId, "USD");
        assertEquals(3500, balance("SELLER.RESERVED"));

        // After the balance payout was queued the seller came to owe 5.00 (an admin correction here; a refund
        // of an order already paid out does the same), so 35.00 is more than the seller is owed.
        finance.adjust(admin, sellerId, new AdjustmentInput("USD", 500L, "DEBIT", "Overpaid shipping refund",
                "manual-sweep-debit"));
        assertEquals("MANUAL_PAYOUT_AMOUNT_NOT_DUE", refusedPayout(admin, sweep));

        // Finance marks it failed; the next balance payout pays what is owed.
        manualPayouts.markFailed(admin, sweep, "Amount no longer due", false);
        jdbc.update("UPDATE marketplace_payouts SET updated_at=now()-interval '2 days' WHERE id=?", sweep);
        UUID next = sweeps.createSweep(sellerId, "USD");
        assertEquals(3000L, jdbc.queryForObject("SELECT amount_minor FROM marketplace_payouts WHERE id=?", Long.class,
                next));
        manualPayouts.markPaid(admin, next, "FT26011", null);
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
    }

    // ------------------------------------------------------------------ amount precision

    @Test
    void aFixedDiscountInAThreeDecimalCurrencyMustBeAWholeTenFils() {
        java.time.Instant from = java.time.Instant.now().minusSeconds(60);
        java.time.Instant until = java.time.Instant.now().plusSeconds(86400);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> discounts.create(sellerUser,
                shopId, new DiscountCodeInput("KWD1005", "FIXED_AMOUNT", new java.math.BigDecimal("1005"), "KWD", null,
                        null, null, from, until)));
        assertEquals(400, ex.getStatusCode().value());
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", ex.getReason());
        assertEquals("ACTIVE", discounts.create(sellerUser, shopId, new DiscountCodeInput("KWD1000", "FIXED_AMOUNT",
                new java.math.BigDecimal("1000"), "KWD", null, null, null, from, until)).status());
        assertEquals("ACTIVE", discounts.create(sellerUser, shopId, new DiscountCodeInput("USD1005", "FIXED_AMOUNT",
                new java.math.BigDecimal("1005"), "USD", null, null, null, from, until)).status());
    }

    // ------------------------------------------------------------------ several shop payment providers

    @Test
    void aSellerIsOnboardedWithTheProviderRoutedForItsCountryNotTheDefaultAdapter() {
        // ET sellers are now paid through OTHERPAY; the primary test adapter stays installed.
        jdbc.update("UPDATE marketplace_payout_routes SET is_active=false WHERE payee_country_id=?", et);
        jdbc.update("INSERT INTO payment_providers(provider_key,display_name,integration_type,is_active,adapter_status,"
                + "operational_status) VALUES('OTHERPAY','Other pay','API',true,'IMPLEMENTED','OPERATIONAL') "
                + "ON CONFLICT (provider_key) DO UPDATE SET is_active=true,adapter_status='IMPLEMENTED',"
                + "operational_status='OPERATIONAL'");
        capability("OTHERPAY", "CONNECTED_ACCOUNT_ONBOARDING", et, "USD", null);
        capability("OTHERPAY", "CREATE_TRANSFER", et, "USD", null);
        UUID other = account("OTHERPAY", "other");
        jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,destination_type,"
                + "provider_account_id,is_active) VALUES(?,'USD','CONNECTED_ACCOUNT',?,true)", et, other);
        UUID owner = user("cc-other-seller");
        UUID otherSeller = sellers.createSeller(owner, "INDIVIDUAL", null, et, "Gondar Legal", "Gondar Weaves").id();
        UUID otherShop = sellers.createShop(owner, otherSeller, "Gondar Weaves", "Woven", et).shop().id();

        otherProvider.reset();
        otherProvider.enabled = false;
        assertEquals("PAYOUT_METHOD_NOT_AVAILABLE", assertThrows(ResponseStatusException.class,
                () -> sellers.onboardingLink(owner, otherShop, false)).getReason(), "the routed adapter is not installed");
        otherProvider.enabled = true;
        try {
            assertTrue(sellers.onboardingLink(owner, otherShop, false).url().contains("connect-account-" + otherSeller));
            assertEquals(List.of("https://app.test/connect/return", "https://app.test/connect/refresh"),
                    otherProvider.onboardingReturnUrls);
            // Started on the website, the seller comes back to the website.
            sellers.onboardingLink(owner, otherShop, true);
            assertEquals(List.of("https://site.test/business/payouts?shop=" + otherShop,
                    "https://site.test/business/payouts?shop=" + otherShop + "&again=1"), otherProvider.onboardingReturnUrls);
            assertEquals("OTHERPAY", jdbc.queryForObject("SELECT provider_key FROM seller_payment_accounts "
                    + "WHERE seller_id=?", String.class, otherSeller));
            // The status refresh asks the provider that holds the account.
            assertEquals("OTHERPAY", sellers.paymentStatus(owner, otherShop).providerKey());
            assertEquals("COMPLETE", jdbc.queryForObject("SELECT onboarding_status FROM seller_payment_accounts "
                    + "WHERE seller_id=?", String.class, otherSeller));
        } finally {
            otherProvider.enabled = false;
        }
    }

    // ------------------------------------------------------------------ settlement-currency guard

    @Test
    void anAccountThatSettlesOnlyGbpCannotCollectUsdOrBackANewUsdMarketCurrency() {
        UUID admin = admin();
        // While the USD card route is live the account cannot be declared GBP-only.
        assertEquals("SETTLEMENT_CURRENCY_IN_USE:USD", assertThrows(ResponseStatusException.class,
                () -> paymentsAdmin.setSettlementCurrencies(admin, providerAccountId, List.of("gbp"))).getReason());
        assertEquals("SETTLEMENT_CURRENCY_INVALID", assertThrows(ResponseStatusException.class,
                () -> paymentsAdmin.setSettlementCurrencies(admin, providerAccountId, List.of("XX1"))).getReason());
        UUID route = jdbc.queryForObject("SELECT id FROM marketplace_collection_routes WHERE provider_account_id=?",
                UUID.class, providerAccountId);
        paymentsAdmin.setCollectionRouteActive(admin, route, false, "settlement review");
        paymentsAdmin.setSettlementCurrencies(admin, providerAccountId, List.of("gbp"));
        assertEquals("ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED", assertThrows(ResponseStatusException.class,
                () -> paymentsAdmin.setCollectionRouteActive(admin, route, true, null)).getReason());

        // The only active account settles GBP: a market cannot newly offer a currency it would need FX for.
        jdbc.update("UPDATE marketplace_country_settings SET supported_currencies=ARRAY['ETB'] WHERE country_id=?", et);
        assertEquals("MARKET_CURRENCY_NOT_SETTLEABLE:USD", assertThrows(ResponseStatusException.class,
                () -> marketAdmin.updateMarket(admin, et, new MarketUpdate(null, null, null, null, null, null,
                        List.of("ETB", "USD"), null))).getReason());
        // A currency already offered is left alone; a settleable one can be added.
        marketAdmin.updateMarket(admin, et, new MarketUpdate(null, null, null, null, null, null,
                List.of("ETB", "GBP"), null));

        // Returned as a plain list (not a JDBC array) so the admin API can serialize it.
        assertEquals(List.of("GBP", "USD"), paymentsAdmin.setSettlementCurrencies(admin, providerAccountId,
                List.of("GBP", "USD")).get("settlementCurrencies"));
        paymentsAdmin.setCollectionRouteActive(admin, route, true, null);
        marketAdmin.updateMarket(admin, et, new MarketUpdate(null, null, null, null, null, null,
                List.of("ETB", "USD"), null));
        assertTrue(quote("GB").canPlaceOrder());
    }

    @Test
    void aCorridorThatWouldNeedFxCannotBeSwitchedOn() {
        UUID admin = admin();
        Map<String, Object> fx = paymentsAdmin.createCorridor(admin, et, us, "USD", "ETB", "USD in, ETB out");
        UUID fxId = (UUID) fx.get("id");
        paymentsAdmin.approveCorridor(admin, fxId, "LEGAL-FX");
        assertEquals("CORRIDOR_REQUIRES_FX", assertThrows(ResponseStatusException.class,
                () -> paymentsAdmin.setCorridorActive(admin, fxId, true)).getReason());
        assertThrows(org.springframework.dao.DataAccessException.class, () -> jdbc.update(
                "UPDATE marketplace_payment_corridors SET is_active=true WHERE id=?", fxId)); // ck_corridor_no_fx

        Map<String, Object> plain = paymentsAdmin.createCorridor(admin, et, us, "USD", null, null);
        UUID plainId = (UUID) plain.get("id");
        paymentsAdmin.approveCorridor(admin, plainId, "LEGAL-USD");
        assertEquals(true, paymentsAdmin.setCorridorActive(admin, plainId, true).get("isActive"));
    }
}
