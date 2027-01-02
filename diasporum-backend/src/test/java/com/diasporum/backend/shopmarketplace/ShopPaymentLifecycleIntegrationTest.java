package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.shopmarketplace.internal.application.BalanceSweepService;
import com.diasporum.backend.shopmarketplace.internal.application.BuyerCaseService;
import com.diasporum.backend.shopmarketplace.internal.application.CartService;
import com.diasporum.backend.shopmarketplace.internal.application.FulfilmentService;
import com.diasporum.backend.shopmarketplace.internal.application.LedgerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShopCommunityService;
import com.diasporum.backend.shopmarketplace.internal.application.ShopSupport;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider;
import com.diasporum.backend.shopmarketplace.internal.application.TaxService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.TrackingUpdate;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.BuyerCaseView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SearchFilters;
import com.diasporum.backend.shopmarketplace.internal.application.CatalogQueryService;
import com.diasporum.backend.shopmarketplace.internal.application.CheckoutService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.application.ShopReportService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.OrderDetail;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerOrderView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Shipment;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShipmentInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShipmentLineInput;
import com.diasporum.backend.shopmarketplace.internal.application.CommissionService;
import com.diasporum.backend.shopmarketplace.internal.application.EarningsService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceFinanceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderLifecycleService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderService;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentService;
import com.diasporum.backend.shopmarketplace.internal.application.ProductService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerOrderService;
import com.diasporum.backend.shopmarketplace.internal.application.DiscountService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerReportService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerReturnService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingConfigService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutQuote;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.DiscountCodeInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Page;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PriceInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Review;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.QuoteRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Seller;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerProduct;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingRules;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingZoneView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.VariantInput;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Shop payment lifecycle and payment routing on real migrated PostgreSQL/PostGIS, with a
 * recording provider double standing in for the payment provider and a fully database-driven
 * routing configuration (capabilities, approved provider account, collection/payout routes,
 * settlement funding route, verified payee account).
 *
 * <p>Covers: balanced ledger with pending/available/reserved buckets, hold-until-delivery
 * release, no transfer for refunded/cancelled seller orders, idempotent refunds and transfers,
 * late payments, expired holds, allocation failure, webhook redelivery, payout matching,
 * corridor/route/provider/verification gating, blocked payouts, database guards, admin access
 * and internal reconciliation.
 *
 * <p>These are state-machine tests of Dyaspor's own code; they do not exercise any real
 * payment provider and must not be reported as provider integration tests.
 */
@SpringBootTest(properties = {"diasporum.shop.moderation-mode=AUTO_APPROVE",
        "diasporum.shop.jobs.enabled=false", "diasporum.shop.tax-environment=TEST",
        "diasporum.shop.reviews-auto-publish=false",
        "diasporum.shop.payment-return-url=https://api.test/api/v1/shop/checkout/return?result=success&orderId={ORDER_ID}",
        "diasporum.shop.payment-cancel-url=https://api.test/api/v1/shop/checkout/return?result=cancelled&orderId={ORDER_ID}"})
@Testcontainers
@Import(ShopPaymentLifecycleIntegrationTest.ProviderConfig.class)
class ShopPaymentLifecycleIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String KEY = RecordingPaymentProvider.KEY;

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @TestConfiguration
    static class ProviderConfig {
        @Bean
        @Primary
        RecordingPaymentProvider recordingPaymentProvider() {
            return new RecordingPaymentProvider();
        }

        /** A second shop payment provider, available only while a test switches it on. */
        @Bean
        OtherPaymentProvider otherPaymentProvider() {
            return new OtherPaymentProvider();
        }

        /** The TESTPAY provider's statement; available only while a test switches it on. */
        @Bean
        FakeStatementAdapter fakeStatementAdapter() {
            return new FakeStatementAdapter();
        }

        @Bean
        RecordingTaxProvider recordingTaxProvider() {
            return new RecordingTaxProvider();
        }

        @Bean
        TenPercentTaxProvider tenPercentTaxProvider() {
            return new TenPercentTaxProvider();
        }

        /** Ordered first so it wins the SHIPPO key lookup; disabled unless a test enables it. */
        @Bean
        @org.springframework.core.annotation.Order(org.springframework.core.Ordered.HIGHEST_PRECEDENCE)
        FakeShippoProvider fakeShippoProvider() {
            return new FakeShippoProvider();
        }
    }

    @Autowired FakeShippoProvider fakeShippo;
    @Autowired FakeStatementAdapter statementAdapter;
    @Autowired OtherPaymentProvider otherProvider;
    @Autowired ShopSupport shopSupport;
    @Autowired PlatformTransactionManager transactionManager;

    /**
     * Quote-time tax double: 10% of every line, shipping included. Like the Stripe adapter it
     * returns shipping tax separately, recognised by {@link TaxProvider#isShippingReference}.
     */
    static class TenPercentTaxProvider implements TaxProvider {
        static final String KEY = "TEST_TEN_PERCENT_TAX";

        @Override
        public String key() {
            return KEY;
        }

        @Override
        public boolean available() {
            return true;
        }

        @Override
        public TaxResult calculate(TaxRequest request, Map<String, Object> configuration) {
            Map<String, LineTax> lines = new java.util.HashMap<>();
            Map<String, LineTax> shipping = new java.util.HashMap<>();
            long total = 0;
            for (TaxLine line : request.lines()) {
                total += line.amountMinor() / 10;
                (TaxProvider.isShippingReference(line.reference()) ? shipping : lines).put(line.reference(),
                        new LineTax(line.amountMinor() / 10, new BigDecimal("0.10"), "XX", "VAT"));
            }
            for (TaxShipping line : request.shipping()) {
                total += line.amountMinor() / 10;
                (TaxProvider.isShippingReference(line.reference()) ? shipping : lines).put(line.reference(),
                        new LineTax(line.amountMinor() / 10, new BigDecimal("0.10"), "XX", "VAT"));
            }
            return new TaxResult("ten-" + UUID.randomUUID(), lines, shipping, total, "PROVIDER", "test");
        }
    }

    static class OtherPaymentProvider extends RecordingPaymentProvider {
        volatile boolean enabled;

        @Override
        public String key() {
            return "OTHERPAY";
        }

        @Override
        public boolean available() {
            return enabled;
        }
    }

    @Autowired RecordingPaymentProvider provider;
    @Autowired SellerService sellers;
    @Autowired ProductService products;
    @Autowired CartService carts;
    @Autowired CheckoutService checkout;
    @Autowired ShippingConfigService shipping;
    @Autowired OrderService orders;
    @Autowired SellerOrderService sellerOrders;
    @Autowired SellerReturnService sellerReturns;
    @Autowired SellerReportService sellerReports;
    @Autowired DiscountService discounts;
    @Autowired OrderLifecycleService lifecycle;
    @Autowired PaymentService payments;
    @Autowired CommissionService commission;
    @Autowired EarningsService earnings;
    @Autowired MarketplaceFinanceAdminService finance;
    @Autowired MarketplaceAdminService admin;
    @Autowired ShopReportService reports;
    @Autowired CatalogQueryService catalog;
    @Autowired BuyerCaseService cases;
    @Autowired FulfilmentService fulfilment;
    @Autowired ShopCommunityService shopCommunities;
    @Autowired TaxService taxes;
    @Autowired BalanceSweepService sweeps;
    @Autowired RecordingTaxProvider taxProvider;
    @Autowired PaymentsApi paymentsApi;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    private UUID sellerUser;
    private UUID buyerUser;
    private UUID sellerId;
    private UUID marketCountryId;
    private UUID otherCountryId;
    private UUID shopId;
    private UUID categoryId;
    private UUID methodId;
    private UUID variantId;
    private UUID providerAccountId;
    private UUID collectionRouteId;
    private UUID payoutRouteId;
    private UUID payeeAccountId;

    @BeforeEach
    void setup() {
        provider.reset();
        statementAdapter.reset();
        taxProvider.reset();
        jdbc.execute("TRUNCATE tax_transaction_reversals, payment_reconciliation_items,payment_reconciliation_runs,marketplace_payout_attempts,"
                + "marketplace_payout_items,marketplace_payouts,payee_payout_account_events,payee_payout_accounts,"
                + "settlement_funding_routes,marketplace_payout_routes,marketplace_collection_routes,"
                + "marketplace_payment_corridors,payment_provider_accounts,payment_provider_capability_history,"
                + "payment_provider_capabilities,"
                + "marketplace_ledger_entries,marketplace_ledger_transactions,seller_payout_records,"
                + "seller_transfers,marketplace_refunds,marketplace_payment_transactions,marketplace_payments,"
                + "marketplace_chargeback_allocations,marketplace_disputes,seller_payment_accounts,order_items,seller_orders,orders,checkout_items,"
                + "checkout_sessions,inventory_reservations,inventory_movements,inventory_items,product_variant_prices,"
                + "product_variant_attribute_values,product_variants,product_market_availability,"
                + "product_media,products,shipping_method_rules,shipping_methods,"
                + "shipping_zone_countries,shipping_zones,shop_shipping_profiles,inventory_locations,"
                + "shop_policies,shop_media,shop_communities,shops,shopping_cart_items,shopping_carts,"
                + "wishlist_items,wishlists,discount_redemptions,discount_codes,addresses,"
                + "tax_calculations,marketplace_sellers,media_objects,marketplace_webhook_events,"
                + "marketplace_country_settings,tax_provider_configurations,"
                + "marketplace_commission_rules,product_categories CASCADE");
        sellerUser = user("pay-seller");
        buyerUser = user("pay-buyer");
        List<UUID> countries = jdbc.queryForList("SELECT id FROM countries ORDER BY iso2 LIMIT 2", UUID.class);
        marketCountryId = countries.get(0);
        otherCountryId = countries.get(1);
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,buyer_checkout_enabled,"
                + "seller_onboarding_enabled,shipping_enabled,tax_enabled,default_currency,supported_currencies) "
                + "VALUES(?,'ACTIVE',true,true,true,true,'USD',ARRAY['USD'])", marketCountryId);
        jdbc.update("INSERT INTO tax_provider_configurations(provider_key,country_id,environment,is_enabled,"
                + "non_secret_configuration) VALUES('NO_COLLECTION',?,'TEST',true,"
                + "'{\"approvalReference\":\"test-approval\"}'::jsonb)", marketCountryId);
        categoryId = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", categoryId,
                "pay-cat-" + categoryId.toString().substring(0, 8));
        Seller seller = sellers.createSeller(sellerUser, "INDIVIDUAL", null, marketCountryId, "Seller Legal",
                "Seller Display");
        sellerId = seller.id();
        shopId = sellers.createShop(sellerUser, sellerId, "Pay Shop", "Payments test shop", marketCountryId)
                .shop().id();
        sellers.updateShippingProfile(sellerUser, shopId, new ShippingProfileInput(
                new AddressInput(marketCountryId, "1 Test St", null, "Testville", null, "12345"), 1, 3, null, null,
                null, null));
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Domestic", List.of(marketCountryId));
        ShippingMethodView method = shipping.saveMethod(sellerUser, shopId, zone.id(), null,
                new ShippingMethodInput("Standard", "FLAT_RATE", "USD", new ShippingRules(500L, null, null, null, 2, 5)));
        methodId = method.id();
        sellers.updatePolicy(sellerUser, shopId, "RETURNS", "30-day returns accepted.");
        sellers.submitShop(sellerUser, shopId);
        UUID image = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,'PRODUCT','PUBLIC','READY','image/jpeg')", image, sellerUser,
                "k/" + image);
        SellerProduct product = products.create(sellerUser, shopId, new ProductInput(categoryId, "Jacket", "Nice",
                "Brand", "NEW", Map.of(), List.of(), List.of(image), List.of(marketCountryId),
                List.of(new VariantInput(null, "M", "SKU-P", null, 500, null, null, null, List.of(),
                        List.of(new PriceInput(marketCountryId, "USD", 4000, null)), 5))));
        products.publish(sellerUser, shopId, product.id());
        variantId = product.variants().getFirst().id();
        configurePaymentRouting();
    }

    /** Database-driven routing for the test provider: the same rows an admin would create. */
    private void configurePaymentRouting() {
        jdbc.update("INSERT INTO payment_providers(provider_key,display_name,integration_type,is_active,adapter_status,"
                + "operational_status) VALUES(?,'Test pay','API',true,'IMPLEMENTED','OPERATIONAL') "
                + "ON CONFLICT (provider_key) DO UPDATE SET is_active=true,adapter_status='IMPLEMENTED',"
                + "operational_status='OPERATIONAL'", KEY);
        for (String[] cap : List.of(new String[] {"COLLECT_PAYMENT", "CARD"},
                new String[] {"CONNECTED_ACCOUNT_ONBOARDING", null}, new String[] {"CREATE_TRANSFER", null})) {
            capability(cap[0], marketCountryId, cap[1], true);
        }
        providerAccountId = jdbc.queryForObject("INSERT INTO payment_provider_accounts(provider_key,account_label,"
                + "merchant_country_id,environment,secret_reference,status,compliance_approved_at,compliance_reference) "
                + "VALUES(?,'platform',?,'TEST','TEST_SECRET','ACTIVE',now(),'TEST-APPROVAL') RETURNING id", UUID.class,
                KEY, marketCountryId);
        collectionRouteId = jdbc.queryForObject("INSERT INTO marketplace_collection_routes(market_country_id,currency_code,"
                + "payment_method,provider_account_id,is_active) VALUES(?,'USD','CARD',?,true) RETURNING id", UUID.class,
                marketCountryId, providerAccountId);
        payoutRouteId = jdbc.queryForObject("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,"
                + "destination_type,provider_account_id,is_active) VALUES(?,'USD','CONNECTED_ACCOUNT',?,true) RETURNING id",
                UUID.class, marketCountryId, providerAccountId);
        jdbc.update("INSERT INTO settlement_funding_routes(collection_account_id,payout_account_id,currency_code,"
                + "funding_mechanism,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'USD','SAME_PROVIDER_BALANCE',true,now(),'TEST-APPROVAL')", providerAccountId,
                providerAccountId);
        UUID spa = jdbc.queryForObject("INSERT INTO seller_payment_accounts(seller_id,provider_key,connected_account_id,"
                + "account_type,onboarding_status,charges_enabled,payouts_enabled,details_submitted) "
                + "VALUES(?,?,'acct_seller','EXPRESS','COMPLETE',true,true,true) RETURNING id", UUID.class, sellerId, KEY);
        payeeAccountId = paymentsApi.upsertConnectedAccount(sellerPayee(), KEY, spa, "acct_seller", marketCountryId,
                sellerUser);
        paymentsApi.syncConnectedAccount(spa, true, true, false, false);
    }

    private UUID capability(String capability, UUID country, String method, boolean verified) {
        return jdbc.queryForObject("INSERT INTO payment_provider_capabilities(provider_key,capability,platform_country_id,"
                + "country_id,currency_code,payment_method,verification_status,source_url,verified_on,is_enabled) "
                + "VALUES(?,?,?,?,'USD',?,?,'https://example.invalid/docs',current_date,?) RETURNING id", UUID.class,
                KEY, capability, marketCountryId, country, method,
                verified ? "VERIFIED_SUPPORTED" : "REQUIRES_PROVIDER_CONFIRMATION", verified);
    }

    private PayeeRef sellerPayee() {
        return new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, marketCountryId);
    }

    private UUID user(String subject) {
        UUID userId = IdentityTestSupport.provision(ctx, ISSUER, subject + "-" + UUID.randomUUID());
        jdbc.update("UPDATE profiles SET profile_completed_at=now() WHERE id=?", userId);
        return userId;
    }

    // ------------------------------------------------------------------ helpers

    private CheckoutQuote quote(int quantity) {
        carts.add(buyerUser, variantId, quantity, marketCountryId, "USD");
        var address = carts.createAddress(buyerUser, new AddressInput(marketCountryId, "9 Buyer Rd", null, "Town", null,
                "10001"));
        return checkout.quote(buyerUser, new QuoteRequest(marketCountryId, "USD", address.id(), "Buyer", null,
                Map.of(shopId, "METHOD:" + methodId), List.of()));
    }

    private UUID placeOrder(int quantity) {
        CheckoutQuote quote = quote(quantity);
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        return checkout.place(buyerUser, quote.checkoutSessionId(), quote.paymentMethods().getFirst().optionKey())
                .orderId();
    }

    private String checkoutId(UUID orderId) {
        return jdbc.queryForObject("SELECT provider_checkout_id FROM marketplace_payments WHERE order_id=?", String.class,
                orderId);
    }

    private void pay(UUID orderId) {
        provider.markPaid(checkoutId(orderId));
        payments.reconcilePayment(orderId);
    }

    private UUID sellerOrder(UUID orderId) {
        return jdbc.queryForObject("SELECT id FROM seller_orders WHERE order_id=?", UUID.class, orderId);
    }

    /** Signed balance: debits positive for PLATFORM.CASH; credits positive for liability/revenue accounts. */
    private long balance(String account) {
        String sign = "PLATFORM.CASH".equals(account) || "PLATFORM.DISPUTE_LOSSES".equals(account)
                ? "CASE entry_side WHEN 'DEBIT' THEN 1 ELSE -1 END" : "CASE entry_side WHEN 'CREDIT' THEN 1 ELSE -1 END";
        return jdbc.queryForObject("SELECT COALESCE(sum(" + sign + "*amount_minor),0) FROM marketplace_ledger_entries "
                + "WHERE ledger_account_code=?", Long.class, account);
    }

    private long onHand() {
        return jdbc.queryForObject("SELECT COALESCE(sum(quantity_on_hand),0) FROM inventory_items WHERE variant_id=?",
                Long.class, variantId);
    }

    private void tenPercentCommission() {
        jdbc.update("INSERT INTO marketplace_commission_rules(commission_basis_points,priority,status) "
                + "VALUES(1000,0,'ACTIVE')");
    }

    private void deliveredDaysAgo(UUID sellerOrderId, int days) {
        jdbc.update("UPDATE seller_orders SET status='DELIVERED',dispatched_at=now()-make_interval(days=>?+1),"
                + "delivered_at=now()-make_interval(days=>?) WHERE id=?", days, days, sellerOrderId);
    }

    private UUID admin() {
        UUID admin = user("pay-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')", admin);
        return admin;
    }

    // ------------------------------------------------------------------ lifecycle

    @Test
    void earningsAreHeldUntilDeliveryPlusHoldThenTransferredOnce() {
        UUID orderId = placeOrder(1); // 4000 + 500 shipping, no commission rule configured
        pay(orderId);
        UUID so = sellerOrder(orderId);
        assertEquals("PLACED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        assertEquals(4, onHand());
        assertEquals(4500, balance("SELLER.PENDING"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("PLATFORM.CLEARING"));

        lifecycle.processPendingTransfers();
        assertEquals(0, provider.transferCalls.get()); // nothing is payable before release

        deliveredDaysAgo(so, 3); // hold is 7 days
        assertEquals(0, lifecycle.releaseDueEarnings());
        deliveredDaysAgo(so, 8);
        assertEquals(1, lifecycle.releaseDueEarnings());
        assertEquals(0, balance("SELLER.PENDING"));
        assertEquals(4500, balance("SELLER.RESERVED"));
        assertEquals(payeeAccountId, jdbc.queryForObject("SELECT payee_payout_account_id FROM seller_transfers",
                UUID.class));

        lifecycle.processPendingTransfers();
        lifecycle.processPendingTransfers();
        assertEquals(1, provider.transferCalls.get());
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("PLATFORM.CASH"));

        payments.reconcilePayment(orderId); // replay is a no-op
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE event_type='ORDER_PAYMENT'", Integer.class));
        var view = earnings.earnings(sellerUser, shopId).balances().getFirst();
        assertEquals(4500, view.paidOut().amountMinor());
        var report = sellerReports.money(sellerUser, shopId, 7, "UTC");
        assertEquals(4500, report.paidOut().getFirst().sales().total());
        assertEquals(4500, report.earned().getFirst().sales().total());
        assertEquals(0, view.pending().amountMinor());
    }

    @Test
    void sellerCancelBeforeReleaseRefundsFromHeldEarningsAndNeverPays() {
        tenPercentCommission();
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        sellerOrders.cancel(sellerUser, shopId, so, "out of stock");

        lifecycle.releaseDueEarnings();
        lifecycle.processPendingTransfers();
        assertEquals(0, provider.transferCalls.get());
        assertEquals(1, provider.refundCalls.get());
        assertEquals(4500L, provider.refundAmountByKey.get("refund-so-cancel:" + so));
        assertEquals(0, balance("SELLER.PENDING"));
        assertEquals(0, balance("PLATFORM.COMMISSION_REVENUE"));
        assertEquals(0, balance("PLATFORM.CASH"));
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT refund_status FROM seller_orders WHERE id=?",
                String.class, so));
    }

    @Test
    void refundAfterTransferReversesOnlyTheSellerShare() {
        tenPercentCommission();
        UUID orderId = placeOrder(1); // gross 4500, commission 450, net 4050
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        sellerOrders.cancel(sellerUser, shopId, so, null);

        assertEquals(4050L, provider.reversalAmountByKey.get("reversal-so-cancel:" + so));
        assertEquals("REVERSED", jdbc.queryForObject("SELECT status FROM seller_transfers WHERE seller_order_id=?",
                String.class, so));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("PLATFORM.COMMISSION_REVENUE"));
        assertEquals(0, balance("PLATFORM.CASH"));
        assertEquals(0, balance("PLATFORM.CLEARING"));
    }

    @Test
    void refundOfReservedUnsentTransferReducesItAndReleasesTheReservation() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so); // transfer queued + reserved, not yet sent
        lifecycle.refundSellerOrder(so, 1000, "GOODWILL", null, "goodwill:reserved");
        assertEquals(3500, (long) jdbc.queryForObject("SELECT transfer_amount_minor FROM seller_transfers", Long.class));
        assertEquals(3500, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        lifecycle.processPendingTransfers();
        assertEquals(3500L, provider.transferAmountByKey.values().iterator().next());
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("PLATFORM.CASH"));
    }

    @Test
    void refundsAreIdempotentPerLogicalKey() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        UUID first = lifecycle.refundSellerOrder(so, 1000, "GOODWILL", null, "goodwill:1");
        UUID second = lifecycle.refundSellerOrder(so, 1000, "GOODWILL", null, "goodwill:1");
        assertEquals(first, second);
        assertEquals(1, provider.refundCalls.get());
        assertEquals(1000, (long) jdbc.queryForObject("SELECT refunded_amount_minor FROM seller_orders WHERE id=?",
                Long.class, so));
        assertEquals("PARTIALLY_REFUNDED", jdbc.queryForObject("SELECT status FROM marketplace_payments WHERE order_id=?",
                String.class, orderId));
        assertEquals(3500, balance("SELLER.PENDING"));
    }

    @Test
    void paymentSettlingAfterBuyerCancelIsRefundedNotFulfilled() {
        UUID orderId = placeOrder(1);
        String checkoutId = checkoutId(orderId);
        orders.cancelOrder(buyerUser, orderId);
        assertEquals(List.of(checkoutId), provider.expiredCheckouts);

        provider.markPaid(checkoutId);
        provider.registerEvent("evt_late", "checkout.session.completed", null, Map.of("id", checkoutId));
        payments.handleWebhook("evt_late", "valid");

        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT status FROM marketplace_payments WHERE order_id=?",
                String.class, orderId));
        assertEquals(4500L, provider.refundAmountByKey.get("refund-late-payment:"
                + jdbc.queryForObject("SELECT id FROM marketplace_payments WHERE order_id=?", UUID.class, orderId)));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
        assertEquals(5, onHand());
        assertEquals(0, balance("PLATFORM.CASH"));
        assertEquals(0, balance("SELLER.PENDING"));
    }

    @Test
    void theHostedCheckoutIsCreatedAfterTheOrderCommitsNotWhileItHoldsLocks() {
        UUID orderId = placeOrder(1);
        assertEquals(List.of(false), provider.checkoutCreatedInTransaction);
        assertEquals(List.of("checkout-" + orderId), provider.checkoutKeys);
        assertNotNull(checkoutId(orderId));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM marketplace_payment_transactions t JOIN "
                + "marketplace_payments mp ON mp.id=t.payment_id WHERE mp.order_id=? AND t.transaction_type='AUTHORIZATION'",
                Integer.class, orderId));
    }

    @Test
    void aFailedCheckoutCreationKeepsTheOrderAndPlacingAgainOpensTheCheckout() {
        CheckoutQuote quote = quote(2);
        String option = quote.paymentMethods().getFirst().optionKey();
        provider.checkoutCreateFailures.set(1);
        assertThrows(IllegalStateException.class, () -> checkout.place(buyerUser, quote.checkoutSessionId(), option));
        UUID orderId = jdbc.queryForObject("SELECT id FROM orders WHERE checkout_session_id=?", UUID.class,
                quote.checkoutSessionId());
        assertEquals("PAYMENT_PENDING", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        assertNull(checkoutId(orderId));
        assertEquals(2, jdbc.queryForObject("SELECT COALESCE(sum(quantity),0)::int FROM inventory_reservations "
                + "WHERE checkout_session_id=? AND status='ACTIVE'", Integer.class, quote.checkoutSessionId()));

        var placed = checkout.place(buyerUser, quote.checkoutSessionId(), option);
        assertEquals(orderId, placed.orderId());
        assertNotNull(placed.paymentUrl());
        assertEquals(List.of("checkout-" + orderId, "checkout-" + orderId + "-2"), provider.checkoutKeys);
        pay(orderId);
        assertEquals("PLACED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
    }

    @Test
    void anOrderWhoseCheckoutWasNeverCreatedFailsWhenItsHoldLapses() {
        CheckoutQuote quote = quote(2);
        provider.checkoutCreateFailures.set(1);
        assertThrows(IllegalStateException.class, () -> checkout.place(buyerUser, quote.checkoutSessionId(),
                quote.paymentMethods().getFirst().optionKey()));
        UUID orderId = jdbc.queryForObject("SELECT id FROM orders WHERE checkout_session_id=?", UUID.class,
                quote.checkoutSessionId());
        jdbc.update("UPDATE inventory_reservations SET expires_at=now()-interval '1 minute',"
                + "created_at=now()-interval '2 hours'");
        lifecycle.expireStaleSessions();
        assertEquals("PAYMENT_FAILED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        assertEquals("CHECKOUT_NOT_CREATED", jdbc.queryForObject(
                "SELECT failure_code FROM marketplace_payments WHERE order_id=?", String.class, orderId));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM inventory_reservations WHERE checkout_session_id=? "
                + "AND status='ACTIVE'", Integer.class, quote.checkoutSessionId()));
    }

    @Test
    void theProvidersProcessingFeeIsBookedOnceAsAPlatformExpense() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        String charge = "ch_" + checkoutId(orderId);
        long cashAfterPayment = balance("PLATFORM.CASH");

        // Not booked by the provider yet: nothing recorded, asked again later.
        assertEquals(0, lifecycle.recordProcessingFees());
        provider.processingFees.put(charge, new PaymentProvider.ProcessingFee("txn_1", 160, "USD", null));
        assertEquals(1, lifecycle.recordProcessingFees());
        assertEquals(0, lifecycle.recordProcessingFees());
        assertEquals(160, -balance("PLATFORM.PROVIDER_FEES"));
        assertEquals(cashAfterPayment - 160, balance("PLATFORM.CASH"));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM marketplace_payment_transactions t JOIN "
                + "marketplace_payments mp ON mp.id=t.payment_id WHERE mp.order_id=? "
                + "AND t.transaction_type='PROCESSING_FEE'", Integer.class, orderId));
        // The seller's money is untouched: the platform bears processing fees.
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_entries "
                + "WHERE entity_type='SELLER' AND ledger_transaction_id IN (SELECT id FROM marketplace_ledger_transactions "
                + "WHERE event_type='PROVIDER_FEE')", Integer.class));
    }

    @Test
    void aProcessingFeeInAnotherCurrencyIsKeptButNotPostedToTheLedger() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        provider.processingFees.put("ch_" + checkoutId(orderId),
                new PaymentProvider.ProcessingFee("txn_2", 130, "GBP", new BigDecimal("0.79")));
        assertEquals(1, lifecycle.recordProcessingFees());
        assertEquals(0, balance("PLATFORM.PROVIDER_FEES"));
        assertEquals("GBP", jdbc.queryForObject("SELECT currency_code FROM marketplace_payment_transactions "
                + "WHERE transaction_type='PROCESSING_FEE'", String.class));
        assertEquals("0.79", jdbc.queryForObject("SELECT metadata->>'exchangeRate' FROM marketplace_payment_transactions "
                + "WHERE transaction_type='PROCESSING_FEE'", String.class));
    }

    @Test
    void paymentAfterReservationExpiredStillDecrementsStock() {
        UUID orderId = placeOrder(2);
        jdbc.update("UPDATE inventory_reservations SET expires_at=now()-interval '1 minute',"
                + "created_at=now()-interval '2 hours'");
        lifecycle.expireStaleSessions(); // provider still OPEN: hold lapses, order stays pending
        assertEquals("PAYMENT_PENDING", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));

        pay(orderId);
        assertEquals("PLACED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        assertEquals(3, onHand());
    }

    @Test
    void paymentAfterStockSoldOutRefundsThatSellerOrderAndNeverPays() {
        UUID orderId = placeOrder(2);
        jdbc.update("UPDATE inventory_items SET quantity_on_hand=1 WHERE variant_id=?", variantId);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, so));
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT refund_status FROM seller_orders WHERE id=?",
                String.class, so));
        assertEquals(1, onHand());
        lifecycle.releaseDueEarnings();
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
        assertEquals(0, balance("SELLER.PENDING"));
        assertEquals(0, balance("PLATFORM.CASH"));
    }

    @Test
    void failedWebhookIsReprocessedOnRedeliveryThenAcknowledged() {
        UUID orderId = placeOrder(1);
        String checkoutId = checkoutId(orderId);
        provider.markPaid(checkoutId);
        provider.checkoutLookupFailures.set(1);
        provider.registerEvent("evt_retry", "checkout.session.completed", null, Map.of("id", checkoutId));

        assertThrows(IllegalStateException.class, () -> payments.handleWebhook("evt_retry", "valid"));
        assertEquals("RETRY", jdbc.queryForObject("SELECT processing_status FROM marketplace_webhook_events "
                + "WHERE external_event_id='evt_retry'", String.class));

        payments.handleWebhook("evt_retry", "valid");
        assertEquals("PLACED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        payments.handleWebhook("evt_retry", "valid");
        assertEquals(2, (int) jdbc.queryForObject("SELECT attempt_count FROM marketplace_webhook_events "
                + "WHERE external_event_id='evt_retry'", Integer.class));
    }

    @Test
    void payoutWebhookMatchesTheConnectedAccountNotTheBankDestination() {
        provider.registerEvent("evt_payout", "payout.paid", "acct_seller", Map.of("id", "po_1", "amount", 4000,
                "currency", "usd", "destination", "ba_bank_account"));
        payments.handleWebhook("evt_payout", "valid");
        assertEquals("PAID", jdbc.queryForObject("SELECT status FROM seller_payout_records WHERE provider_payout_id='po_1'",
                String.class));
    }

    @Test
    void uncertainTransferIsRetriedWithTheSameKeyAndPostedOnce() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        lifecycle.releaseSellerOrder(sellerOrder(orderId));
        provider.transferTimeouts.set(1);
        lifecycle.processPendingTransfers();
        assertEquals("PROVIDER_UNCERTAIN", jdbc.queryForObject("SELECT failure_code FROM seller_transfers", String.class));
        assertEquals(4500, balance("SELLER.RESERVED")); // uncertain: reservation kept

        lifecycle.processPendingTransfers();
        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT status FROM seller_transfers", String.class));
        assertEquals(1, provider.transfersByKey.size());
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE event_type='SELLER_TRANSFER'", Integer.class));
        assertEquals(0, balance("SELLER.RESERVED"));
    }

    // ------------------------------------------------------------------ transfers whose outcome is unknown

    /** Everything the provider transferred to the seller, over all idempotency keys. */
    private long providerTransferred() {
        return provider.transferAmountByKey.values().stream().mapToLong(Long::longValue).sum();
    }

    /** Everything the ledger says was transferred to the seller (SELLER_TRANSFER, out of PLATFORM.CASH). */
    private long postedTransfers() {
        return jdbc.queryForObject("SELECT COALESCE(sum(e.amount_minor),0) FROM marketplace_ledger_entries e "
                + "JOIN marketplace_ledger_transactions t ON t.id=e.ledger_transaction_id WHERE t.event_type="
                + "'SELLER_TRANSFER' AND e.ledger_account_code='PLATFORM.CASH'", Long.class);
    }

    private String transferColumn(String column) {
        return jdbc.queryForObject("SELECT " + column + "::text FROM seller_transfers", String.class);
    }

    /** Releases a 4500 order and attempts its transfer; the provider executes it but the answer is lost. */
    private UUID transferWithUnknownOutcome(UUID so) {
        lifecycle.releaseSellerOrder(so);
        provider.transferTimeouts.set(1);
        lifecycle.processPendingTransfers();
        assertEquals("PROVIDER_UNCERTAIN", transferColumn("failure_code"));
        assertEquals(Map.of("transfer-" + transferColumn("id"), 4500L), provider.transferAmountByKey);
        return UUID.fromString(transferColumn("id"));
    }

    /** An admin re-queue that may be refused; returns the refusal code (null when it was re-queued). */
    private String tryRequeue(UUID admin, UUID transferId) {
        try {
            finance.requeueTransfer(admin, transferId);
            return null;
        } catch (ResponseStatusException e) {
            return e.getReason();
        }
    }

    @Test
    void aRefundWhileATransferOutcomeIsUnknownNeverLeadsToASecondPayout() {
        UUID orderId = placeOrder(1); // 4500, no commission: the seller's net is 4500
        pay(orderId);
        UUID so = sellerOrder(orderId);
        UUID transferId = transferWithUnknownOutcome(so);
        UUID admin = admin();

        lifecycle.refundSellerOrder(so, 1000, "GOODWILL", null, "goodwill:unknown-transfer");
        lifecycle.processPendingTransfers();
        tryRequeue(admin, transferId);
        lifecycle.processPendingTransfers();
        tryRequeue(admin, transferId);
        lifecycle.processPendingTransfers();

        assertEquals(4500, providerTransferred(), "the seller is paid once: " + provider.transferAmountByKey);
        assertEquals(providerTransferred(), postedTransfers(), "the ledger records what the provider did");
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(-1000, balance("SELLER.PAYABLE"), "the refund's seller share is owed by the seller");
    }

    @Test
    void aTransferThatMayHaveBeenSentIsNeverReAmountedByARefundAndIsResolvedUnderItsKey() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        UUID transferId = transferWithUnknownOutcome(so);

        UUID refundId = lifecycle.refundSellerOrder(so, 1000, "GOODWILL", null, "goodwill:unknown-transfer");
        // The provider may already hold the transfer: its amount and reservation are left alone, and the
        // seller share is taken from the available balance (a receivable) instead.
        assertEquals("4500", transferColumn("transfer_amount_minor"));
        assertEquals("0", transferColumn("adjustment_amount_minor"));
        assertEquals("FAILED", transferColumn("status"));
        assertEquals(4500, balance("SELLER.RESERVED"));
        assertEquals(-1000, balance("SELLER.PAYABLE"));
        assertEquals("FAILED", jdbc.queryForObject("SELECT transfer_reversal_status FROM marketplace_refunds WHERE id=?",
                String.class, refundId), "listed for admins: the seller share was not taken from the transfer");
        UUID admin = admin();
        assertEquals("TRANSFER_NOT_REQUEUEABLE", tryRequeue(admin, transferId));

        // The retry resends the very same request under the same key; the provider answers with the transfer
        // it already made.
        lifecycle.processPendingTransfers();
        assertEquals("SUCCEEDED", transferColumn("status"));
        assertEquals("tr_transfer-" + transferId, transferColumn("provider_transfer_id"));
        assertEquals(Map.of("transfer-" + transferId, 4500L), provider.transferAmountByKey);
        assertEquals(4500, postedTransfers());
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(-1000, balance("SELLER.PAYABLE"));
        assertEquals(1, ((List<?>) finance.failures(admin).get("sellerReceivables")).size());
    }

    @Test
    void aFullRefundWhileATransferOutcomeIsUnknownNeverCancelsItBehindTheProvidersBack() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        UUID transferId = transferWithUnknownOutcome(so);

        lifecycle.refundSellerOrder(so, 4500, "GOODWILL", null, "goodwill:unknown-transfer-full");
        assertEquals("FAILED", transferColumn("status"));
        assertEquals(4500, balance("SELLER.RESERVED"));
        lifecycle.processPendingTransfers();

        // Cancelling it locally would release money the provider already paid out; it is resolved instead.
        assertEquals("SUCCEEDED", transferColumn("status"));
        assertEquals(Map.of("transfer-" + transferId, 4500L), provider.transferAmountByKey);
        assertEquals(4500, postedTransfers());
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(-4500, balance("SELLER.PAYABLE"), "the seller owes the refunded order back");
    }

    /** A chargeback on the order's payment, held from the sellers (as the dispute webhook does). */
    private UUID heldChargeback(UUID orderId, long amount) {
        UUID dispute = jdbc.queryForObject("INSERT INTO marketplace_disputes(payment_id,provider_dispute_id,dispute_type,"
                + "amount_minor,currency_code,status) SELECT id,?,'CHARGEBACK',?,'USD','OPEN' FROM marketplace_payments "
                + "WHERE order_id=? RETURNING id", UUID.class, "dp_" + UUID.randomUUID(), amount, orderId);
        lifecycle.holdForChargeback(dispute);
        return dispute;
    }

    private void lostChargeback(UUID dispute) {
        jdbc.update("UPDATE marketplace_disputes SET status='LOST',resolved_at=now() WHERE id=?", dispute);
        lifecycle.settleChargeback(dispute, false);
    }

    @Test
    void aChargebackLostWhileATransferOutcomeIsUnknownLeavesTheTransferToItsKey() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        UUID transferId = transferWithUnknownOutcome(so);

        UUID dispute = heldChargeback(orderId, 4500);
        assertEquals(-4500, balance("SELLER.PAYABLE"));
        lostChargeback(dispute);
        assertEquals("4500", transferColumn("transfer_amount_minor"));
        assertEquals("FAILED", transferColumn("status"));
        assertEquals(4500, balance("SELLER.RESERVED"));
        assertEquals("FAILED", jdbc.queryForObject("SELECT transfer_reversal_status FROM "
                + "marketplace_chargeback_allocations", String.class));

        lifecycle.processPendingTransfers();
        assertEquals("SUCCEEDED", transferColumn("status"));
        assertEquals(Map.of("transfer-" + transferId, 4500L), provider.transferAmountByKey);
        assertEquals(4500, postedTransfers());
        assertEquals(-4500, balance("SELLER.PAYABLE"), "the lost chargeback is the seller's receivable");
    }

    @Test
    void aTransferKeyRefusedForOtherParametersStaysUncertainAndIsNeverRequeuedUnderANewKey() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        UUID transferId = transferWithUnknownOutcome(so);
        // A row whose amount changed after its attempt (as refunds did before they left attempted transfers
        // alone): the provider refuses the key for other parameters (idempotency_error).
        jdbc.update("UPDATE seller_transfers SET transfer_amount_minor=3500,adjustment_amount_minor=1000 WHERE id=?",
                transferId);
        lifecycle.processPendingTransfers();
        assertEquals("FAILED", transferColumn("status"));
        assertEquals("PROVIDER_UNCERTAIN", transferColumn("failure_code"));
        assertEquals("true", transferColumn("ledger_reserved"));
        assertEquals(4500, balance("SELLER.RESERVED"), "the reservation is kept: the money may be gone");

        UUID admin = admin();
        assertEquals("TRANSFER_NOT_REQUEUEABLE", tryRequeue(admin, transferId));
        lifecycle.processPendingTransfers();
        assertEquals(4500, providerTransferred(), "never paid again: " + provider.transferAmountByKey);
        assertEquals("0", transferColumn("idempotency_generation"));
    }

    @Test
    void aDefinitelyRejectedTransferIsRequeuedOnceUnderANewKeyGeneration() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        lifecycle.releaseSellerOrder(sellerOrder(orderId));
        UUID transferId = UUID.fromString(transferColumn("id"));
        provider.transferRejections.set(1);
        lifecycle.processPendingTransfers();
        assertEquals("account_invalid", transferColumn("failure_code"));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(4500, balance("SELLER.PAYABLE"));

        UUID admin = admin();
        assertEquals(null, tryRequeue(admin, transferId));
        assertEquals("TRANSFER_NOT_REQUEUEABLE", tryRequeue(admin, transferId), "only a failed transfer is re-queued");
        assertEquals(4500, balance("SELLER.RESERVED"));
        lifecycle.processPendingTransfers();
        assertEquals("SUCCEEDED", transferColumn("status"));
        assertEquals(Map.of("transfer-" + transferId + "-g1", 4500L), provider.transferAmountByKey);
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
    }

    @Test
    void disputeIsBookedAgainstThePlatformAndReversedWhenWon() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        String charge = jdbc.queryForObject("SELECT provider_charge_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId);
        provider.registerEvent("evt_dp", "charge.dispute.created", null, Map.of("id", "dp_1", "charge", charge,
                "amount", 4500, "currency", "usd"));
        payments.handleWebhook("evt_dp", "valid");
        assertEquals(4500, balance("PLATFORM.DISPUTE_LOSSES"));
        provider.registerEvent("evt_dp_won", "charge.dispute.closed", null, Map.of("id", "dp_1", "status", "won"));
        payments.handleWebhook("evt_dp_won", "valid");
        assertEquals(0, balance("PLATFORM.DISPUTE_LOSSES"));
        assertEquals("WON", jdbc.queryForObject("SELECT status FROM marketplace_disputes", String.class));
    }

    @Test
    void chargebackDuringTheHoldKeepsSellerEarningsHeld() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        String charge = jdbc.queryForObject("SELECT provider_charge_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId);
        provider.registerEvent("evt_hold", "charge.dispute.created", null, Map.of("id", "dp_hold", "charge", charge,
                "amount", 4500, "currency", "usd"));
        payments.handleWebhook("evt_hold", "valid");
        payments.handleWebhook("evt_hold", "valid"); // redelivery holds nothing twice
        assertEquals(0, balance("SELLER.PENDING")); // the seller's share is held
        assertEquals(4500, balance(CHARGEBACK_RECOVERY));

        deliveredDaysAgo(so, 8); // past the 7-day hold
        assertEquals(0, lifecycle.releaseDueEarnings());

        provider.registerEvent("evt_hold_won", "charge.dispute.closed", null, Map.of("id", "dp_hold", "status", "won"));
        payments.handleWebhook("evt_hold_won", "valid");
        assertEquals(4500, balance("SELLER.PENDING")); // returned
        assertEquals(0, balance(CHARGEBACK_RECOVERY));
        assertEquals("RETURNED", jdbc.queryForObject("SELECT status FROM marketplace_chargeback_allocations",
                String.class));
        assertEquals(1, lifecycle.releaseDueEarnings());
        assertEquals(4500, balance("SELLER.RESERVED"));
    }

    // ------------------------------------------------------------------ chargebacks: the seller is liable

    private static final String CHARGEBACK_RECOVERY = "PLATFORM.CHARGEBACK_RECOVERY";

    private void openChargeback(UUID orderId, String disputeId, long amount) {
        String charge = jdbc.queryForObject("SELECT provider_charge_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId);
        provider.registerEvent("evt_open_" + disputeId, "charge.dispute.created", null, Map.of("id", disputeId,
                "charge", charge, "amount", amount, "currency", "usd"));
        payments.handleWebhook("evt_open_" + disputeId, "valid");
    }

    private void closeChargeback(String disputeId, String status) {
        provider.registerEvent("evt_close_" + disputeId, "charge.dispute.closed", null, Map.of("id", disputeId,
                "status", status));
        payments.handleWebhook("evt_close_" + disputeId, "valid");
    }

    private UUID allocation() {
        return jdbc.queryForObject("SELECT id FROM marketplace_chargeback_allocations", UUID.class);
    }

    @Test
    void lostChargebackAfterTransferReversesTheSellerShare() {
        tenPercentCommission();
        UUID orderId = placeOrder(1); // gross 4500, commission 450, net 4050
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        assertEquals(1, provider.transferCalls.get());

        openChargeback(orderId, "dp_lost", 4500);
        assertEquals(-4050, balance("SELLER.PAYABLE")); // held from the available balance
        assertEquals(4050, balance(CHARGEBACK_RECOVERY));

        closeChargeback("dp_lost", "lost");
        closeChargeback("dp_lost", "lost"); // redelivery is a no-op
        UUID allocation = allocation();
        assertEquals(4050L, provider.reversalAmountByKey.get("reversal-chargeback-" + allocation));
        assertEquals(1, provider.reversalAmountByKey.size());
        assertEquals("REVERSED", jdbc.queryForObject("SELECT status FROM seller_transfers", String.class));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals("CHARGED", jdbc.queryForObject("SELECT status FROM marketplace_chargeback_allocations",
                String.class));
        // The platform bears only its commission share.
        assertEquals(4500 - 4050, balance("PLATFORM.DISPUTE_LOSSES") - balance(CHARGEBACK_RECOVERY));
        assertEquals("LOST", jdbc.queryForObject("SELECT status FROM marketplace_disputes", String.class));
    }

    @Test
    void chargebackHoldPausesAnUnsentTransferAndALossCancelsIt() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so); // transfer queued, not yet sent
        openChargeback(orderId, "dp_paused", 4500);

        lifecycle.processPendingTransfers();
        assertEquals(0, provider.transferCalls.get());

        closeChargeback("dp_paused", "lost");
        lifecycle.processPendingTransfers();
        assertEquals(0, provider.transferCalls.get());
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM seller_transfers", String.class));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
    }

    @Test
    void wonChargebackLetsAPausedTransferGoOut() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        lifecycle.releaseSellerOrder(sellerOrder(orderId));
        openChargeback(orderId, "dp_won", 4500);
        lifecycle.processPendingTransfers();
        assertEquals(0, provider.transferCalls.get());

        closeChargeback("dp_won", "won");
        lifecycle.processPendingTransfers();
        assertEquals(1, provider.transferCalls.get());
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance(CHARGEBACK_RECOVERY));
        assertEquals(0, balance("PLATFORM.DISPUTE_LOSSES"));
    }

    @Test
    void chargebackLostDuringTheHoldIsNeverPaidOut() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        openChargeback(orderId, "dp_held", 4500);
        closeChargeback("dp_held", "lost");

        deliveredDaysAgo(so, 8);
        assertEquals(1, lifecycle.releaseDueEarnings());
        lifecycle.processPendingTransfers();
        assertEquals(0, provider.transferCalls.get());
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
        assertEquals(0, balance("SELLER.PENDING"));
        assertEquals(0, balance("SELLER.PAYABLE"));
    }

    @Test
    void failedChargebackRecoveryIsAReceivableNettedFromTheNextPayout() {
        UUID first = placeOrder(1);
        pay(first);
        lifecycle.releaseSellerOrder(sellerOrder(first));
        lifecycle.processPendingTransfers();
        openChargeback(first, "dp_recv", 4500);
        provider.reversalFailures.set(1);
        closeChargeback("dp_recv", "lost");
        assertEquals("FAILED", jdbc.queryForObject("SELECT transfer_reversal_status FROM "
                + "marketplace_chargeback_allocations", String.class));
        assertEquals(-4500, balance("SELLER.PAYABLE"));
        UUID admin = admin();
        assertEquals(1, ((List<?>) finance.failures(admin).get("failedChargebackRecoveries")).size());

        // The next order's earnings clear the debt before anything is transferred.
        UUID second = placeOrder(1);
        pay(second);
        UUID so2 = sellerOrder(second);
        lifecycle.releaseSellerOrder(so2);
        lifecycle.processPendingTransfers();
        assertEquals(1, provider.transferCalls.get()); // only the first order's transfer ever went out
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers WHERE seller_order_id=?",
                Integer.class, so2));
    }

    // ------------------------------------------------------------------ chargebacks: a failed step is redone

    /**
     * A crash at one step of a webhook handler (deploy, dropped connection, lock timeout), injected
     * as a trigger that fails the matching writes until {@link #stopFailing} drops it.
     */
    private void failWrites(String table, String operation, String when) {
        jdbc.execute("CREATE OR REPLACE FUNCTION test_injected_failure() RETURNS trigger LANGUAGE plpgsql AS "
                + "$$ BEGIN RAISE EXCEPTION 'injected failure'; END $$");
        jdbc.execute("CREATE TRIGGER test_injected_failure BEFORE " + operation + " ON " + table + " FOR EACH ROW "
                + (when == null ? "" : "WHEN (" + when + ") ") + "EXECUTE FUNCTION test_injected_failure()");
    }

    private void stopFailing(String table) {
        jdbc.execute("DROP TRIGGER IF EXISTS test_injected_failure ON " + table);
    }

    private int ledgerCount(String eventType) {
        return jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions WHERE event_type=?",
                Integer.class, eventType);
    }

    private String webhookStatus(String eventId) {
        return jdbc.queryForObject("SELECT processing_status FROM marketplace_webhook_events WHERE external_event_id=?",
                String.class, eventId);
    }

    @Test
    void aChargebackWhoseHoldFailedIsHeldWhenTheEventIsRedelivered() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        failWrites("marketplace_chargeback_allocations", "INSERT", null);
        try {
            assertThrows(DataAccessException.class, () -> openChargeback(orderId, "dp_hold_crash", 4500));
        } finally {
            stopFailing("marketplace_chargeback_allocations");
        }
        assertEquals("RETRY", webhookStatus("evt_open_dp_hold_crash"));

        payments.handleWebhook("evt_open_dp_hold_crash", "valid"); // the provider redelivers
        assertEquals("PROCESSED", webhookStatus("evt_open_dp_hold_crash"));
        assertEquals("HELD", jdbc.queryForObject("SELECT status FROM marketplace_chargeback_allocations", String.class));
        assertEquals(1, ledgerCount("DISPUTE_OPENED"));
        assertEquals(1, ledgerCount("CHARGEBACK_HOLD"));
        assertEquals(4500, balance("PLATFORM.DISPUTE_LOSSES"));
        assertEquals(4500, balance(CHARGEBACK_RECOVERY));
        assertEquals(0, balance("SELLER.PENDING")); // the seller's share is held
    }

    @Test
    void aChargebackWhoseOpeningEntryFailedIsBookedAndHeldWhenTheEventIsRedelivered() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        failWrites("marketplace_ledger_transactions", "INSERT", "NEW.event_type = 'DISPUTE_OPENED'");
        try {
            assertThrows(DataAccessException.class, () -> openChargeback(orderId, "dp_open_crash", 4500));
        } finally {
            stopFailing("marketplace_ledger_transactions");
        }

        payments.handleWebhook("evt_open_dp_open_crash", "valid");
        assertEquals(1, ledgerCount("DISPUTE_OPENED"));
        assertEquals(1, ledgerCount("CHARGEBACK_HOLD"));
        assertEquals(4500, balance("PLATFORM.DISPUTE_LOSSES"));
        assertEquals(4500, balance(CHARGEBACK_RECOVERY));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_disputes", Integer.class));
    }

    @Test
    void aChargebackWhoseSettlementFailedIsSettledWhenTheEventIsRedeliveredAndThePausedTransferGoesOut() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        lifecycle.releaseSellerOrder(sellerOrder(orderId)); // transfer queued, not yet sent
        openChargeback(orderId, "dp_settle_crash", 4500);
        failWrites("marketplace_chargeback_allocations", "UPDATE", null);
        try {
            assertThrows(DataAccessException.class, () -> closeChargeback("dp_settle_crash", "won"));
        } finally {
            stopFailing("marketplace_chargeback_allocations");
        }
        assertEquals("RETRY", webhookStatus("evt_close_dp_settle_crash"));

        payments.handleWebhook("evt_close_dp_settle_crash", "valid");
        assertEquals("WON", jdbc.queryForObject("SELECT status FROM marketplace_disputes", String.class));
        assertEquals("RETURNED", jdbc.queryForObject("SELECT status FROM marketplace_chargeback_allocations",
                String.class));
        assertEquals(1, ledgerCount("CHARGEBACK_HOLD_RETURNED"));
        assertEquals(1, ledgerCount("DISPUTE_WON"));
        assertEquals(0, balance(CHARGEBACK_RECOVERY));
        assertEquals(0, balance("PLATFORM.DISPUTE_LOSSES"));
        lifecycle.processPendingTransfers(); // no longer waits on a hold that is never settled
        assertEquals(1, provider.transferCalls.get());
        assertEquals(0, balance("SELLER.RESERVED"));
    }

    @Test
    void aWonChargebackWhoseLedgerEntryFailedIsBookedWhenTheEventIsRedelivered() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        openChargeback(orderId, "dp_won_crash", 4500);
        failWrites("marketplace_ledger_transactions", "INSERT", "NEW.event_type = 'DISPUTE_WON'");
        try {
            assertThrows(DataAccessException.class, () -> closeChargeback("dp_won_crash", "won"));
        } finally {
            stopFailing("marketplace_ledger_transactions");
        }

        payments.handleWebhook("evt_close_dp_won_crash", "valid");
        assertEquals(1, ledgerCount("DISPUTE_WON"));
        assertEquals(1, ledgerCount("CHARGEBACK_HOLD_RETURNED")); // the hold is returned once
        assertEquals(0, balance("PLATFORM.DISPUTE_LOSSES"));
        assertEquals(0, balance(CHARGEBACK_RECOVERY));
        assertEquals(4500, balance("SELLER.PENDING"));
    }

    @Test
    void aDisputeLeftHalfDoneByAnEarlierAttemptIsCompletedByTheRetriedEvents() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID paymentId = jdbc.queryForObject("SELECT id FROM marketplace_payments WHERE order_id=?", UUID.class, orderId);
        // What a failed non-atomic attempt committed: the dispute row, but neither its entry nor the hold.
        jdbc.update("INSERT INTO marketplace_disputes(payment_id,provider_dispute_id,dispute_type,amount_minor,"
                + "currency_code,status) VALUES(?,'dp_half','CHARGEBACK',4500,'USD','OPEN')", paymentId);
        openChargeback(orderId, "dp_half", 4500);
        assertEquals(1, ledgerCount("DISPUTE_OPENED"));
        assertEquals("HELD", jdbc.queryForObject("SELECT status FROM marketplace_chargeback_allocations", String.class));
        assertEquals(4500, balance(CHARGEBACK_RECOVERY));

        // Then the outcome committed, but neither the settlement nor DISPUTE_WON.
        jdbc.update("UPDATE marketplace_disputes SET status='WON',resolved_at=now() WHERE provider_dispute_id='dp_half'");
        closeChargeback("dp_half", "won");
        assertEquals("RETURNED", jdbc.queryForObject("SELECT status FROM marketplace_chargeback_allocations",
                String.class));
        assertEquals(1, ledgerCount("DISPUTE_WON"));
        assertEquals(0, balance("PLATFORM.DISPUTE_LOSSES"));
        assertEquals(0, balance(CHARGEBACK_RECOVERY));
        assertEquals(4500, balance("SELLER.PENDING"));
    }

    @Test
    void aChargebackClosedBeforeItsOpeningEventIsHeldAndChargedOnce() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        String charge = jdbc.queryForObject("SELECT provider_charge_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId);
        // Providers do not promise order: the closed event (which carries the whole dispute) comes first.
        provider.registerEvent("evt_early_close", "charge.dispute.closed", null, Map.of("id", "dp_early",
                "charge", charge, "amount", 4500, "currency", "usd", "status", "lost"));
        payments.handleWebhook("evt_early_close", "valid");
        openChargeback(orderId, "dp_early", 4500);

        assertEquals("LOST", jdbc.queryForObject("SELECT status FROM marketplace_disputes", String.class));
        assertEquals("CHARGED", jdbc.queryForObject("SELECT status FROM marketplace_chargeback_allocations",
                String.class));
        assertEquals(1, ledgerCount("DISPUTE_OPENED"));
        assertEquals(1, ledgerCount("CHARGEBACK_HOLD"));
        assertEquals(0, ledgerCount("DISPUTE_WON"));
        assertEquals(4500, balance("PLATFORM.DISPUTE_LOSSES"));
        assertEquals(0, balance("SELLER.PENDING")); // charged, never paid out
    }

    @Test
    void aLedgerPostRacingTheSameKeyReturnsTheOriginalAndLeavesTheCallersTransactionUsable() throws Exception {
        UUID orderId = placeOrder(1);
        LedgerService ledger = ctx.getBean(LedgerService.class);
        List<LedgerService.Entry> lines = List.of(
                new LedgerService.Entry("PLATFORM.DISPUTE_FEES", "PLATFORM", null, "DEBIT", 100),
                new LedgerService.Entry("PLATFORM.CASH", "PLATFORM", null, "CREDIT", 100));
        TransactionTemplate tx = new TransactionTemplate(transactionManager);

        // Twice in one transaction: the second post returns the first.
        String sequential = "test-ledger-sequential-" + UUID.randomUUID();
        tx.executeWithoutResult(s -> assertEquals(
                ledger.post("DISPUTE_FEE", sequential, orderId, null, null, "USD", "fee", lines),
                ledger.post("DISPUTE_FEE", sequential, orderId, null, null, "USD", "fee", lines)));

        // Concurrently: the second insert waits on the first transaction's uncommitted key.
        String key = "test-ledger-race-" + UUID.randomUUID();
        var firstPosted = new java.util.concurrent.CountDownLatch(1);
        var releaseFirst = new java.util.concurrent.CountDownLatch(1);
        var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            var first = pool.submit(() -> tx.execute(s -> {
                UUID id = ledger.post("DISPUTE_FEE", key, orderId, null, null, "USD", "fee", lines);
                firstPosted.countDown();
                try {
                    assertTrue(releaseFirst.await(30, java.util.concurrent.TimeUnit.SECONDS));
                } catch (InterruptedException e) {
                    throw new IllegalStateException(e);
                }
                return id;
            }));
            assertTrue(firstPosted.await(30, java.util.concurrent.TimeUnit.SECONDS));
            var second = pool.submit(() -> tx.execute(s -> {
                UUID id = ledger.post("DISPUTE_FEE", key, orderId, null, null, "USD", "fee", lines);
                // The caller's transaction must still be usable after the duplicate.
                jdbc.update("UPDATE orders SET updated_at=now() WHERE id=?", orderId);
                return id;
            }));
            long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(30);
            while (jdbc.queryForObject("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() "
                    + "AND wait_event_type='Lock' AND query LIKE 'INSERT INTO marketplace_ledger_transactions%'",
                    Integer.class) == 0) {
                assertFalse(second.isDone(), "the second post should wait on the first transaction's key");
                assertTrue(System.nanoTime() < deadline, "the second post never waited on the first");
                Thread.sleep(20);
            }
            releaseFirst.countDown();
            UUID original = first.get(30, java.util.concurrent.TimeUnit.SECONDS);
            assertEquals(original, second.get(30, java.util.concurrent.TimeUnit.SECONDS));
        } finally {
            releaseFirst.countDown();
            pool.shutdownNow();
        }
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE idempotency_key=?", Integer.class, key));
        assertEquals(2, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_entries e "
                + "JOIN marketplace_ledger_transactions t ON t.id=e.ledger_transaction_id WHERE t.idempotency_key=?",
                Integer.class, key));
    }

    @Test
    void downstreamOperationsGoToTheProviderThatCollectedThePayment() {
        otherProvider.reset();
        otherProvider.enabled = true;
        try {
            UUID orderId = placeOrder(1); // routed to TESTPAY by the collection route
            pay(orderId);
            UUID so = sellerOrder(orderId);
            lifecycle.releaseSellerOrder(so);
            lifecycle.processPendingTransfers();
            sellerOrders.cancel(sellerUser, shopId, so, null); // refund + transfer reversal

            assertEquals(1, provider.transferCalls.get());
            assertEquals(1, provider.refundCalls.get());
            assertEquals(1, provider.reversalAmountByKey.size());
            assertEquals(0, otherProvider.transferCalls.get());
            assertEquals(0, otherProvider.refundCalls.get());
            assertTrue(otherProvider.reversalAmountByKey.isEmpty());

            // Webhooks are verified by the provider the endpoint names; with two live providers the
            // provider-less entry point refuses to guess.
            provider.registerEvent("evt_routed", "charge.refund.updated", null, Map.of("id", "re_unknown",
                    "status", "succeeded"));
            payments.handleWebhook(RecordingPaymentProvider.KEY, "evt_routed", "valid");
            assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_webhook_events "
                    + "WHERE provider_key=? AND external_event_id='evt_routed'", Integer.class,
                    RecordingPaymentProvider.KEY));
            assertThrows(ResponseStatusException.class, () -> payments.handleWebhook("evt_routed", "valid"));
        } finally {
            otherProvider.enabled = false;
        }
    }

    @Test
    void oneBuyerCannotHoardStockWithUnpaidOrders() {
        jdbc.update("UPDATE inventory_items SET quantity_on_hand=50 WHERE variant_id=?", variantId);
        placeOrder(1);
        placeOrder(1);
        placeOrder(1);
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> placeOrder(1));
        assertEquals("TOO_MANY_UNPAID_ORDERS", e.getReason());
    }

    @Test
    void anUncertainRefundIsBookedAndResentWithTheSameKey() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        provider.refundUncertain.set(1);
        sellerOrders.cancel(sellerUser, shopId, so, "out of stock");

        assertEquals("PENDING", jdbc.queryForObject("SELECT status FROM marketplace_refunds", String.class));
        assertNull(jdbc.queryForObject("SELECT provider_refund_id FROM marketplace_refunds", String.class));
        assertEquals("PROVIDER_UNCERTAIN", jdbc.queryForObject("SELECT failure_code FROM marketplace_refunds",
                String.class));
        assertEquals(0, balance("SELLER.PENDING")); // booked as in flight, never paid out

        assertEquals(1, lifecycle.retryUncertainRefunds());
        assertEquals(0, lifecycle.retryUncertainRefunds()); // settled: nothing left to resend
        assertEquals(2, provider.refundCalls.get());
        assertEquals(1, provider.refundAmountByKey.size()); // one key, so one refund at the provider
        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT status FROM marketplace_refunds", String.class));
        assertEquals("re_refund-so-cancel:" + so, jdbc.queryForObject(
                "SELECT provider_refund_id FROM marketplace_refunds", String.class));
    }

    @Test
    void anUncertainRefundTheProviderThenRejectsIsUndone() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        provider.refundUncertain.set(1);
        sellerOrders.cancel(sellerUser, shopId, so, "out of stock");
        // The first attempt never reached the provider after all; the resend is rejected.
        provider.refundsByKey.clear();
        provider.refundRejections.set(1);

        assertEquals(1, lifecycle.retryUncertainRefunds());
        assertEquals("FAILED", jdbc.queryForObject("SELECT status FROM marketplace_refunds", String.class));
        assertEquals(4500, balance("SELLER.PENDING")); // the seller's earnings are back
        assertEquals(0, balance("PLATFORM.CLEARING"));
    }

    @Test
    void aDisputedPaymentCannotAlsoBeRefunded() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        openChargeback(orderId, "dp_norefund", 4500);
        ResponseStatusException e = assertThrows(ResponseStatusException.class,
                () -> sellerOrders.cancel(sellerUser, shopId, so, "changed my mind"));
        assertEquals("PAYMENT_DISPUTED", e.getReason());
        assertEquals(0, provider.refundCalls.get());
    }

    @Test
    void categoryCommissionRuleOnlyAppliesToItsOwnCategory() {
        UUID otherCategory = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", otherCategory,
                "other-" + otherCategory.toString().substring(0, 8));
        jdbc.update("INSERT INTO marketplace_commission_rules(category_id,commission_basis_points,priority,status) "
                + "VALUES(?,5000,0,'ACTIVE')", otherCategory);
        tenPercentCommission();
        long fee = commission.commission(shopId, List.of(new CommissionService.Line(categoryId, 1000),
                new CommissionService.Line(otherCategory, 1000)), 500, "USD");
        assertEquals(100 + 500 + 50, fee); // 10% of own-category line, 50% of other line, 10% of shipping
    }

    // ------------------------------------------------------------------ routing

    @Test
    void checkoutOffersOnlyConfiguredEligibleMethods() {
        CheckoutQuote quote = quote(1);
        assertEquals(1, quote.paymentMethods().size());
        assertEquals("CARD", quote.paymentMethods().getFirst().paymentMethod());
        assertEquals(KEY, quote.paymentMethods().getFirst().providerKey());
    }

    @Test
    void noCollectionRouteBlocksCheckout() {
        jdbc.update("UPDATE marketplace_collection_routes SET is_active=false WHERE id=?", collectionRouteId);
        CheckoutQuote quote = quote(1);
        assertFalse(quote.canPlaceOrder());
        assertTrue(quote.paymentMethods().isEmpty());
        assertTrue(quote.blockingIssues().contains("PAYMENT_UNAVAILABLE:NO_COLLECTION_ROUTE"), quote.blockingIssues()::toString);
    }

    @Test
    void suspendingAProviderRemovesItWithoutADeployment() {
        jdbc.update("UPDATE payment_providers SET operational_status='SUSPENDED' WHERE provider_key=?", KEY);
        assertFalse(quote(1).canPlaceOrder());
        jdbc.update("UPDATE payment_providers SET operational_status='OPERATIONAL' WHERE provider_key=?", KEY);
        assertTrue(quote(1).canPlaceOrder());
    }

    @Test
    void disablingACapabilityTakesEffectImmediatelyEvenWithAnActiveRoute() {
        jdbc.update("UPDATE payment_provider_capabilities SET is_enabled=false WHERE capability='COLLECT_PAYMENT'");
        assertFalse(quote(1).canPlaceOrder());
    }

    @Test
    void sellerWithoutVerifiedPayoutAccountCannotBeBoughtFrom() {
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='PENDING_VERIFICATION',is_default=false "
                + "WHERE id=?", payeeAccountId);
        CheckoutQuote quote = quote(1);
        assertFalse(quote.canPlaceOrder());
        // The shop is named so the buyer knows which items to remove (per-shop payout readiness).
        assertTrue(quote.blockingIssues().stream().anyMatch(i -> i.startsWith("SELLER_NOT_PAYABLE:")),
                quote.blockingIssues()::toString);
    }

    @Test
    void collectionWithoutApprovedSettlementFundingRouteIsNotOffered() {
        jdbc.update("UPDATE settlement_funding_routes SET is_active=false");
        CheckoutQuote quote = quote(1);
        assertFalse(quote.canPlaceOrder());
        assertTrue(quote.blockingIssues().contains("PAYMENT_UNAVAILABLE:NO_SETTLEMENT_FUNDING_ROUTE"),
                quote.blockingIssues()::toString);
    }

    @Test
    void crossBorderSaleNeedsAnApprovedCorridor() {
        jdbc.update("UPDATE marketplace_sellers SET legal_country_id=? WHERE id=?", otherCountryId, sellerId);
        CheckoutQuote blocked = quote(1);
        assertTrue(blocked.blockingIssues().contains("PAYMENT_UNAVAILABLE:CROSS_BORDER_CORRIDOR_NOT_APPROVED"),
                blocked.blockingIssues()::toString);
        assertThrows(DataAccessException.class, () -> jdbc.update("INSERT INTO marketplace_payment_corridors("
                + "market_country_id,payee_country_id,transaction_currency,settlement_currency,is_active) "
                + "VALUES(?,?,'USD','USD',true)", marketCountryId, otherCountryId)); // not approved
        jdbc.update("INSERT INTO marketplace_payment_corridors(market_country_id,payee_country_id,transaction_currency,"
                + "settlement_currency,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'USD','USD',true,now(),'LEGAL-1')", marketCountryId, otherCountryId);
        assertTrue(quote(1).canPlaceOrder());
    }

    @Test
    void releasedEarningsWithoutPayoutRouteBecomeAVisibleBlockedPayoutAndRetry() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        jdbc.update("UPDATE marketplace_payout_routes SET is_active=false WHERE id=?", payoutRouteId);
        lifecycle.releaseSellerOrder(so);
        assertEquals("BLOCKED", jdbc.queryForObject("SELECT status FROM marketplace_payouts", String.class));
        assertEquals("NO_ELIGIBLE_PAYOUT_ROUTE", jdbc.queryForObject("SELECT blocked_reason FROM marketplace_payouts",
                String.class));
        assertEquals(4500, balance("SELLER.PAYABLE"));
        assertEquals(1, earnings.earnings(sellerUser, shopId).blockedPayouts().size());

        jdbc.update("UPDATE marketplace_payout_routes SET is_active=true WHERE id=?", payoutRouteId);
        lifecycle.retryBlockedPayouts();
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM marketplace_payouts", String.class));
        assertEquals(4500, balance("SELLER.RESERVED"));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
    }

    @Test
    void ineligiblePayoutAccountCannotBecomeDefaultAndOwnershipIsImmutable() {
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='SUSPENDED',is_default=false,"
                + "status_reason='test' WHERE id=?", payeeAccountId);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> paymentsApi.setDefaultPayoutAccount(sellerPayee(), payeeAccountId, sellerUser));
        assertEquals(409, ex.getStatusCode().value());
        UUID otherSeller = jdbc.queryForObject("INSERT INTO marketplace_sellers(seller_type,owner_user_id,legal_country_id,"
                + "legal_name,display_name) VALUES('INDIVIDUAL',?,?,'Other','Other') RETURNING id", UUID.class, buyerUser,
                marketCountryId);
        assertThrows(DataAccessException.class, () -> jdbc.update("UPDATE payee_payout_accounts SET "
                + "marketplace_seller_id=? WHERE id=?", otherSeller, payeeAccountId));
        assertTrue(jdbc.queryForObject("SELECT count(*) FROM payee_payout_account_events WHERE payout_account_id=?",
                Integer.class, payeeAccountId) >= 3); // created, verified, suspended
    }

    @Test
    void unverifiedCapabilitiesAndUnsupportedRoutesAreRejectedByTheDatabase() {
        UUID unverified = capability("PAYOUT_TO_BANK", otherCountryId, null, false);
        assertThrows(DataAccessException.class, () -> jdbc.update(
                "UPDATE payment_provider_capabilities SET is_enabled=true WHERE id=?", unverified));
        assertThrows(DataAccessException.class, () -> jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,"
                + "currency_code,destination_type,provider_account_id,is_active) VALUES(?,'USD','BANK_ACCOUNT',?,true)",
                otherCountryId, providerAccountId));
        assertThrows(DataAccessException.class, () -> jdbc.update("INSERT INTO payment_provider_accounts(provider_key,"
                + "account_label,merchant_country_id,environment,secret_reference,status) "
                + "VALUES(?,'unapproved',?,'LIVE','X','ACTIVE')", KEY, marketCountryId));
        assertTrue(jdbc.queryForObject("SELECT count(*) FROM payment_provider_capability_history WHERE capability_id=?",
                Integer.class, unverified) >= 1);
    }

    @Test
    void payoutMethodsComeFromRoutesAndExternalRailsAreNotFaked() {
        var methods = paymentsApi.payoutMethods(marketCountryId);
        assertEquals(1, methods.size());
        assertEquals("CONNECTED_ACCOUNT", methods.getFirst().destinationType());
        assertTrue(paymentsApi.payoutMethods(otherCountryId).isEmpty());
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> paymentsApi.registerExternalAccount(sellerPayee(), "BANK_ACCOUNT", KEY, "USD", sellerUser));
        assertEquals("PAYOUT_METHOD_NOT_AVAILABLE", ex.getReason());
    }

    // ------------------------------------------------------------------ admin & reconciliation

    @Test
    void financeAdminRequiresPlatformAdminAndAdjustmentsAreAudited() {
        assertThrows(ResponseStatusException.class, () -> finance.failures(sellerUser));
        UUID admin = admin();
        assertThrows(ResponseStatusException.class, () -> finance.adjust(admin, sellerId,
                new MarketplaceFinanceAdminService.AdjustmentInput("USD", 500L, "CREDIT", "short", "adj-1")));
        finance.adjust(admin, sellerId, new MarketplaceFinanceAdminService.AdjustmentInput("USD", 500L, "CREDIT",
                "Goodwill credit for delayed payout", "adj-1"));
        finance.adjust(admin, sellerId, new MarketplaceFinanceAdminService.AdjustmentInput("USD", 500L, "CREDIT",
                "Goodwill credit for delayed payout", "adj-1"));
        assertEquals(500, balance("SELLER.PAYABLE"));
        assertEquals(admin, jdbc.queryForObject("SELECT actor_user_id FROM marketplace_ledger_transactions "
                + "WHERE event_type='MANUAL_ADJUSTMENT'", UUID.class));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action_key='SHOP_LEDGER_ADJUSTMENT' "
                + "AND actor_user_id=?", Integer.class, admin));
    }

    @Test
    void internalReconciliationMatchesPaymentsRefundsAndTransfers() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.refundSellerOrder(so, 500, "GOODWILL", null, "recon:1");
        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        Map<String, Object> result = finance.reconcile(admin(), Instant.now().minusSeconds(3600),
                Instant.now().plusSeconds(60));
        assertEquals(3L, ((Number) result.get("items")).longValue());
        assertEquals(0L, ((Number) result.get("exceptions")).longValue());
        assertEquals(0, balance("SELLER.PAYABLE") + balance("SELLER.PENDING") + balance("SELLER.RESERVED"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> statementOf(Map<String, Object> result, String providerKey) {
        return ((List<Map<String, Object>>) result.get("providerStatements")).stream()
                .filter(s -> providerKey.equals(s.get("providerKey"))).findFirst().orElseThrow();
    }

    private String itemStatus(UUID runId, String providerReference) {
        return jdbc.queryForObject("SELECT status FROM payment_reconciliation_items WHERE run_id=? AND provider_reference=?",
                String.class, runId, providerReference);
    }

    @Test
    void providerStatementReconciliationReportsMissingAndDifferingMovements() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.refundSellerOrder(so, 500, "GOODWILL", null, "stmt:1");
        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        UUID unbooked = placeOrder(1); // paid here, absent from the provider's statement
        pay(unbooked);

        var charge = jdbc.queryForMap("SELECT id,provider_charge_id,provider_payment_intent_id,amount_minor "
                + "FROM marketplace_payments WHERE order_id=?", orderId);
        var refund = jdbc.queryForMap("SELECT r.provider_refund_id,r.amount_minor FROM marketplace_refunds r "
                + "JOIN marketplace_payments mp ON mp.id=r.payment_id WHERE mp.order_id=?", orderId);
        var transfer = jdbc.queryForMap("SELECT provider_transfer_id,transfer_amount_minor FROM seller_transfers "
                + "WHERE seller_order_id=?", so);
        String chargeId = (String) charge.get("provider_charge_id");
        Instant now = Instant.now();
        statementAdapter.lines.addAll(List.of(
                FakeStatementAdapter.line("txn_charge", "PAYMENT", chargeId, (Long) charge.get("amount_minor"), "USD",
                        now.minusSeconds(30), chargeId, (String) charge.get("provider_payment_intent_id"), true),
                // The provider refunded 100 less than recorded.
                FakeStatementAdapter.line("txn_refund", "REFUND", (String) refund.get("provider_refund_id"),
                        -((Long) refund.get("amount_minor") - 100), "USD", now.minusSeconds(20), chargeId, null, false),
                // Same transfer, other currency.
                FakeStatementAdapter.line("txn_transfer", "TRANSFER", (String) transfer.get("provider_transfer_id"),
                        -(Long) transfer.get("transfer_amount_minor"), "EUR", now.minusSeconds(10), null, null, true),
                // Marketplace money Dyaspor has no record of.
                FakeStatementAdapter.line("txn_unknown", "PAYMENT", "ch_unknown", 7000, "USD", now.minusSeconds(5),
                        "ch_unknown", "pi_unknown", true),
                // A ticket charge on a shared account and the platform's own bank payout: not shop records.
                FakeStatementAdapter.line("txn_ticket", "PAYMENT", "ch_ticket", 2000, "USD", now.minusSeconds(5),
                        "ch_ticket", null, false),
                FakeStatementAdapter.line("txn_payout", "PAYOUT", "po_1", -9000, "USD", now.minusSeconds(5), null,
                        null, false),
                // Outside the window, matched to nothing: not reported.
                FakeStatementAdapter.line("txn_old", "PAYMENT", "ch_old", 100, "USD", now.minusSeconds(3 * 3600),
                        "ch_old", null, true)));
        statementAdapter.enabled = true;

        UUID adminUser = admin();
        Instant from = now.minusSeconds(3600);
        Map<String, Object> result = finance.reconcile(adminUser, from, now.plusSeconds(60));
        // The internal run and its keys are unchanged.
        assertEquals(4L, ((Number) result.get("items")).longValue());
        assertEquals(0L, ((Number) result.get("exceptions")).longValue());
        assertNotNull(result.get("runId"));

        Map<String, Object> stmt = statementOf(result, KEY);
        assertEquals("COMPLETED", stmt.get("status"));
        assertEquals(1, stmt.get("matched"));
        assertEquals(1, stmt.get("amountMismatches"));
        assertEquals(1, stmt.get("currencyMismatches"));
        assertEquals(1, stmt.get("missingInRecords"));
        assertEquals(1, stmt.get("missingAtProvider"));
        assertEquals(1, stmt.get("unattributed"));
        assertEquals(Map.of("PAYOUT", 1), stmt.get("notReconciled"));
        assertEquals(6, stmt.get("statementLines"));
        // Statement lines were read with a grace margin around the window.
        assertTrue(statementAdapter.windows.getFirst()[0].isBefore(from));

        UUID runId = (UUID) stmt.get("runId");
        assertEquals("PROVIDER_STATEMENT", jdbc.queryForObject("SELECT scope FROM payment_reconciliation_runs WHERE id=?",
                String.class, runId));
        assertEquals("MATCHED", itemStatus(runId, chargeId));
        assertEquals("AMOUNT_MISMATCH", itemStatus(runId, (String) refund.get("provider_refund_id")));
        assertEquals("CURRENCY_MISMATCH", itemStatus(runId, (String) transfer.get("provider_transfer_id")));
        assertEquals("MISSING_IN_RECORDS", itemStatus(runId, "ch_unknown"));
        assertEquals("txn_unknown", jdbc.queryForObject("SELECT provider_transaction_id FROM payment_reconciliation_items "
                + "WHERE run_id=? AND provider_reference='ch_unknown'", String.class, runId));
        assertEquals("MISSING_AT_PROVIDER", jdbc.queryForObject("SELECT i.status FROM payment_reconciliation_items i "
                + "JOIN marketplace_payments mp ON mp.id=i.reference_id WHERE i.run_id=? AND mp.order_id=?",
                String.class, runId, unbooked));
        // Exceptions are listed and resolvable like internal ones.
        assertEquals(4, finance.reconciliationItems(adminUser, runId, true).size());

        // The Stripe adapter is installed but has no key here: reported, not failed.
        assertEquals("PROVIDER_NOT_CONFIGURED", statementOf(result, "STRIPE").get("status"));

        // Opting out keeps the original response.
        assertFalse(finance.reconcile(adminUser, from, now.plusSeconds(60), false).containsKey("providerStatements"));
    }

    @Test
    void providerStatementOutagesAndProvidersWithoutStatementsNeverFailTheRun() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID adminUser = admin();
        Instant now = Instant.now();

        // A provider error: the statement run is FAILED, the internal run still completes.
        statementAdapter.enabled = true;
        statementAdapter.failing = true;
        Map<String, Object> result = finance.reconcile(adminUser, now.minusSeconds(3600), now.plusSeconds(60));
        assertEquals(1L, ((Number) result.get("items")).longValue());
        Map<String, Object> failed = statementOf(result, KEY);
        assertEquals("FAILED", failed.get("status"));
        assertEquals("PROVIDER_STATEMENT_UNAVAILABLE", failed.get("error"));
        assertEquals("FAILED", jdbc.queryForObject("SELECT status FROM payment_reconciliation_runs WHERE id=?",
                String.class, failed.get("runId")));
        assertEquals("COMPLETED", jdbc.queryForObject("SELECT status FROM payment_reconciliation_runs WHERE id=?",
                String.class, result.get("runId")));

        // A cut-short statement never claims records are missing at the provider.
        statementAdapter.failing = false;
        statementAdapter.complete = false;
        Map<String, Object> partial = statementOf(finance.reconcile(adminUser, now.minusSeconds(3600),
                now.plusSeconds(60)), KEY);
        assertEquals(false, partial.get("statementComplete"));
        assertEquals(0, partial.get("missingAtProvider"));
        assertEquals(1, partial.get("notCheckedIncompleteStatement"));

        // A provider with money in the window but no statement adapter (e.g. ArifPay, manual rail).
        statementAdapter.enabled = false;
        var noAdapters = new com.diasporum.backend.shopmarketplace.internal.application
                .ProviderStatementReconciliationService(shopSupport, transactionManager, List.of(),
                java.time.Duration.ofHours(24));
        var entries = noAdapters.reconcile(adminUser, now.minusSeconds(3600), now.plusSeconds(60));
        assertEquals(List.of(Map.of("providerKey", KEY, "status", "STATEMENT_NOT_SUPPORTED")), entries);
    }

    // ------------------------------------------------------------------ delivery, returns, moderation, reports

    /** A paid order whose only seller order has been accepted, shipped in full and dispatched. */
    private UUID dispatchedOrder() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        sellerOrders.accept(sellerUser, shopId, so);
        UUID itemId = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, so);
        Shipment shipment = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("EXTERNAL",
                List.of(new ShipmentLineInput(itemId, 1)), List.of(), "Test Carrier", null, "TRK-1", null, null));
        sellerOrders.dispatch(sellerUser, shopId, so, shipment.id());
        assertEquals("DISPATCHED", jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, so));
        return orderId;
    }

    private UUID moderator() {
        UUID moderator = user("pay-moderator");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_MODERATOR','GLOBAL')",
                moderator);
        return moderator;
    }

    private long notifications(UUID recipient, String type, String title) {
        return jdbc.queryForObject("SELECT count(*) FROM notifications WHERE recipient_user_id=? "
                + "AND type=?::notification_type AND title=?", Long.class, recipient, type, title);
    }

    @Test
    void buyerConfirmsReceiptOfDispatchedOrderAndCanThenReturnIt() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        SellerOrderView before = orders.detail(buyerUser, orderId).sellerOrders().getFirst();
        assertTrue(before.canConfirmDelivery());
        assertFalse(before.canRequestReturn());
        UUID stranger = user("pay-stranger");
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> orders.confirmDelivery(stranger, so)).getStatusCode().value());

        OrderDetail after = orders.confirmDelivery(buyerUser, so);
        SellerOrderView delivered = after.sellerOrders().getFirst();
        assertEquals("DELIVERED", delivered.status());
        assertFalse(delivered.canConfirmDelivery());
        assertTrue(delivered.canRequestReturn());
        assertEquals("FULFILLED", after.status());
        assertEquals("DELIVERED", jdbc.queryForObject("SELECT status FROM shipments WHERE seller_order_id=?",
                String.class, so));
        assertEquals(1, notifications(sellerUser, "MARKETPLACE_ORDER_UPDATE", "Order delivered"));
        ResponseStatusException twice = assertThrows(ResponseStatusException.class,
                () -> orders.confirmDelivery(buyerUser, so));
        assertEquals("DELIVERY_NOT_CONFIRMABLE", twice.getReason());

        UUID itemId = delivered.items().getFirst().id();
        orders.requestReturn(buyerUser, so, "DAMAGED", "Torn sleeve",
                List.of(new OrderService.ReturnItemInput(itemId, 1, "REFUND")), List.of());
        var returns = orders.myReturns(buyerUser, null, 10);
        assertEquals(1, returns.items().size());
        assertEquals(orderId, returns.items().getFirst().orderId());
        assertEquals("DAMAGED", returns.items().getFirst().reasonCode());
        assertTrue(orders.myReturns(stranger, null, 10).items().isEmpty());
    }

    @Test
    void dispatchedOrdersAreAutoConfirmedAfterTheMarketWindow() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        // A carrier integration tracks this parcel: the market's 30-day window applies.
        jdbc.update("UPDATE shipments SET provider_key='SHIPPO' WHERE seller_order_id=?", so);
        assertEquals(0, lifecycle.autoConfirmDeliveries());
        jdbc.update("UPDATE seller_orders SET dispatched_at=now()-interval '31 days' WHERE id=?", so);
        assertEquals(1, lifecycle.autoConfirmDeliveries());
        assertEquals("DELIVERED", jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, so));
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_SHIPMENT_UPDATE", "Order marked delivered"));
        assertEquals(0, lifecycle.autoConfirmDeliveries());
    }

    @Test
    void untrackedDispatchesWaitTheLongerWindowBeforeFundsAreReleased() {
        UUID orderId = dispatchedOrder(); // manual carrier, free-text tracking number
        UUID so = sellerOrder(orderId);
        jdbc.update("UPDATE seller_orders SET dispatched_at=now()-interval '31 days' WHERE id=?", so);
        assertEquals(0, lifecycle.autoConfirmDeliveries());
        assertEquals(0, lifecycle.releaseDueEarnings());
        assertEquals(4500, balance("SELLER.PENDING"));

        // Past the untracked window (45 days) plus the payout hold (7 days).
        jdbc.update("UPDATE seller_orders SET dispatched_at=now()-interval '53 days',funds_release_eligible_at=NULL "
                + "WHERE id=?", so);
        assertEquals(1, lifecycle.autoConfirmDeliveries());
        jdbc.update("UPDATE seller_orders SET delivered_at=now()-interval '8 days',funds_release_eligible_at=NULL "
                + "WHERE id=?", so);
        assertEquals(1, lifecycle.releaseDueEarnings());
    }

    @Test
    void lateTrackingEventsNeverMoveAShipmentBackwards() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        UUID shipmentId = jdbc.queryForObject("SELECT id FROM shipments WHERE seller_order_id=?", UUID.class, so);
        sellerOrders.addTrackingEvent(sellerUser, shopId, so, shipmentId, "DELIVERED", null);
        sellerOrders.addTrackingEvent(sellerUser, shopId, so, shipmentId, "IN_TRANSIT", null);
        assertEquals("DELIVERED", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?", String.class,
                shipmentId));
    }

    @Test
    void shipmentActionsAreScopedToTheOwningShop() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        UUID shipmentId = jdbc.queryForObject("SELECT id FROM shipments WHERE seller_order_id=?", UUID.class, so);
        UUID otherUser = user("pay-other-seller");
        UUID otherSeller = sellers.createSeller(otherUser, "INDIVIDUAL", null, marketCountryId, "Other Legal",
                "Other Display").id();
        UUID otherShop = sellers.createShop(otherUser, otherSeller, "Other Shop", "Another shop", marketCountryId)
                .shop().id();
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> sellerOrders.addTrackingEvent(otherUser,
                otherShop, so, shipmentId, "DELIVERED", null)).getStatusCode().value());
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> sellerOrders.labelUrl(otherUser, otherShop, so, shipmentId)).getStatusCode().value());
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> sellerOrders.voidLabel(otherUser, otherShop, so, shipmentId)).getStatusCode().value());
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> sellerOrders.dispatch(otherUser, otherShop, so, shipmentId)).getStatusCode().value());
        assertEquals("IN_TRANSIT", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?", String.class,
                shipmentId));
        // A shipment id paired with the wrong seller order of the right shop is rejected too.
        UUID secondOrder = placeOrder(1);
        pay(secondOrder);
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> sellerOrders.addTrackingEvent(sellerUser,
                shopId, sellerOrder(secondOrder), shipmentId, "DELIVERED", null)).getStatusCode().value());
    }

    @Test
    void paymentWithAMismatchedCollectedAmountIsFlaggedNotFulfilled() {
        UUID orderId = placeOrder(1);
        String checkoutId = checkoutId(orderId);
        long expected = jdbc.queryForObject("SELECT amount_minor FROM marketplace_payments WHERE order_id=?",
                Long.class, orderId);
        String currency = jdbc.queryForObject("SELECT currency_code::text FROM marketplace_payments WHERE order_id=?",
                String.class, orderId).trim();
        provider.markPaidWithAmount(checkoutId, expected - 1, currency);
        payments.reconcilePayment(orderId);

        assertEquals("AMOUNT_MISMATCH", jdbc.queryForObject("SELECT failure_code FROM marketplace_payments"
                + " WHERE order_id=?", String.class, orderId));
        assertEquals("PAYMENT_PENDING", jdbc.queryForObject("SELECT status FROM orders WHERE id=?",
                String.class, orderId));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions"
                + " WHERE order_id=?", Integer.class, orderId));

        // The exact amount still settles normally.
        provider.markPaidWithAmount(checkoutId, expected, currency);
        payments.reconcilePayment(orderId);
        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT status FROM marketplace_payments WHERE order_id=?",
                String.class, orderId));
    }

    @Test
    void shippoLabelsOnlyUseOfferedRatesAndChargeTheSeller() {
        fakeShippo.enabled = true;
        fakeShippo.purchasedRateIds.clear();
        try {
            UUID orderId = placeOrder(1);
            pay(orderId);
            UUID so = sellerOrder(orderId);
            sellerOrders.accept(sellerUser, shopId, so);
            UUID itemId = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, so);
            Shipment shipment = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("SHIPPO",
                    List.of(new ShipmentLineInput(itemId, 1)), List.of(), null, null, null, null, null));
            String currency = jdbc.queryForObject("SELECT currency_code FROM seller_orders WHERE id=?",
                    String.class, so);

            // A rate the platform never offered for this shipment is refused before Shippo is called.
            assertEquals("LABEL_RATE_NOT_OFFERED", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-chosen-by-client"))
                    .getReason());
            // So is an offer that has expired, and one in another currency than the order.
            offer(shipment.id(), "rate-expired", 300, currency, "-1 hour");
            assertEquals("LABEL_RATE_NOT_OFFERED", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-expired")).getReason());
            offer(shipment.id(), "rate-foreign", 300, "GBP".equals(currency) ? "USD" : "GBP", "+1 hour");
            assertEquals("LABEL_CURRENCY_MISMATCH", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-foreign")).getReason());
            assertTrue(fakeShippo.purchasedRateIds.isEmpty());

            long payableBefore = balance("SELLER.PAYABLE") + balance("SELLER.PENDING");
            offer(shipment.id(), "rate-offered", 450, currency, "+1 hour");
            sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-offered");
            assertEquals(List.of("rate-offered"), fakeShippo.purchasedRateIds);
            assertEquals(450L, jdbc.queryForObject("SELECT l.label_cost_minor FROM shipping_labels l JOIN"
                    + " shipment_packages p ON p.id=l.shipment_package_id WHERE p.shipment_id=?", Long.class,
                    shipment.id()));
            // The seller owes the label cost: their balance drops by exactly that amount.
            assertEquals(payableBefore - 450, balance("SELLER.PAYABLE") + balance("SELLER.PENDING"));
            assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions"
                    + " WHERE event_type='SHIPPING_LABEL' AND seller_order_id=?", Integer.class, so));
            // A second purchase for the same shipment is refused.
            assertEquals("LABEL_ALREADY_PURCHASED", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-offered")).getReason());
        } finally {
            fakeShippo.enabled = false;
        }
    }

    @Test
    void aLabelPurchaseWithALostAnswerIsFoundAtShippoNotBoughtAgain() {
        fakeShippo.enabled = true;
        fakeShippo.reset();
        try {
            UUID orderId = placeOrder(1);
            pay(orderId);
            UUID so = sellerOrder(orderId);
            sellerOrders.accept(sellerUser, shopId, so);
            UUID itemId = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, so);
            Shipment shipment = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("SHIPPO",
                    List.of(new ShipmentLineInput(itemId, 1)), List.of(), null, null, null, null, null));
            String currency = jdbc.queryForObject("SELECT currency_code FROM seller_orders WHERE id=?",
                    String.class, so);
            offer(shipment.id(), "rate-a", 450, currency, "+1 hour");

            fakeShippo.lostAnswers.set(1);
            assertEquals("LABEL_PURCHASE_UNCERTAIN", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-a")).getReason());
            assertEquals("LABEL_PENDING", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?",
                    String.class, shipment.id()));
            assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions"
                    + " WHERE event_type='SHIPPING_LABEL'", Integer.class));

            // The retry finds the label Shippo did buy instead of buying a second one.
            sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-a");
            assertEquals(List.of("rate-a"), fakeShippo.purchasedRateIds);
            assertEquals("LABEL_CREATED", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?",
                    String.class, shipment.id()));
            assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions"
                    + " WHERE event_type='SHIPPING_LABEL'", Integer.class));
            assertEquals("COMPLETED", jdbc.queryForObject("SELECT status FROM shipping_label_purchases"
                    + " WHERE shipment_id=?", String.class, shipment.id()));
        } finally {
            fakeShippo.enabled = false;
        }
    }

    @Test
    void aCancelledLabelIsPaidBackAndTheNextOneIsChargedAgain() {
        fakeShippo.enabled = true;
        fakeShippo.reset();
        try {
            UUID orderId = placeOrder(1);
            pay(orderId);
            UUID so = sellerOrder(orderId);
            sellerOrders.accept(sellerUser, shopId, so);
            UUID itemId = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, so);
            Shipment shipment = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("SHIPPO",
                    List.of(new ShipmentLineInput(itemId, 1)), List.of(), null, null, null, null, null));
            String currency = jdbc.queryForObject("SELECT currency_code FROM seller_orders WHERE id=?",
                    String.class, so);
            long before = balance("SELLER.PAYABLE");
            offer(shipment.id(), "rate-1", 450, currency, "+1 hour");
            sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-1");
            assertEquals(before - 450, balance("SELLER.PAYABLE"));

            sellerOrders.voidLabel(sellerUser, shopId, so, shipment.id());
            assertEquals(before, balance("SELLER.PAYABLE"));
            assertEquals("LABEL_NOT_FOUND", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.voidLabel(sellerUser, shopId, so, shipment.id())).getReason());
            assertEquals(before, balance("SELLER.PAYABLE"));

            offer(shipment.id(), "rate-2", 600, currency, "+1 hour");
            sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-2");
            assertEquals(before - 600, balance("SELLER.PAYABLE"));
        } finally {
            fakeShippo.enabled = false;
        }
    }

    @Test
    void lookingUpRatesAgainKeepsTheOfferOfAnUnresolvedLabelPurchase() {
        fakeShippo.enabled = true;
        fakeShippo.reset();
        try {
            UUID orderId = placeOrder(1);
            pay(orderId);
            UUID so = sellerOrder(orderId);
            sellerOrders.accept(sellerUser, shopId, so);
            UUID itemId = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, so);
            Shipment shipment = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("SHIPPO",
                    List.of(new ShipmentLineInput(itemId, 1)), List.of(), null, null, null, null, null));
            String currency = jdbc.queryForObject("SELECT currency_code FROM seller_orders WHERE id=?",
                    String.class, so);
            offer(shipment.id(), "rate-old", 300, currency, "+1 hour");
            offer(shipment.id(), "rate-a", 450, currency, "+1 hour");
            fakeShippo.lostAnswers.set(1);
            assertEquals("LABEL_PURCHASE_UNCERTAIN", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-a")).getReason());

            sellerOrders.labelRates(sellerUser, shopId, so, shipment.id());
            assertEquals(List.of("rate-a"), jdbc.queryForList("SELECT provider_rate_id FROM shipment_label_rate_offers"
                    + " WHERE shipment_id=?", String.class, shipment.id()));
            // Choosing a new rate finds the label that was bought, at the price it was offered for.
            offer(shipment.id(), "rate-b", 500, currency, "+1 hour");
            assertEquals("LABEL_CREATED", sellerOrders.buyLabel(sellerUser, shopId, so, shipment.id(), "rate-b").status());
            assertEquals(List.of("rate-a"), fakeShippo.purchasedRateIds);
            assertEquals(450L, jdbc.queryForObject("SELECT l.label_cost_minor FROM shipping_labels l JOIN"
                    + " shipment_packages p ON p.id=l.shipment_package_id WHERE p.shipment_id=?", Long.class,
                    shipment.id()));
        } finally {
            fakeShippo.enabled = false;
        }
    }

    private void offer(UUID shipmentId, String rateId, long amount, String currency, String expiresIn) {
        jdbc.update("INSERT INTO shipment_label_rate_offers(shipment_id,provider_key,provider_rate_id,"
                + "carrier_name,service_name,amount_minor,currency_code,offered_at,expires_at)"
                + " VALUES(?,'SHIPPO',?,'USPS','Priority',?,?,now() - interval '2 hours',"
                + " now() + ?::interval)", shipmentId, rateId, amount, currency, expiresIn);
    }

    @Test
    void productsPendingReviewArePublishedOrTakenDownByModerators() {
        UUID productId = jdbc.queryForObject("SELECT product_id FROM product_variants WHERE id=?", UUID.class, variantId);
        jdbc.update("UPDATE products SET status='PENDING_REVIEW' WHERE id=?", productId);
        UUID moderator = moderator();
        assertEquals(403, assertThrows(ResponseStatusException.class,
                () -> admin.pendingProducts(buyerUser, null, null)).getStatusCode().value());
        assertTrue(admin.pendingProducts(moderator, null, null).items().stream()
                .anyMatch(p -> p.productId().equals(productId)));
        admin.moderateProduct(moderator, productId, "APPROVE", "Listing meets the policy");
        assertEquals("PUBLISHED", jdbc.queryForObject("SELECT status FROM products WHERE id=?", String.class, productId));
        assertEquals(1, notifications(sellerUser, "MODERATION", "Listing approved: Jacket"));
        assertEquals("PRODUCT_NOT_MODERATABLE_FROM_PUBLISHED", assertThrows(ResponseStatusException.class,
                () -> admin.moderateProduct(moderator, productId, "APPROVE", "again")).getReason());
        admin.moderateProduct(moderator, productId, "REMOVE", "Counterfeit goods");
        assertEquals("REMOVED", jdbc.queryForObject("SELECT status FROM products WHERE id=?", String.class, productId));
        assertEquals(1L, jdbc.queryForObject("SELECT count(*) FROM moderation_actions WHERE target_id=? "
                + "AND action_type='REMOVE_CONTENT'", Long.class, productId));
        assertThrows(ResponseStatusException.class, () -> products.publish(sellerUser, shopId, productId));
    }

    @Test
    void shopModerationNotifiesTheSellerAndMoneySettingsNeedAnAdmin() {
        jdbc.update("UPDATE shops SET status='PENDING_REVIEW' WHERE id=?", shopId);
        UUID moderator = moderator();
        admin.moderateShop(moderator, shopId, "APPROVE", "Looks good");
        assertEquals("ACTIVE", jdbc.queryForObject("SELECT status FROM shops WHERE id=?", String.class, shopId));
        assertEquals(1, notifications(sellerUser, "MODERATION", "Your shop was approved"));
        assertEquals(1L, jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action_key='SHOP_MODERATED' "
                + "AND target_id=?", Long.class, shopId));

        ResponseStatusException market = assertThrows(ResponseStatusException.class, () -> admin.updateMarket(moderator,
                marketCountryId, new MarketplaceAdminService.MarketUpdate(null, null, null, null, false, null, null,
                        null)));
        assertEquals("PLATFORM_ADMIN_REQUIRED", market.getReason());
        assertEquals("PLATFORM_ADMIN_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> admin.createCommissionRule(moderator, new MarketplaceAdminService.CommissionRuleInput(null, null,
                        500, null, null, null, null, null))).getReason());
        assertTrue(admin.updateMarket(admin(), marketCountryId, new MarketplaceAdminService.MarketUpdate(null, null,
                null, null, true, null, null, null)).taxEnabled());
    }

    @Test
    void sellersSeeAndAnswerWhatBuyersSay() {
        var none = sellerReports.reviews(sellerUser, shopId, 30, "Europe/London");
        assertEquals(new SellerReportService.Ratings(null, 0, Map.of(1, 0L, 2, 0L, 3, 0L, 4, 0L, 5, 0L)), none.shop());

        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        orders.confirmDelivery(buyerUser, so);
        UUID item = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=? LIMIT 1", UUID.class, so);
        var ofShop = orders.reviewShop(buyerUser, so, 4, "Fast and friendly");
        var ofProduct = orders.reviewProduct(buyerUser, item, 2, "Smaller than I thought", List.of());

        // Waiting reviews are listed, but don't count and can't be answered yet.
        assertEquals(List.of(ofProduct.id()), ids(sellerOrders.productReviews(sellerUser, shopId, null, 10)));
        assertEquals(List.of(ofShop.id()), ids(sellerOrders.shopReviews(sellerUser, shopId, false, null, 10)));
        assertTrue(sellerOrders.shopReviews(sellerUser, shopId, true, null, 10).items().isEmpty());
        assertEquals(0, sellerReports.reviews(sellerUser, shopId, 30, null).received().total());

        UUID moderator = moderator();
        admin.moderateReview(moderator, "SHOP", ofShop.id(), "APPROVE", "Genuine purchase");
        admin.moderateReview(moderator, "PRODUCT", ofProduct.id(), "APPROVE", "Genuine purchase");
        var report = sellerReports.reviews(sellerUser, shopId, 30, "Europe/London");
        assertEquals(new SellerReportService.Ratings(4.0, 1, Map.of(1, 0L, 2, 0L, 3, 0L, 4, 1L, 5, 0L)), report.shop());
        assertEquals(2.0, report.products().averageRating());
        assertEquals(2, report.received().total());
        assertEquals(1, report.unanswered());
        assertEquals(1, sellers.dashboard(sellerUser, shopId).unansweredReviews());
        assertEquals(List.of(ofProduct.targetId()), report.mostReviewed().stream().map(SellerReportService.ProductRating::id).toList());
        assertEquals(List.of(ofShop.id()), ids(sellerOrders.shopReviews(sellerUser, shopId, true, null, 10)));

        sellerOrders.respondToReview(sellerUser, shopId, ofShop.id(), "Thank you");
        assertTrue(sellerOrders.shopReviews(sellerUser, shopId, true, null, 10).items().isEmpty());
        assertEquals(0, sellerReports.reviews(sellerUser, shopId, 30, null).unanswered());
        assertEquals(0, sellers.dashboard(sellerUser, shopId).unansweredReviews());

        // Only for the shop's own people.
        assertThrows(ResponseStatusException.class, () -> sellerReports.reviews(buyerUser, shopId, 30, null));
        assertThrows(ResponseStatusException.class, () -> sellerOrders.productReviews(buyerUser, shopId, null, 10));
    }

    private static List<UUID> ids(Page<Review> page) {
        return page.items().stream().map(Review::id).toList();
    }

    @Test
    void reviewsWaitForModerationAndTheSellerIsToldWhenTheyPublish() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        orders.confirmDelivery(buyerUser, so);
        var review = orders.reviewShop(buyerUser, so, 5, "Fast and friendly");
        assertEquals("PENDING_REVIEW", review.status());
        assertTrue(catalog.shopReviews(shopId, false, null, 10).items().isEmpty());
        assertEquals(1, sellerOrders.shopReviews(sellerUser, shopId, null, 10).items().size());

        UUID moderator = moderator();
        assertTrue(admin.pendingReviews(moderator, "SHOP", null, null).items().stream()
                .anyMatch(r -> r.reviewId().equals(review.id())));
        admin.moderateReview(moderator, "SHOP", review.id(), "APPROVE", "Genuine purchase");
        assertEquals(1, catalog.shopReviews(shopId, false, null, 10).items().size());
        assertEquals(1, notifications(sellerUser, "MARKETPLACE_ORDER_UPDATE", "New review"));
        admin.moderateReview(moderator, "SHOP", review.id(), "HIDE", "Contains personal data");
        assertTrue(catalog.shopReviews(shopId, false, null, 10).items().isEmpty());
        assertEquals(1, notifications(sellerUser, "MARKETPLACE_ORDER_UPDATE", "New review"));
    }

    @Test
    void buyersReportProductsAndShopsOncePerTarget() {
        UUID productId = jdbc.queryForObject("SELECT product_id FROM product_variants WHERE id=?", UUID.class, variantId);
        UUID reportId = reports.reportProduct(buyerUser, productId, "scam", "Looks counterfeit");
        assertEquals("PRODUCT", jdbc.queryForObject("SELECT target_type::text FROM reports WHERE id=?", String.class,
                reportId));
        assertEquals(marketCountryId, jdbc.queryForObject("SELECT country_id FROM reports WHERE id=?", UUID.class,
                reportId));
        assertEquals("REPORT_DUPLICATE", assertThrows(ResponseStatusException.class,
                () -> reports.reportProduct(buyerUser, productId, "SCAM", null)).getReason());
        reports.reportShop(buyerUser, shopId, "OTHER", null);
        assertEquals("CANNOT_REPORT_OWN_SHOP", assertThrows(ResponseStatusException.class,
                () -> reports.reportShop(sellerUser, shopId, "SPAM", null)).getReason());
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> reports.reportProduct(buyerUser, UUID.randomUUID(), "SPAM", null)).getStatusCode().value());
    }

    @Test
    void ordersAreOnlyReconciledForTheirOwner() {
        UUID orderId = placeOrder(1);
        UUID stranger = user("pay-peeker");
        provider.markPaid(checkoutId(orderId));
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> orders.detail(stranger, orderId)).getStatusCode().value());
        assertEquals("CREATED", jdbc.queryForObject("SELECT status FROM marketplace_payments WHERE order_id=?",
                String.class, orderId));
        assertEquals("PLACED", orders.detail(buyerUser, orderId).status());
    }

    @Test
    void anUnavailableCarrierRateMethodDoesNotHideTheShopsOwnMethods() {
        UUID zoneId = jdbc.queryForObject("SELECT shipping_zone_id FROM shipping_methods WHERE id=?", UUID.class,
                methodId);
        jdbc.update("INSERT INTO shipping_methods(shop_id,shipping_zone_id,method_name,method_type,currency_code) "
                + "VALUES(?,?,'Carrier rates','SHIPPO_CALCULATED','USD')", shopId, zoneId);
        CheckoutQuote quote = quote(1);
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        assertEquals(List.of("METHOD:" + methodId), quote.groups().getFirst().shippingOptions().stream()
                .map(o -> o.optionKey()).toList());
    }

    @Test
    void placementFailsClosedWithoutHostedCheckoutReturnUrls() {
        CheckoutQuote quote = quote(1);
        ShopProperties unset = new ShopProperties("AUTO_APPROVE", false, null, null, null, null, null, null, null, null,
                "TEST", null, null, null);
        assertEquals(null, unset.paymentReturnUrlFor(quote.checkoutSessionId()));
        assertEquals("diasporummobile://shop/orders/" + quote.checkoutSessionId() + "?payment=cancelled",
                unset.appOrderUrlFor(quote.checkoutSessionId(), "cancelled"));
        UUID orderId = checkout.place(buyerUser, quote.checkoutSessionId(), quote.paymentMethods().getFirst().optionKey())
                .orderId();
        assertEquals("https://api.test/api/v1/shop/checkout/return?result=success&orderId=" + orderId,
                provider.lastSuccessUrl());
    }

    // ------------------------------------------------------------------ buyer cases

    @Test
    void anOpenBuyerCaseHoldsEarningsUntilAModeratorRefundsIt() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        SellerOrderView before = orders.detail(buyerUser, orderId).sellerOrders().getFirst();
        assertTrue(before.canOpenCase());
        assertNull(before.openCaseId());
        UUID stranger = user("pay-case-stranger");
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> cases.open(stranger, so, "NOT_RECEIVED", "Where is it?")).getStatusCode().value());
        assertEquals("INVALID_CASE_REASON", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, so, "BOGUS", "Where is it?")).getReason());

        BuyerCaseView opened = cases.open(buyerUser, so, "not_received", "Tracking has not moved for two weeks");
        assertEquals("NEEDS_RESPONSE", opened.status());
        assertEquals("NOT_RECEIVED", opened.reasonCode());
        assertEquals(4500, opened.disputedAmount().amountMinor());
        assertTrue(opened.sellerResponseDueAt().isAfter(Instant.now()));
        assertEquals("CASE_ALREADY_OPEN", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, so, "OTHER", "Again")).getReason());
        SellerOrderView during = orders.detail(buyerUser, orderId).sellerOrders().getFirst();
        assertFalse(during.canOpenCase());
        assertEquals(opened.id(), during.openCaseId());
        assertEquals(1, notifications(sellerUser, "MARKETPLACE_ORDER_UPDATE", "A buyer opened a case"));

        deliveredDaysAgo(so, 30);
        assertEquals(0, lifecycle.releaseDueEarnings());

        assertEquals(1, cases.shopCases(sellerUser, shopId, null, null, 10).items().size());
        BuyerCaseView responded = cases.respond(sellerUser, shopId, opened.id(), "Shipped with tracking TRK-1");
        assertEquals("UNDER_REVIEW", responded.status());
        assertEquals("CASE_NOT_AWAITING_RESPONSE", assertThrows(ResponseStatusException.class,
                () -> cases.respond(sellerUser, shopId, opened.id(), "Again")).getReason());

        UUID moderator = moderator();
        assertEquals(403, assertThrows(ResponseStatusException.class,
                () -> cases.openCases(buyerUser, null, null)).getStatusCode().value());
        assertTrue(cases.openCases(moderator, null, null).items().stream().anyMatch(c -> c.id().equals(opened.id())));
        assertEquals("RESOLUTION_NOTE_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> cases.resolve(moderator, opened.id(), "DECLINE", null, null)).getReason());
        BuyerCaseView resolved = cases.resolve(moderator, opened.id(), "REFUND", 1500L, "Partial refund agreed");
        assertEquals("CLOSED", resolved.status());
        assertEquals("REFUNDED", resolved.resolution());
        assertEquals(1500, resolved.refunded().amountMinor());
        assertEquals(1500L, jdbc.queryForObject("SELECT refunded_amount_minor FROM seller_orders WHERE id=?", Long.class,
                so));
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Case resolved"));
        assertEquals("CASE_NOT_OPEN", assertThrows(ResponseStatusException.class,
                () -> cases.resolve(moderator, opened.id(), "REFUND", null, null)).getReason());
        assertEquals(1L, jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action_key='SHOP_CASE_REFUNDED' "
                + "AND target_id=?", Long.class, opened.id()));

        assertEquals(1, lifecycle.releaseDueEarnings());
        assertEquals(3000, balance("SELLER.PAYABLE") + balance("SELLER.RESERVED"));
    }

    @Test
    void buyerCasesCanBeWithdrawnOrDeclinedAndCloseWithTheCaseWindowAfterDelivery() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        BuyerCaseView first = cases.open(buyerUser, so, "DAMAGED", "Arrived broken");
        UUID stranger = user("pay-case-other");
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> cases.withdraw(stranger, first.id())).getStatusCode().value());
        assertEquals("WITHDRAWN", cases.withdraw(buyerUser, first.id()).resolution());
        assertEquals("CASE_NOT_OPEN", assertThrows(ResponseStatusException.class,
                () -> cases.withdraw(buyerUser, first.id())).getReason());

        BuyerCaseView second = cases.open(buyerUser, so, "NOT_AS_DESCRIBED", "Wrong colour");
        BuyerCaseView declined = cases.resolve(moderator(), second.id(), "DECLINE", null, "Matches the listing photos");
        assertEquals("DECLINED", declined.resolution());
        assertNull(declined.refunded());
        assertEquals(2, cases.myCases(buyerUser, null, 10).items().size());
        assertTrue(cases.myCases(stranger, null, 10).items().isEmpty());

        // The case window (30 days) counts from delivery, not from the release of the earnings.
        deliveredDaysAgo(so, 31);
        assertEquals(1, lifecycle.releaseDueEarnings());
        assertFalse(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canOpenCase());
        assertEquals("CASE_WINDOW_CLOSED", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, so, "OTHER", "Late complaint")).getReason());
    }

    @Test
    void noNewCaseOnceAModeratorDecidedOneAndOnlyOneReopenAfterAWithdrawal() {
        UUID moderator = moderator();
        // Declined: the buyer cannot open the same case again (it would re-hold the earnings and re-queue it).
        UUID declinedOrder = dispatchedOrder();
        UUID declined = sellerOrder(declinedOrder);
        BuyerCaseView first = cases.open(buyerUser, declined, "NOT_AS_DESCRIBED", "Wrong colour");
        cases.resolve(moderator, first.id(), "DECLINE", null, "Matches the listing photos");
        assertFalse(orders.detail(buyerUser, declinedOrder).sellerOrders().getFirst().canOpenCase());
        assertEquals("CASE_ALREADY_DECIDED", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, declined, "NOT_AS_DESCRIBED", "Still the wrong colour")).getReason());
        assertTrue(cases.openCases(moderator, null, null).items().stream().noneMatch(c -> c.sellerOrderId()
                .equals(declined)));

        // Partly refunded: also decided, even though money is still refundable.
        UUID refundedOrder = dispatchedOrder();
        UUID refunded = sellerOrder(refundedOrder);
        cases.resolve(moderator, cases.open(buyerUser, refunded, "DAMAGED", "Cracked").id(), "REFUND", 1000L, "Part");
        assertFalse(orders.detail(buyerUser, refundedOrder).sellerOrders().getFirst().canOpenCase());
        assertEquals("CASE_ALREADY_DECIDED", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, refunded, "OTHER", "Want the rest")).getReason());

        // Withdrawn: one more case is allowed (the seller may not have kept a promise), but not a third.
        UUID withdrawnOrder = dispatchedOrder();
        UUID withdrawn = sellerOrder(withdrawnOrder);
        cases.withdraw(buyerUser, cases.open(buyerUser, withdrawn, "NOT_RECEIVED", "Nothing yet").id());
        assertTrue(orders.detail(buyerUser, withdrawnOrder).sellerOrders().getFirst().canOpenCase());
        BuyerCaseView reopened = cases.open(buyerUser, withdrawn, "NOT_RECEIVED", "Still nothing");
        assertEquals("CASE_ALREADY_OPEN", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, withdrawn, "OTHER", "Again")).getReason());
        cases.withdraw(buyerUser, reopened.id());
        assertFalse(orders.detail(buyerUser, withdrawnOrder).sellerOrders().getFirst().canOpenCase());
        assertEquals("CASE_LIMIT_REACHED", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, withdrawn, "NOT_RECEIVED", "Third time")).getReason());
    }

    // ------------------------------------------------------------------ returns before delivery

    private boolean statusHistory(UUID sellerOrderId, String from, String to) {
        return jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM seller_order_status_history WHERE seller_order_id=? "
                + "AND from_status=? AND to_status=?)", Boolean.class, sellerOrderId, from, to);
    }

    @Test
    void aReturnCanOnlyBeRequestedOnceTheOrderIsDelivered() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        assertFalse(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canRequestReturn());
        assertEquals("RETURN_NOT_ELIGIBLE", assertThrows(ResponseStatusException.class,
                () -> orders.requestReturn(buyerUser, so, "DAMAGED", "Torn",
                        List.of(new OrderService.ReturnItemInput(itemOf(so), 1, "REFUND")), List.of())).getReason());
        assertEquals("DISPATCHED", soStatus(so));
        assertEquals(0L, jdbc.queryForObject("SELECT count(*) FROM return_requests WHERE seller_order_id=?", Long.class,
                so));
    }

    @Test
    void rejectingAReturnPutsTheOrderBackInTheStatusItHadWithAHistoryRow() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        orders.confirmDelivery(buyerUser, so);
        java.sql.Timestamp deliveredAt = jdbc.queryForObject("SELECT delivered_at FROM seller_orders WHERE id=?",
                java.sql.Timestamp.class, so);
        var request = orders.requestReturn(buyerUser, so, "DAMAGED", "Torn",
                List.of(new OrderService.ReturnItemInput(itemOf(so), 1, "REFUND")), List.of());
        sellerOrders.decideReturn(sellerUser, shopId, request.id(), false, "Not damaged in the photos");
        assertEquals("DELIVERED", soStatus(so));
        assertEquals(deliveredAt, jdbc.queryForObject("SELECT delivered_at FROM seller_orders WHERE id=?",
                java.sql.Timestamp.class, so));
        assertEquals("FULFILLED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        assertTrue(statusHistory(so, "RETURN_REQUESTED", "DELIVERED"));
        assertTrue(statusHistory(so, "DELIVERED", "RETURN_REQUESTED"));

        // An order that already had part of it returned goes back to PARTIALLY_RETURNED, not DELIVERED.
        UUID twoUnits = placeOrder(2);
        pay(twoUnits);
        UUID so2 = sellerOrder(twoUnits);
        sellerOrders.accept(sellerUser, shopId, so2);
        Shipment shipment = sellerOrders.createShipment(sellerUser, shopId, so2, new ShipmentInput("EXTERNAL",
                List.of(new ShipmentLineInput(itemOf(so2), 2)), List.of(), "Test Carrier", null, "TRK-2U", null, null));
        sellerOrders.dispatch(sellerUser, shopId, so2, shipment.id());
        orders.confirmDelivery(buyerUser, so2);
        var firstReturn = orders.requestReturn(buyerUser, so2, "DAMAGED", "One torn",
                List.of(new OrderService.ReturnItemInput(itemOf(so2), 1, "REFUND")), List.of());
        sellerOrders.decideReturn(sellerUser, shopId, firstReturn.id(), true, null);
        sellerOrders.receiveReturn(sellerUser, shopId, firstReturn.id(), null);
        assertEquals("PARTIALLY_RETURNED", soStatus(so2));
        var secondReturn = orders.requestReturn(buyerUser, so2, "CHANGED_MIND", "Other one too",
                List.of(new OrderService.ReturnItemInput(itemOf(so2), 1, "REFUND")), List.of());
        sellerOrders.decideReturn(sellerUser, shopId, secondReturn.id(), false, "Outside the returns policy");
        assertEquals("PARTIALLY_RETURNED", soStatus(so2));
        assertTrue(statusHistory(so2, "RETURN_REQUESTED", "PARTIALLY_RETURNED"));
    }

    @Test
    void rejectingAReturnRequestedBeforeDeliveryLetsTheOrderBeDeliveredAndClosesTheCaseWindow() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        // A return request on a dispatched, not yet delivered order, as the API used to accept.
        UUID returnId = UUID.randomUUID();
        jdbc.update("INSERT INTO return_requests(id,seller_order_id,customer_user_id,reason_code,description) "
                + "VALUES(?,?,?,'DAMAGED','Torn')", returnId, so, buyerUser);
        jdbc.update("INSERT INTO return_request_items(return_request_id,order_item_id,quantity,requested_resolution) "
                + "VALUES(?,?,1,'REFUND')", returnId, itemOf(so));
        jdbc.update("UPDATE seller_orders SET status='RETURN_REQUESTED' WHERE id=?", so);
        jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,to_status,reason,actor_user_id) "
                + "VALUES(?,'RETURN_REQUESTED','Customer return request',?)", so, buyerUser);

        sellerOrders.decideReturn(sellerUser, shopId, returnId, false, "Not damaged in the photos");
        // Never delivered: back to DISPATCHED, so delivery can still be confirmed and the case window starts then.
        assertEquals("DISPATCHED", soStatus(so));
        assertNull(jdbc.queryForObject("SELECT delivered_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class, so));
        assertTrue(statusHistory(so, "RETURN_REQUESTED", "DISPATCHED"));
        assertEquals("PARTIALLY_FULFILLED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class,
                orderId));
        assertTrue(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canConfirmDelivery());

        jdbc.update("UPDATE seller_orders SET dispatched_at=now()-interval '90 days' WHERE id=?", so);
        assertEquals(1, lifecycle.autoConfirmDeliveries());
        assertEquals("DELIVERED", soStatus(so));
        assertNotNull(jdbc.queryForObject("SELECT delivered_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class,
                so));
        jdbc.update("UPDATE seller_orders SET delivered_at=now()-interval '31 days' WHERE id=?", so);
        assertFalse(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canOpenCase());
        assertEquals("CASE_WINDOW_CLOSED", assertThrows(ResponseStatusException.class,
                () -> cases.open(buyerUser, so, "OTHER", "Months later")).getReason());
    }

    @Test
    void sellersWorkThroughTheirReturnsAndSeeThemInTheReport() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        orders.confirmDelivery(buyerUser, so);
        UUID photo = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,'OTHER','OWNER_ONLY','READY','image/jpeg')", photo, buyerUser,
                "k/" + photo);
        var request = orders.requestReturn(buyerUser, so, "DAMAGED", "Torn sleeve",
                List.of(new OrderService.ReturnItemInput(itemOf(so), 1, "REFUND")), List.of(photo));

        assertEquals(new SellerReturnService.SellerReturnCounts(1, 0, 0, 0, 0, 0),
                sellerReturns.counts(sellerUser, shopId));
        var toAnswer = sellerReturns.list(sellerUser, shopId, "to_answer", null, 10).items();
        assertEquals(1, toAnswer.size());
        var listed = toAnswer.getFirst();
        assertEquals(request.id(), listed.id());
        assertEquals(4000, listed.refundable().amountMinor()); // the item, not the delivery
        assertEquals(1, listed.photoCount());
        assertTrue(listed.photoUrls().isEmpty());
        assertEquals("Jacket", listed.items().getFirst().productName());
        assertEquals("M", listed.items().getFirst().variantLabel());
        assertNotNull(listed.deliveredAt());
        assertTrue(sellerReturns.list(sellerUser, shopId, "WAITING", null, 10).items().isEmpty());
        assertEquals("INVALID_RETURN_FILTER", assertThrows(ResponseStatusException.class,
                () -> sellerReturns.list(sellerUser, shopId, "NOPE", null, 10)).getReason());

        sellerOrders.decideReturn(sellerUser, shopId, request.id(), true, "Post it to 1 Test St");
        assertEquals("AWAITING_RETURN", sellerReturns.list(sellerUser, shopId, "WAITING", null, 10).items().getFirst()
                .status());
        assertEquals("INVALID_REFUND_AMOUNT", assertThrows(ResponseStatusException.class,
                () -> sellerOrders.receiveReturn(sellerUser, shopId, request.id(), -1L)).getReason());
        sellerOrders.receiveReturn(sellerUser, shopId, request.id(), 1500L);
        var done = sellerReturns.get(sellerUser, shopId, request.id());
        assertEquals("REFUNDED", done.status());
        assertEquals("Post it to 1 Test St", done.decisionReason());
        assertEquals(1500, done.refund().amount().amountMinor());
        assertEquals(3000, done.refundable().amountMinor()); // 45.00 paid, 15.00 given back
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_RETURN_UPDATE", "Return refunded"));
        assertEquals(new SellerReturnService.SellerReturnCounts(0, 0, 1, 0, 0, 0),
                sellerReturns.counts(sellerUser, shopId));

        // A replacement: the parcel arrives and no money moves, and the buyer isn't told otherwise.
        UUID so2 = sellerOrder(dispatchedOrder());
        orders.confirmDelivery(buyerUser, so2);
        var swap = orders.requestReturn(buyerUser, so2, "WRONG_ITEM", null,
                List.of(new OrderService.ReturnItemInput(itemOf(so2), 1, "REPLACEMENT")), List.of());
        sellerOrders.decideReturn(sellerUser, shopId, swap.id(), true, null);
        sellerOrders.receiveReturn(sellerUser, shopId, swap.id(), null);
        var swapped = sellerReturns.get(sellerUser, shopId, swap.id());
        assertEquals("CLOSED", swapped.status());
        assertNull(swapped.refundable());
        assertNull(swapped.refund());
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_RETURN_UPDATE", "Return received"));
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_RETURN_UPDATE", "Return refunded"));

        // Newest first, one page at a time.
        var first = sellerReturns.list(sellerUser, shopId, "FINISHED", null, 1);
        assertEquals(swap.id(), first.items().getFirst().id());
        var second = sellerReturns.list(sellerUser, shopId, "FINISHED", first.nextCursor(), 1);
        assertEquals(request.id(), second.items().getFirst().id());
        assertNull(second.nextCursor());

        var report = sellerReports.returns(sellerUser, shopId, 7, "Europe/London");
        assertEquals(2, report.requested().total());
        assertEquals(0, report.problems().total());
        assertEquals(1500, report.refunded().getFirst().sales().total());
        // Two orders of 45.00, and what was given back is no longer earned.
        assertEquals(7500, sellerReports.money(sellerUser, shopId, 7, "UTC").earned().getFirst().sales().total());
        assertEquals(List.of("DAMAGED", "WRONG_ITEM"), report.reasons().stream().map(r -> r.reasonCode()).toList());

        // Nobody else's returns: not another shop's seller, nor the buyer.
        UUID stranger = user("pay-returns-stranger");
        for (UUID other : List.of(stranger, buyerUser)) {
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> sellerReturns.get(other, shopId, request.id())).getStatusCode().value());
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> sellerReports.returns(other, shopId, 7, null)).getStatusCode().value());
        }
        UUID otherShop = sellers.createShop(sellerUser, sellerId, "Second Shop", "Another", marketCountryId).shop().id();
        assertEquals("RETURN_NOT_FOUND", assertThrows(ResponseStatusException.class,
                () -> sellerReturns.get(sellerUser, otherShop, request.id())).getReason());
    }

    private UUID placeOrderWithCode(String code) {
        carts.add(buyerUser, variantId, 1, marketCountryId, "USD");
        var address = carts.createAddress(buyerUser, new AddressInput(marketCountryId, "9 Buyer Rd", null, "Town", null,
                "10001"));
        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(marketCountryId, "USD", address.id(), "Buyer", null,
                Map.of(shopId, "METHOD:" + methodId), List.of(code)));
        return checkout.place(buyerUser, quote.checkoutSessionId(), quote.paymentMethods().getFirst().optionKey()).orderId();
    }

    @Test
    void sellersSeeHowTheirDiscountCodesAreUsed() {
        jdbc.update("UPDATE inventory_items SET quantity_on_hand=50 WHERE variant_id=?", variantId);
        Instant start = Instant.now().minusSeconds(60);
        Instant end = Instant.now().plusSeconds(86400);
        for (DiscountCodeInput code : List.of(
                new DiscountCodeInput("TEN", "PERCENTAGE", new BigDecimal("10"), null, null, null, null, start, end),
                new DiscountCodeInput("FREEDEL", "FREE_SHIPPING", null, null, null, null, null, start, end),
                new DiscountCodeInput("UNUSED", "PERCENTAGE", new BigDecimal("5"), null, null, null, null, start, end))) {
            discounts.create(sellerUser, shopId, code);
        }
        pay(placeOrderWithCode("TEN"));
        UUID older = placeOrderWithCode("TEN");
        pay(older);
        jdbc.update("UPDATE seller_orders SET created_at=now()-interval '10 days' WHERE order_id=?", older);
        pay(placeOrderWithCode("FREEDEL"));
        pay(placeOrder(1)); // without a code
        UUID cancelled = placeOrderWithCode("TEN");
        pay(cancelled);
        jdbc.update("UPDATE seller_orders SET status='CANCELLED' WHERE order_id=?", cancelled);
        placeOrderWithCode("TEN"); // never paid

        var report = sellerReports.codes(sellerUser, shopId, 7, "Europe/London");
        assertEquals(2, report.orders().total());
        assertEquals(1, report.orders().previousTotal());
        assertEquals(400, report.moneyOff().getFirst().sales().total());
        assertEquals(400, report.moneyOff().getFirst().sales().previousTotal());
        // Codes nobody used are left out; what was sold counts from the day a code was made.
        assertEquals(List.of("FREEDEL", "TEN"), report.codes().stream().map(c -> c.code()).toList());
        var free = report.codes().get(0);
        assertEquals(1, free.orders());
        assertEquals(4000, free.totals().getFirst().sold().amountMinor()); // delivery was free
        assertEquals(0, free.totals().getFirst().moneyOff().amountMinor());
        var ten = report.codes().get(1);
        assertEquals(1, ten.orders());
        assertEquals(8200, ten.totals().getFirst().sold().amountMinor()); // twice 40.00 less 4.00, and 5.00 delivery
        assertEquals(800, ten.totals().getFirst().moneyOff().amountMinor());

        // Someone who handles orders but not the money sees how often, not how much.
        UUID helper = user("pay-codes-helper");
        UUID business = businessWith(sellerUser, helper, "LISTING_MANAGER");
        UUID editor = user("pay-codes-editor");
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,invited_by_user_id,"
                + "updated_by_user_id,accepted_at) VALUES(?,?,'EDITOR',?,?,now())", business, editor, sellerUser, sellerUser);
        jdbc.update("UPDATE marketplace_sellers SET seller_type='BUSINESS',owner_user_id=NULL,business_account_id=? "
                + "WHERE id=?", business, sellerId);
        var limited = sellerReports.codes(helper, shopId, 7, null);
        assertEquals(2, limited.orders().total());
        assertTrue(limited.moneyOff().isEmpty());
        assertTrue(limited.codes().stream().allMatch(c -> c.totals().isEmpty()));
        assertEquals("SELLER_PERMISSION_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> sellerReports.codes(editor, shopId, 7, null)).getReason());
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> sellerReports.codes(buyerUser, shopId, 7, null)).getStatusCode().value());
    }

    @Test
    void sellersSeeOpenProblemsApartFromClosedOnesAndWhoOpenedThem() {
        UUID so = sellerOrder(dispatchedOrder());
        BuyerCaseView opened = cases.open(buyerUser, so, "NOT_RECEIVED", "Nothing came");
        assertEquals(opened.id(), cases.shopCases(sellerUser, shopId, "OPEN", null, 10).items().getFirst().id());
        assertTrue(cases.shopCases(sellerUser, shopId, "CLOSED", null, 10).items().isEmpty());
        assertEquals("INVALID_CASE_FILTER", assertThrows(ResponseStatusException.class,
                () -> cases.shopCases(sellerUser, shopId, "NOPE", null, 10)).getReason());
        assertEquals(new SellerReturnService.SellerReturnCounts(0, 0, 0, 1, 1, 0),
                sellerReturns.counts(sellerUser, shopId));
        BuyerCaseView seen = cases.shopCase(sellerUser, shopId, opened.id());
        assertEquals(jdbc.queryForObject("SELECT display_name FROM profiles WHERE id=?", String.class, buyerUser),
                seen.customerDisplayName());
        cases.respond(sellerUser, shopId, opened.id(), "It was delivered, here is the tracking");
        assertEquals(new SellerReturnService.SellerReturnCounts(0, 0, 0, 0, 1, 0),
                sellerReturns.counts(sellerUser, shopId));
        cases.withdraw(buyerUser, opened.id());
        assertEquals(1, cases.shopCases(sellerUser, shopId, "CLOSED", null, 10).items().size());
        assertEquals(1, sellerReports.returns(sellerUser, shopId, 7, null).problems().total());
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> cases.shopCase(buyerUser, shopId, opened.id())).getStatusCode().value());
    }

    // ------------------------------------------------------------------ tax reversals

    @Test
    void succeededRefundsAreFiledAsTaxReversalsAfterTheOrderTransaction() {
        platformLiableTax(); // only platform-liable orders are filed in the platform's tax account
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        jdbc.update("INSERT INTO tax_calculations(order_id,provider_key,provider_calculation_id,currency_code,"
                + "total_tax_minor,status,committed_at) VALUES(?,?,'taxcalc_1','USD',0,'COMMITTED',now())", orderId,
                RecordingTaxProvider.KEY);
        UUID refundId = lifecycle.refundSellerOrder(so, 700, "GOODWILL", null, "tax-reversal:1");
        assertEquals(0, taxes.recordReversals()); // the order's transaction is not filed yet
        assertEquals(1, taxes.recordPaidTransactions());

        taxProvider.failReversals = true;
        assertEquals(0, taxes.recordReversals());
        assertEquals(1, jdbc.queryForObject("SELECT attempts FROM tax_transaction_reversals WHERE refund_id=?",
                Integer.class, refundId));
        taxProvider.failReversals = false;
        assertEquals(1, taxes.recordReversals());
        assertEquals(1, taxProvider.reversals.size());
        Object[] reversal = taxProvider.reversals.getFirst();
        assertEquals("tax_txn_taxcalc_1", reversal[0]);
        assertEquals("refund-" + refundId, reversal[1]);
        assertEquals(700L, reversal[2]);
        assertEquals("RECORDED", jdbc.queryForObject("SELECT status FROM tax_transaction_reversals WHERE refund_id=?",
                String.class, refundId));
        assertEquals(0, taxes.recordReversals());
        assertEquals(1, taxProvider.reversals.size());
    }

    // ------------------------------------------------------------------ shop overhaul fixes

    private String soStatus(UUID sellerOrderId) {
        return jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, sellerOrderId);
    }

    private UUID onlyShipment(UUID sellerOrderId) {
        return jdbc.queryForObject("SELECT id FROM shipments WHERE seller_order_id=? ORDER BY created_at LIMIT 1",
                UUID.class, sellerOrderId);
    }

    @Test
    void aFailedCarrierParcelIsNeverDeliveredOrPaidAndCanBeReshipped() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        UUID first = onlyShipment(so);
        jdbc.update("UPDATE shipments SET provider_key='SHIPPO' WHERE id=?", first); // carrier-tracked parcel
        sellerOrders.applyTrackingUpdate(new TrackingUpdate("TRK-1", "Test Carrier", "FAILURE", List.of()));

        assertEquals("FAILED", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?", String.class, first));
        assertEquals("PROCESSING", soStatus(so)); // not delivered; its items are unshipped again
        assertNull(jdbc.queryForObject("SELECT delivered_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class, so));
        assertNull(jdbc.queryForObject("SELECT dispatched_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class, so));
        assertEquals(0, lifecycle.autoConfirmDeliveries());
        assertEquals(0, lifecycle.releaseDueEarnings());
        assertEquals(4500, balance("SELLER.PENDING"));

        // The seller reships the item; only a carrier-confirmed delivery makes the order DELIVERED.
        UUID itemId = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, so);
        Shipment second = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("EXTERNAL",
                List.of(new ShipmentLineInput(itemId, 1)), List.of(), "Test Carrier", null, "TRK-2", null, null));
        jdbc.update("UPDATE shipments SET provider_key='SHIPPO' WHERE id=?", second.id());
        sellerOrders.dispatch(sellerUser, shopId, so, second.id());
        assertEquals("DISPATCHED", soStatus(so));
        sellerOrders.applyTrackingUpdate(new TrackingUpdate("TRK-2", "Test Carrier", "DELIVERED", List.of()));
        assertEquals("DELIVERED", soStatus(so));
        assertNotNull(jdbc.queryForObject("SELECT delivered_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class, so));
    }

    @Test
    void aParcelReturnedToTheSellerLetsTheSellerCancelAndRefundInsteadOfBeingPaid() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        sellerOrders.addTrackingEvent(sellerUser, shopId, so, onlyShipment(so), "RETURNED", "Back at the shop");
        assertEquals("RETURNED_TO_SENDER", jdbc.queryForObject("SELECT status FROM shipments WHERE seller_order_id=?",
                String.class, so));
        assertEquals("PROCESSING", soStatus(so));
        assertEquals(0, lifecycle.releaseDueEarnings());

        sellerOrders.cancel(sellerUser, shopId, so, "cannot reship");
        assertEquals("CANCELLED", soStatus(so));
        assertEquals(4500L, provider.refundAmountByKey.get("refund-so-cancel:" + so));
        assertEquals(0, balance("SELLER.PENDING"));
    }

    @Test
    void aSellerReportedDeliveryOfAnUntrackedParcelDoesNotStartTheShortHold() {
        UUID orderId = dispatchedOrder(); // manual carrier
        UUID so = sellerOrder(orderId);
        UUID shipment = onlyShipment(so);
        sellerOrders.addTrackingEvent(sellerUser, shopId, so, shipment, "DELIVERED", null);
        assertEquals("DELIVERED", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?", String.class,
                shipment));
        assertEquals("DISPATCHED", soStatus(so)); // the buyer still has to confirm
        assertNull(jdbc.queryForObject("SELECT delivered_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class, so));

        // Past the 7-day hold, but the untracked window (45 + 7 days) still applies.
        jdbc.update("UPDATE seller_orders SET dispatched_at=now()-interval '10 days' WHERE id=?", so);
        assertEquals(0, lifecycle.releaseDueEarnings());
        assertEquals(0, lifecycle.autoConfirmDeliveries());
        assertEquals(4500, balance("SELLER.PENDING"));

        // The buyer's confirmation starts the normal hold.
        orders.confirmDelivery(buyerUser, so);
        assertEquals("DELIVERED", soStatus(so));
        deliveredDaysAgo(so, 8);
        jdbc.update("UPDATE seller_orders SET funds_release_eligible_at=NULL WHERE id=?", so);
        assertEquals(1, lifecycle.releaseDueEarnings());
    }

    @Test
    void aSuspendedSellerIsNotPaidUntilReinstatedAndNothingIsCancelled() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        deliveredDaysAgo(so, 8);
        UUID moderator = moderator();
        admin.moderateSeller(moderator, sellerId, "SUSPEND", "Fraud review");

        assertEquals(0, lifecycle.releaseDueEarnings()); // release waits
        assertEquals(4500, balance("SELLER.PENDING"));

        // An admin early release while suspended: the payout waits as a visible BLOCKED payout.
        lifecycle.releaseSellerOrder(so);
        assertEquals("BLOCKED", jdbc.queryForObject("SELECT status FROM marketplace_payouts", String.class));
        assertEquals("SELLER_NOT_ACTIVE", jdbc.queryForObject("SELECT blocked_reason FROM marketplace_payouts",
                String.class));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
        assertEquals(0, notifications(sellerUser, "MARKETPLACE_ACCOUNT_ACTION_REQUIRED", "Payout on hold"));

        admin.moderateSeller(moderator, sellerId, "REINSTATE", "Cleared");
        lifecycle.retryBlockedPayouts();
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM marketplace_payouts", String.class));
        assertEquals(4500, balance("SELLER.RESERVED"));

        // Suspended again before the transfer went out: it waits, PENDING, and is not cancelled.
        admin.moderateSeller(moderator, sellerId, "SUSPEND", "Second review");
        assertEquals(0, lifecycle.processPendingTransfers());
        assertEquals(0, provider.transferCalls.get());
        assertEquals("PENDING", jdbc.queryForObject("SELECT status FROM seller_transfers", String.class));

        admin.moderateSeller(moderator, sellerId, "REINSTATE", "Cleared again");
        // A payout account that is no longer verified also holds the transfer.
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='SUSPENDED',status_reason='test' WHERE id=?",
                payeeAccountId);
        assertEquals(0, lifecycle.processPendingTransfers());
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='VERIFIED',status_reason=NULL WHERE id=?",
                payeeAccountId);
        assertEquals(1, lifecycle.processPendingTransfers());
        assertEquals(1, provider.transferCalls.get());
        assertEquals(0, balance("SELLER.RESERVED"));
    }

    @Test
    void shippingTaxIsChargedToTheBuyerNotOnlyFiled() {
        jdbc.update("UPDATE tax_provider_configurations SET provider_key=?,non_secret_configuration='{}'::jsonb "
                + "WHERE country_id=?", TenPercentTaxProvider.KEY, marketCountryId);
        CheckoutQuote quote = quote(1); // item 4000 + shipping 500, both taxed at 10%
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());

        long charged = quote.groups().stream().mapToLong(g -> g.tax().amountMinor()).sum();
        long calculated = jdbc.queryForObject("SELECT total_tax_minor FROM tax_calculations WHERE checkout_session_id=?",
                Long.class, quote.checkoutSessionId());
        assertEquals(450, calculated);
        assertEquals(calculated, charged);
        assertEquals(450, quote.totals().tax().amountMinor());
        assertEquals(4950, quote.totals().total().amountMinor());

        UUID orderId = checkout.place(buyerUser, quote.checkoutSessionId(),
                quote.paymentMethods().getFirst().optionKey()).orderId();
        assertEquals(450L, jdbc.queryForObject("SELECT tax_amount_minor FROM seller_orders WHERE order_id=?",
                Long.class, orderId));
        assertEquals(4950L, jdbc.queryForObject("SELECT amount_minor FROM marketplace_payments WHERE order_id=?",
                Long.class, orderId));
    }

    @Test
    void aFailingNotificationNeverRollsBackTheCallersWork() {
        new TransactionTemplate(transactionManager).executeWithoutResult(s -> {
            jdbc.update("UPDATE shops SET description='kept after a failed notification' WHERE id=?", shopId);
            // An unknown type makes the notification insert fail in the database.
            shopSupport.notify(buyerUser, "NOT_A_NOTIFICATION_TYPE", "Broken", "Broken", "SHOP", null,
                    "broken:" + UUID.randomUUID());
            shopSupport.notify(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Sent after commit", "Body", "SHOP", null,
                    "after-commit:" + UUID.randomUUID());
            jdbc.update("UPDATE shops SET name='Pay Shop Renamed' WHERE id=?", shopId); // still usable
            assertEquals(0, notifications(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Sent after commit"));
        });
        assertEquals("kept after a failed notification", jdbc.queryForObject("SELECT description FROM shops WHERE id=?",
                String.class, shopId));
        assertEquals("Pay Shop Renamed", jdbc.queryForObject("SELECT name FROM shops WHERE id=?", String.class, shopId));
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Sent after commit"));

        // Work that rolls back sends nothing.
        assertThrows(IllegalStateException.class, () -> new TransactionTemplate(transactionManager)
                .executeWithoutResult(s -> {
                    shopSupport.notify(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Rolled back", "Body", "SHOP", null,
                            "rolled-back:" + UUID.randomUUID());
                    throw new IllegalStateException("caller failed");
                }));
        assertEquals(0, notifications(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Rolled back"));
    }

    @Test
    void aReversalWhoseAnswerIsLostKeepsTheRefundAndIsResentWithTheSameKey() {
        tenPercentCommission();
        UUID orderId = placeOrder(1); // gross 4500, commission 450, net 4050
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        provider.reversalTransportErrors.set(1); // reversed at the provider, answer lost
        sellerOrders.cancel(sellerUser, shopId, so, null); // must not throw or roll back the refund

        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT status FROM marketplace_refunds", String.class));
        assertEquals("PENDING", jdbc.queryForObject("SELECT transfer_reversal_status FROM marketplace_refunds",
                String.class));
        assertEquals(4050L, jdbc.queryForObject("SELECT transfer_reversal_amount_minor FROM marketplace_refunds",
                Long.class));
        assertEquals("CANCELLED", soStatus(so));
        assertEquals(-4050, balance("SELLER.PAYABLE")); // not booked yet

        assertEquals(1, lifecycle.retryUncertainReversals());
        assertEquals(0, lifecycle.retryUncertainReversals());
        assertEquals(2, provider.reversalCalls.get());
        assertEquals(1, provider.reversalAmountByKey.size()); // one key, one reversal at the provider
        assertEquals(4050L, provider.reversalAmountByKey.get("reversal-so-cancel:" + so));
        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT transfer_reversal_status FROM marketplace_refunds",
                String.class));
        assertEquals("REVERSED", jdbc.queryForObject("SELECT status FROM seller_transfers", String.class));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE event_type='TRANSFER_REVERSAL'", Integer.class));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("PLATFORM.CASH"));
    }

    @Test
    void aReversalWhoseAnswerIsLostIsSettledByTheProvidersTransferWebhook() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        String transfer = jdbc.queryForObject("SELECT provider_transfer_id FROM seller_transfers", String.class);
        provider.reversalTransportErrors.set(1);
        sellerOrders.cancel(sellerUser, shopId, so, null);

        provider.registerEvent("evt_tr_rev", "transfer.reversed", null, Map.of("id", transfer,
                "amount_reversed", 4500));
        payments.handleWebhook("evt_tr_rev", "valid");
        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT transfer_reversal_status FROM marketplace_refunds",
                String.class));
        assertEquals(0, lifecycle.retryUncertainReversals()); // booked once, by the webhook
        assertEquals(1, provider.reversalCalls.get());
        assertEquals(0, balance("SELLER.PAYABLE"));
    }

    @Test
    void aRefundWhoseCallFailsInTransitIsKeptPendingAndMatchedByItsWebhook() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        provider.refundTransportErrors.set(1); // refunded at the provider, network error on the way back
        sellerOrders.cancel(sellerUser, shopId, so, "out of stock");

        assertEquals("PENDING", jdbc.queryForObject("SELECT status FROM marketplace_refunds", String.class));
        assertEquals("so-cancel:" + so, jdbc.queryForObject("SELECT idempotency_key FROM marketplace_refunds",
                String.class));
        assertNull(jdbc.queryForObject("SELECT provider_refund_id FROM marketplace_refunds", String.class));

        provider.registerEvent("evt_lost_refund", "charge.refund.updated", null, Map.of("id", "re_from_webhook",
                "status", "succeeded", "amount", 4500, "payment_intent", "pi_" + checkoutId(orderId)));
        payments.handleWebhook("evt_lost_refund", "valid");
        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT status FROM marketplace_refunds", String.class));
        assertEquals("re_from_webhook", jdbc.queryForObject("SELECT provider_refund_id FROM marketplace_refunds",
                String.class));
        assertEquals(0, lifecycle.retryUncertainRefunds());
        assertEquals(1, provider.refundCalls.get());
        assertEquals(0, balance("SELLER.PENDING"));
    }

    @Test
    void theHostedCheckoutOutlivesStripesMinimumAndStockOutlivesTheCheckout() {
        Instant before = Instant.now();
        UUID orderId = placeOrder(1);
        Instant expires = provider.checkoutExpiries.getFirst();
        assertTrue(!expires.isBefore(before.plus(java.time.Duration.ofMinutes(31))), () -> "expires " + expires);
        Instant held = jdbc.queryForObject("SELECT min(r.expires_at) FROM inventory_reservations r JOIN orders o "
                + "ON o.checkout_session_id=r.checkout_session_id WHERE o.id=?", java.sql.Timestamp.class, orderId)
                .toInstant();
        // The database keeps microseconds.
        assertTrue(held.plusMillis(1).isAfter(expires.plus(ShopProperties.RESERVATION_GRACE)), () -> "held " + held);

        ShopProperties longer = new ShopProperties(null, false, java.time.Duration.ofMinutes(60), null, null, null,
                null, null, null, null, null, null, null, null);
        assertEquals(java.time.Duration.ofMinutes(60), longer.hostedCheckoutTtl());
        ShopProperties shorter = new ShopProperties(null, false, java.time.Duration.ofMinutes(10), null, null, null,
                null, null, null, null, null, null, null, null);
        assertEquals(java.time.Duration.ofMinutes(31), shorter.hostedCheckoutTtl());
        assertEquals(java.time.Duration.ofMinutes(36), shorter.reservationHold());
    }

    // ------------------------------------------------------------------ community targeting

    private UUID community(String slug, UUID origin, UUID destination) {
        return jdbc.queryForObject("INSERT INTO communities(name,slug,origin_country_id,destination_country_id) "
                + "VALUES(?,?,?,?) ON CONFLICT (origin_country_id,destination_country_id) DO UPDATE SET is_active=true "
                + "RETURNING id", UUID.class, "Community " + slug, slug + "-" + UUID.randomUUID(), origin, destination);
    }

    @Test
    void shopsMarketToCommunitiesAndBuyersCanFilterByThem() {
        UUID home = community("shop-home", otherCountryId, marketCountryId);
        UUID other = community("shop-other", marketCountryId, otherCountryId);
        assertEquals("HOME_COMMUNITY_MEMBERSHIP_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> shopCommunities.replace(sellerUser, shopId, List.of(other), home)).getReason());
        jdbc.update("INSERT INTO community_memberships(community_id,user_id) VALUES(?,?)", home, sellerUser);
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> shopCommunities.replace(buyerUser, shopId, List.of(other), null)).getStatusCode().value());
        assertEquals("COMMUNITY_NOT_AVAILABLE", assertThrows(ResponseStatusException.class,
                () -> shopCommunities.replace(sellerUser, shopId, List.of(UUID.randomUUID()), null)).getReason());
        jdbc.update("INSERT INTO community_memberships(community_id,user_id) VALUES(?,?)", other, sellerUser);
        // Both are secondary memberships here, so marketing to them is a premium right.
        grantPremium(sellerUser);

        var saved = shopCommunities.replace(sellerUser, shopId, List.of(other), home);
        assertEquals(List.of(home, other), saved.stream().map(c -> c.communityId()).toList());
        assertTrue(saved.getFirst().home());
        assertEquals(saved, catalog.shop(buyerUser, shopId).communities());

        SearchFilters inHome = new SearchFilters(marketCountryId, "USD", null, null, null, List.of(), null, null, null,
                Map.of(), false, null, home);
        assertEquals(1, catalog.search(buyerUser, inHome, null, null).items().size());
        shopCommunities.replace(sellerUser, shopId, List.of(other), null);
        assertTrue(catalog.search(buyerUser, inHome, null, null).items().isEmpty());
        // Without a community filter discovery is unchanged.
        assertEquals(1, catalog.search(buyerUser, new SearchFilters(marketCountryId, "USD", null, null, null,
                List.of(), null, null, null, Map.of(), false, null, null), null, null).items().size());
    }

    @Test
    void aCommunityThatIsSwitchedOffStaysWithTheShopWhenTheSellerSaves() {
        UUID home = community("shop-off-home", otherCountryId, marketCountryId);
        UUID other = community("shop-off-other", marketCountryId, otherCountryId);
        jdbc.update("INSERT INTO community_memberships(community_id,user_id) VALUES(?,?),(?,?)", home, sellerUser, other,
                sellerUser);
        grantPremium(sellerUser);
        shopCommunities.replace(sellerUser, shopId, List.of(other), home);

        jdbc.update("UPDATE communities SET is_active=false WHERE id=?", home);
        // The seller sees and saves only the other one, and nothing is chosen as home.
        assertEquals(List.of(other), shopCommunities.replace(sellerUser, shopId, List.of(other), null).stream()
                .map(c -> c.communityId()).toList());
        jdbc.update("UPDATE communities SET is_active=true WHERE id=?", home);
        var back = shopCommunities.communities(shopId);
        assertEquals(List.of(home, other), back.stream().map(c -> c.communityId()).toList());
        assertTrue(back.getFirst().home());

        // A home chosen in the meantime wins.
        jdbc.update("UPDATE communities SET is_active=false WHERE id=?", home);
        shopCommunities.replace(sellerUser, shopId, List.of(other), other);
        jdbc.update("UPDATE communities SET is_active=true WHERE id=?", home);
        assertEquals(List.of(other, home), shopCommunities.communities(shopId).stream().map(c -> c.communityId()).toList());
        // While it is on, leaving it out takes it away.
        assertEquals(1, shopCommunities.replace(sellerUser, shopId, List.of(other), other).size());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM shop_communities WHERE shop_id=?", Integer.class, shopId));
    }

    // ------------------------------------------------------------------ order lifecycle fixes

    private UUID itemOf(UUID sellerOrderId) {
        return jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, sellerOrderId);
    }

    private void shipByPassed(UUID sellerOrderId, String ago) {
        jdbc.update("UPDATE seller_orders SET ship_by_at=now()-?::interval WHERE id=?", ago, sellerOrderId);
    }

    private Shipment externalShipment(UUID so, int quantity, String tracking) {
        return sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("EXTERNAL",
                List.of(new ShipmentLineInput(itemOf(so), quantity)), List.of(), "Test Carrier", null, tracking, null,
                null));
    }

    @Test
    void aPaidSellerOrderMustShipWithinTheShopsHandlingTimePlusGrace() {
        UUID orderId = placeOrder(1);
        UUID so = sellerOrder(orderId);
        assertNull(jdbc.queryForObject("SELECT ship_by_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class, so));
        pay(orderId);
        // The shop's profile allows up to 3 handling days; the default grace is one day.
        Instant shipBy = jdbc.queryForObject("SELECT ship_by_at FROM seller_orders WHERE id=?",
                java.sql.Timestamp.class, so).toInstant();
        Instant expected = Instant.now().plus(java.time.Duration.ofDays(4));
        assertTrue(Math.abs(java.time.Duration.between(expected, shipBy).toMinutes()) < 5, () -> "ship by " + shipBy);
        SellerOrderView view = orders.detail(buyerUser, orderId).sellerOrders().getFirst();
        assertEquals(shipBy.truncatedTo(java.time.temporal.ChronoUnit.SECONDS),
                view.shipBy().truncatedTo(java.time.temporal.ChronoUnit.SECONDS));
        assertFalse(view.canCancelUnshipped());
        assertEquals("NONE", view.refundStatus());
        assertNotNull(sellerOrders.detail(sellerUser, shopId, so).shipBy());
        assertNotNull(sellerOrders.list(sellerUser, shopId, null, null, null, null).items().getFirst().shipBy());
        // Before the deadline the buyer cannot cancel a paid order.
        assertEquals("SELLER_ORDER_NOT_CANCELLABLE", assertThrows(ResponseStatusException.class,
                () -> fulfilment.buyerCancelUndispatched(buyerUser, so)).getReason());
    }

    @Test
    void theBuyerCancelsAnUnshippedOrderPastItsShipByDateAndIsRefundedInFull() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        sellerOrders.accept(sellerUser, shopId, so);
        shipByPassed(so, "1 hour");
        assertTrue(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canCancelUnshipped());
        UUID stranger = user("pay-cancel-stranger");
        assertEquals(404, assertThrows(ResponseStatusException.class,
                () -> fulfilment.buyerCancelUndispatched(stranger, so)).getStatusCode().value());

        fulfilment.buyerCancelUndispatched(buyerUser, so);
        assertEquals("CANCELLED", soStatus(so));
        assertEquals(4500L, provider.refundAmountByKey.get("refund-ship-by-cancel:" + so + ":1"));
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT refund_status FROM seller_orders WHERE id=?", String.class,
                so));
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId));
        assertEquals(0, balance("SELLER.PENDING"));
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Order cancelled"));
        assertEquals(1, notifications(sellerUser, "MARKETPLACE_ORDER_UPDATE", "Order cancelled"));
        assertFalse(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canCancelUnshipped());
        assertEquals("SELLER_ORDER_NOT_CANCELLABLE", assertThrows(ResponseStatusException.class,
                () -> fulfilment.buyerCancelUndispatched(buyerUser, so)).getReason());
        assertEquals("SELLER_ORDER_NOT_SHIPPABLE", assertThrows(ResponseStatusException.class,
                () -> externalShipment(so, 1, "TRK-LATE")).getReason());
        assertEquals(1, provider.refundCalls.get());
    }

    @Test
    void overdueUnshippedOrdersAreCancelledAndRefundedAutomatically() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        UUID shippedOrder = dispatchedOrder();
        shipByPassed(so, "6 days");
        shipByPassed(sellerOrder(shippedOrder), "30 days"); // dispatched in time: never cancelled
        assertEquals(0, fulfilment.autoCancelOverdue()); // default: 7 days after the ship-by date
        shipByPassed(so, "8 days");
        assertEquals(1, fulfilment.autoCancelOverdue());
        assertEquals("CANCELLED", soStatus(so));
        assertEquals(4500L, provider.refundAmountByKey.get("refund-ship-by-cancel:" + so + ":1"));
        assertEquals(1, notifications(buyerUser, "MARKETPLACE_ORDER_UPDATE", "Order cancelled automatically"));
        assertEquals(1, notifications(sellerUser, "MARKETPLACE_ORDER_UPDATE", "Order cancelled"));
        assertEquals(0, fulfilment.autoCancelOverdue());
        assertEquals("DISPATCHED", soStatus(sellerOrder(shippedOrder)));
        assertEquals(1, provider.refundCalls.get());
    }

    @Test
    void aShipmentWaitingForItsLabelIsNotDispatchedAndCanBeCancelled() {
        fakeShippo.enabled = true;
        fakeShippo.reset();
        try {
            UUID orderId = placeOrder(1);
            pay(orderId);
            UUID so = sellerOrder(orderId);
            sellerOrders.accept(sellerUser, shopId, so);
            // "Get label rates" creates a SHIPPO shipment first; it holds the item but dispatches nothing.
            Shipment pending = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("SHIPPO",
                    List.of(new ShipmentLineInput(itemOf(so), 1)), List.of(), null, null, null, null, null));
            assertEquals("LABEL_PENDING", pending.status());
            assertEquals("ACCEPTED", soStatus(so));
            assertNull(jdbc.queryForObject("SELECT dispatched_at FROM seller_orders WHERE id=?",
                    java.sql.Timestamp.class, so));
            assertEquals("SHIPMENT_EXCEEDS_UNSHIPPED", assertThrows(ResponseStatusException.class,
                    () -> externalShipment(so, 1, "TRK-X")).getReason());

            // The abandoned rate lookup is cancelled; the item can be shipped another way.
            var afterCancel = sellerOrders.cancelShipment(sellerUser, shopId, so, pending.id());
            assertEquals("ACCEPTED", afterCancel.status());
            assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?", String.class,
                    pending.id()));
            assertEquals("SHIPMENT_NOT_CANCELLABLE", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.cancelShipment(sellerUser, shopId, so, pending.id())).getReason());

            // A bought label dispatches; it must be voided before the shipment can be cancelled.
            Shipment labelled = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("SHIPPO",
                    List.of(new ShipmentLineInput(itemOf(so), 1)), List.of(), null, null, null, null, null));
            String currency = jdbc.queryForObject("SELECT currency_code FROM seller_orders WHERE id=?", String.class, so);
            offer(labelled.id(), "rate-l", 450, currency, "+1 hour");
            sellerOrders.buyLabel(sellerUser, shopId, so, labelled.id(), "rate-l");
            assertEquals("DISPATCHED", soStatus(so));
            assertEquals("LABEL_VOID_REQUIRED", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.cancelShipment(sellerUser, shopId, so, labelled.id())).getReason());
            sellerOrders.voidLabel(sellerUser, shopId, so, labelled.id());
            assertEquals("PROCESSING", soStatus(so)); // without its label nothing is dispatched
            assertNull(jdbc.queryForObject("SELECT dispatched_at FROM seller_orders WHERE id=?",
                    java.sql.Timestamp.class, so));
            assertEquals("PROCESSING", sellerOrders.cancelShipment(sellerUser, shopId, so, labelled.id()).status());

            // Another shop cannot cancel this shop's shipments.
            UUID otherUser = user("pay-other-canceller");
            UUID otherSeller = sellers.createSeller(otherUser, "INDIVIDUAL", null, marketCountryId, "Other Legal",
                    "Other Display").id();
            UUID otherShop = sellers.createShop(otherUser, otherSeller, "Other Shop 2", "Another shop",
                    marketCountryId).shop().id();
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.cancelShipment(otherUser, otherShop, so, labelled.id())).getStatusCode().value());
        } finally {
            fakeShippo.enabled = false;
        }
    }

    @Test
    void anAbandonedLabelLookupNeverStopsTheBuyerCancellingAnOverdueOrder() {
        fakeShippo.enabled = true;
        fakeShippo.reset();
        try {
            UUID orderId = placeOrder(1);
            pay(orderId);
            UUID so = sellerOrder(orderId);
            Shipment pending = sellerOrders.createShipment(sellerUser, shopId, so, new ShipmentInput("SHIPPO",
                    List.of(new ShipmentLineInput(itemOf(so), 1)), List.of(), null, null, null, null, null));
            shipByPassed(so, "1 hour");
            assertTrue(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canCancelUnshipped());
            fulfilment.buyerCancelUndispatched(buyerUser, so);
            assertEquals("CANCELLED", soStatus(so));
            assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM shipments WHERE id=?", String.class,
                    pending.id()));
            assertEquals(4500L, provider.refundAmountByKey.get("refund-ship-by-cancel:" + so + ":1"));
            // The cancelled order's pending shipment can no longer get a label.
            String currency = jdbc.queryForObject("SELECT currency_code FROM seller_orders WHERE id=?", String.class, so);
            offer(pending.id(), "rate-late", 450, currency, "+1 hour");
            assertEquals("SHIPMENT_CANCELLED", assertThrows(ResponseStatusException.class,
                    () -> sellerOrders.buyLabel(sellerUser, shopId, so, pending.id(), "rate-late")).getReason());
            assertTrue(fakeShippo.purchasedRateIds.isEmpty());
        } finally {
            fakeShippo.enabled = false;
        }
    }

    @Test
    void aLostParcelIsNeverAutoConfirmedOrPaidAndGivesTheSellerAFreshWindowToReship() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        shipByPassed(so, "20 days");
        jdbc.update("UPDATE seller_orders SET dispatched_at=now()-interval '60 days' WHERE id=?", so);
        sellerOrders.addTrackingEvent(sellerUser, shopId, so, onlyShipment(so), "LOST", "Carrier lost it");
        assertEquals("LOST", jdbc.queryForObject("SELECT status FROM shipments WHERE seller_order_id=?", String.class,
                so));
        assertEquals("PROCESSING", soStatus(so));
        assertNull(jdbc.queryForObject("SELECT dispatched_at FROM seller_orders WHERE id=?", java.sql.Timestamp.class, so));
        assertEquals(0, lifecycle.autoConfirmDeliveries());
        assertEquals(0, lifecycle.releaseDueEarnings());
        assertEquals(4500, balance("SELLER.PENDING"));
        // The deadline moved out by a fresh handling window, so the order is not cancelled at once.
        assertTrue(jdbc.queryForObject("SELECT ship_by_at>now()+interval '3 days' FROM seller_orders WHERE id=?",
                Boolean.class, so));
        assertEquals(0, fulfilment.autoCancelOverdue());
        assertFalse(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canCancelUnshipped());

        // The seller reships it.
        Shipment second = externalShipment(so, 1, "TRK-2");
        sellerOrders.dispatch(sellerUser, shopId, so, second.id());
        assertEquals("DISPATCHED", soStatus(so));
    }

    @Test
    void aPartlyDeliveredOrderWhoseOtherParcelFailedIsResolvedByCancellingTheRestThenPaid() {
        UUID orderId = placeOrder(2); // 2 x 4000 + 500 shipping
        pay(orderId);
        UUID so = sellerOrder(orderId);
        sellerOrders.accept(sellerUser, shopId, so);
        Shipment first = externalShipment(so, 1, "TRK-A");
        Shipment second = externalShipment(so, 1, "TRK-B");
        jdbc.update("UPDATE shipments SET provider_key='SHIPPO' WHERE seller_order_id=?", so); // carrier-tracked
        sellerOrders.dispatch(sellerUser, shopId, so, first.id());
        sellerOrders.dispatch(sellerUser, shopId, so, second.id());
        sellerOrders.applyTrackingUpdate(new TrackingUpdate("TRK-A", "Test Carrier", "DELIVERED", List.of()));
        sellerOrders.applyTrackingUpdate(new TrackingUpdate("TRK-B", "Test Carrier", "FAILURE", List.of()));
        assertEquals("PARTIALLY_DISPATCHED", soStatus(so));
        assertEquals(0, lifecycle.releaseDueEarnings());
        assertEquals("SELLER_ORDER_NOT_CANCELLABLE", assertThrows(ResponseStatusException.class,
                () -> fulfilment.buyerCancelUndispatched(buyerUser, so)).getReason()); // fresh window to reship

        // The seller neither reships nor refunds: past the deadline the buyer cancels the undelivered unit.
        shipByPassed(so, "1 hour");
        fulfilment.buyerCancelUndispatched(buyerUser, so);
        assertEquals(4000L, provider.refundAmountByKey.get("refund-ship-by-cancel:" + so + ":1"));
        assertEquals(1, jdbc.queryForObject("SELECT cancelled_quantity FROM order_items WHERE seller_order_id=?",
                Integer.class, so));
        assertEquals("DELIVERED", soStatus(so)); // what is left was delivered by the carrier
        assertEquals("PARTIALLY_REFUNDED", jdbc.queryForObject("SELECT refund_status FROM seller_orders WHERE id=?",
                String.class, so));
        var item = orders.detail(buyerUser, orderId).sellerOrders().getFirst().items().getFirst();
        assertEquals(1, item.cancelledQuantity());
        assertEquals(1, item.shippedQuantity());
        assertEquals("SELLER_ORDER_NOT_SHIPPABLE", assertThrows(ResponseStatusException.class,
                () -> externalShipment(so, 1, "TRK-C")).getReason());

        // The delivered part's earnings are released after the hold.
        jdbc.update("UPDATE seller_orders SET delivered_at=now()-interval '8 days',funds_release_eligible_at=NULL "
                + "WHERE id=?", so);
        assertEquals(1, lifecycle.releaseDueEarnings());
        assertEquals(4500, balance("SELLER.PAYABLE") + balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PENDING"));
    }

    @Test
    void theAutoCancelJobRefundsOnlyTheUndeliveredPartOfAPartlyShippedOrder() {
        UUID orderId = placeOrder(2);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        Shipment first = externalShipment(so, 1, "TRK-A");
        sellerOrders.dispatch(sellerUser, shopId, so, first.id());
        assertEquals("PARTIALLY_DISPATCHED", soStatus(so));
        shipByPassed(so, "8 days");
        assertEquals(1, fulfilment.autoCancelOverdue());
        assertEquals(4000L, provider.refundAmountByKey.get("refund-ship-by-cancel:" + so + ":1"));
        assertEquals("DISPATCHED", soStatus(so)); // the shipped unit carries on to delivery
        assertNotNull(jdbc.queryForObject("SELECT dispatched_at FROM seller_orders WHERE id=?",
                java.sql.Timestamp.class, so));
        assertEquals(0, fulfilment.autoCancelOverdue());
    }

    @Test
    void aPartialRefundBeforeShippingKeepsTheOrderShippable() {
        UUID orderId = placeOrder(2);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        sellerOrders.accept(sellerUser, shopId, so);
        lifecycle.refundSellerOrder(so, 1000, "GOODWILL", null, "goodwill:" + so);
        assertEquals("ACCEPTED", soStatus(so)); // the refund state is kept apart from fulfilment
        assertEquals("PARTIALLY_REFUNDED", jdbc.queryForObject("SELECT refund_status FROM seller_orders WHERE id=?",
                String.class, so));
        assertEquals("PARTIALLY_REFUNDED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class,
                orderId));
        var summary = sellerOrders.list(sellerUser, shopId, "PARTIALLY_REFUNDED", null, null, null).items();
        assertEquals(1, summary.size());
        assertEquals("ACCEPTED", summary.getFirst().status());
        assertEquals("PARTIALLY_REFUNDED", summary.getFirst().refundStatus());
        assertTrue(sellerOrders.detail(sellerUser, shopId, so).allowedActions().contains("CREATE_SHIPMENT"));
        assertEquals("PARTIALLY_REFUNDED", orders.detail(buyerUser, orderId).sellerOrders().getFirst().refundStatus());

        Shipment shipment = externalShipment(so, 2, "TRK-P");
        sellerOrders.dispatch(sellerUser, shopId, so, shipment.id());
        assertEquals("DISPATCHED", soStatus(so));
        orders.confirmDelivery(buyerUser, so);
        assertEquals("DELIVERED", soStatus(so));
    }

    @Test
    void aFullRefundOfAnUnshippedOrderCancelsItAndStopsShipping() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.refundSellerOrder(so, 4500, "GOODWILL", null, "goodwill-full:" + so);
        assertEquals("CANCELLED", soStatus(so));
        assertEquals("SELLER_ORDER_NOT_SHIPPABLE", assertThrows(ResponseStatusException.class,
                () -> externalShipment(so, 1, "TRK-R")).getReason());
        assertEquals(0, sellerOrders.list(sellerUser, shopId, "PLACED", null, null, null).items().size());
        assertEquals(1, sellerOrders.list(sellerUser, shopId, "REFUNDED", null, null, null).items().size());
    }

    @Test
    void anOpenReturnRequestHoldsTheEarningsUntilItIsDecided() {
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        orders.confirmDelivery(buyerUser, so);
        var request = orders.requestReturn(buyerUser, so, "DAMAGED", "Torn",
                List.of(new OrderService.ReturnItemInput(itemOf(so), 1, "REFUND")), List.of());
        jdbc.update("UPDATE seller_orders SET delivered_at=now()-interval '8 days',funds_release_eligible_at=NULL "
                + "WHERE id=?", so);
        assertEquals(0, lifecycle.releaseDueEarnings());
        assertEquals(4500, balance("SELLER.PENDING"));
        sellerOrders.decideReturn(sellerUser, shopId, request.id(), false, "Not damaged in the photos");
        assertEquals(1, lifecycle.releaseDueEarnings());
    }

    @Test
    void aCaseCanStillBeOpenedAfterReleaseInsideTheWindowAndItsRefundComesFromTheSeller() {
        tenPercentCommission();
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        orders.confirmDelivery(buyerUser, so);
        deliveredDaysAgo(so, 8);
        jdbc.update("UPDATE seller_orders SET funds_release_eligible_at=NULL WHERE id=?", so);
        assertEquals(1, lifecycle.releaseDueEarnings());
        assertTrue(orders.detail(buyerUser, orderId).sellerOrders().getFirst().canOpenCase());

        BuyerCaseView opened = cases.open(buyerUser, so, "NOT_AS_DESCRIBED", "Wrong size sent");
        assertEquals("NEEDS_RESPONSE", opened.status());
        cases.resolve(moderator(), opened.id(), "REFUND", 1000L, "Partial refund");
        assertEquals(1000L, provider.refundAmountByKey.get("refund-case:" + opened.id()));
        // Commission is 10%: the seller bears 900 of the 1000, from what was released to them.
        assertEquals(4050 - 900, balance("SELLER.PAYABLE") + balance("SELLER.RESERVED"));
    }

    @Test
    void anExternalCarrierMethodNeedsARateOrAnExplicitlyFreeOne() {
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Abroad", List.of(otherCountryId));
        assertEquals("BASE_RATE_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> shipping.saveMethod(sellerUser, shopId, zone.id(), null, new ShippingMethodInput("Courier",
                        "EXTERNAL_CARRIER", "USD", new ShippingRules(null, null, null, null, null, null))))
                .getReason());
        assertEquals("METHOD_CURRENCY_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> shipping.saveMethod(sellerUser, shopId, zone.id(), null, new ShippingMethodInput("Courier",
                        "EXTERNAL_CARRIER", null, new ShippingRules(700L, null, null, null, null, null))))
                .getReason());
        assertEquals(0L, shipping.saveMethod(sellerUser, shopId, zone.id(), null, new ShippingMethodInput("Free courier",
                "EXTERNAL_CARRIER", null, new ShippingRules(0L, null, null, null, null, null))).rules().baseRateMinor());
        assertEquals(700L, shipping.saveMethod(sellerUser, shopId, zone.id(), null, new ShippingMethodInput("Courier",
                "EXTERNAL_CARRIER", "USD", new ShippingRules(700L, null, null, null, null, null))).rules()
                .baseRateMinor());
    }

    private void grantPremium(UUID userId) {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,user_id,status,current_period_start,current_period_end) "
                + "SELECT id,?,'ACTIVE',now(),now()+interval '30 days' FROM billing_plans WHERE plan_key='SILVER'", userId);
    }

    @Test
    void shopsCanOnlyMarketToCommunitiesTheirSellerBelongsToAndExtendedOnesNeedPremium() {
        UUID home = community("shop-default", otherCountryId, marketCountryId);
        UUID extended = community("shop-extended", marketCountryId, otherCountryId);
        UUID stranger = community("shop-stranger", otherCountryId, otherCountryId);
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?", otherCountryId,
                marketCountryId, sellerUser);
        jdbc.update("INSERT INTO community_memberships(community_id,user_id,membership_type) VALUES(?,?,'PRIMARY')",
                home, sellerUser);
        jdbc.update("INSERT INTO community_memberships(community_id,user_id,membership_type) VALUES(?,?,'SECONDARY')",
                extended, sellerUser);

        // Not a member: rejected, whether as a plain target or as the home community.
        assertEquals("NOT_A_MEMBER", assertThrows(ResponseStatusException.class,
                () -> shopCommunities.replace(sellerUser, shopId, List.of(stranger), null)).getReason());
        assertEquals("HOME_COMMUNITY_MEMBERSHIP_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> shopCommunities.replace(sellerUser, shopId, List.of(), stranger)).getReason());
        // A member who left is no longer a member.
        jdbc.update("INSERT INTO community_memberships(community_id,user_id,membership_type,status) "
                + "VALUES(?,?,'SECONDARY','LEFT')", stranger, sellerUser);
        assertEquals("NOT_A_MEMBER", assertThrows(ResponseStatusException.class,
                () -> shopCommunities.replace(sellerUser, shopId, List.of(stranger), null)).getReason());
        assertTrue(shopCommunities.communities(shopId).isEmpty());

        // Member of their default community: accepted without premium, exactly like posting in it.
        assertEquals(List.of(home), shopCommunities.replace(sellerUser, shopId, List.of(), home).stream()
                .map(c -> c.communityId()).toList());
        // An extended (non-default) community needs a premium subscription, as feed posting does.
        assertEquals("PREMIUM_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> shopCommunities.replace(sellerUser, shopId, List.of(extended), home)).getReason());
        grantPremium(sellerUser);
        assertEquals(List.of(home, extended), shopCommunities.replace(sellerUser, shopId, List.of(extended), home)
                .stream().map(c -> c.communityId()).toList());

        // Links already in place never block later edits (no premium or membership needed to keep or drop them).
        jdbc.update("DELETE FROM billing_subscriptions WHERE user_id=?", sellerUser);
        jdbc.update("UPDATE community_memberships SET status='LEFT' WHERE user_id=? AND community_id=?", sellerUser,
                extended);
        assertEquals(List.of(home, extended), shopCommunities.replace(sellerUser, shopId, List.of(extended), home)
                .stream().map(c -> c.communityId()).toList());
        assertEquals(List.of(home), shopCommunities.replace(sellerUser, shopId, List.of(), home).stream()
                .map(c -> c.communityId()).toList());
    }

    @Test
    void shopsOfSuspendedOrDeletedSellersLeaveDiscoveryAndCannotBeBought() {
        CheckoutQuote quote = quote(1);
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        String paymentOption = quote.paymentMethods().getFirst().optionKey();
        UUID productId = jdbc.queryForObject("SELECT product_id FROM product_variants WHERE id=?", UUID.class, variantId);
        SearchFilters all = new SearchFilters(marketCountryId, "USD", null, null, null, List.of(), null, null, null,
                Map.of(), false, null, null);
        assertEquals(1, catalog.search(buyerUser, all, null, null).items().size());

        for (String[] state : new String[][] {{"SUSPENDED", "NULL"}, {"DELETION_PENDING", "NULL"},
                {"DELETED", "now()"}}) {
            jdbc.update("UPDATE users SET account_status=?::account_status,deleted_at=" + state[1] + " WHERE id=?", state[0],
                    sellerUser);
            assertTrue(catalog.search(buyerUser, all, null, null).items().isEmpty(), state[0]);
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> catalog.product(buyerUser, productId, marketCountryId, "USD")).getStatusCode().value());
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> catalog.shop(buyerUser, shopId)).getStatusCode().value());
            assertEquals("SELLER_UNAVAILABLE", assertThrows(ResponseStatusException.class,
                    () -> carts.add(buyerUser, variantId, 1, marketCountryId, "USD")).getReason());
            assertEquals(404, assertThrows(ResponseStatusException.class,
                    () -> carts.addToWishlist(buyerUser, productId)).getStatusCode().value());
            // Items already in the cart are flagged and can no longer be quoted or placed.
            assertEquals("PRODUCT_UNAVAILABLE",
                    carts.cart(buyerUser, marketCountryId, "USD").groups().getFirst().items().getFirst().issue());
            if ("SUSPENDED".equals(state[0])) {
                // A quote taken while the seller was in good standing cannot be placed afterwards.
                ResponseStatusException placed = assertThrows(ResponseStatusException.class,
                        () -> checkout.place(buyerUser, quote.checkoutSessionId(), paymentOption));
                assertEquals(409, placed.getStatusCode().value());
                assertEquals("SELLER_UNAVAILABLE", placed.getReason());
            }
            assertFalse(checkoutQuoteAfterSuspension().canPlaceOrder(), state[0]);
            assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM orders", Integer.class));
        }

        jdbc.update("UPDATE users SET account_status='ACTIVE',deleted_at=NULL WHERE id=?", sellerUser);
        assertEquals(1, catalog.search(buyerUser, all, null, null).items().size());
        assertEquals(1, carts.cart(buyerUser, marketCountryId, "USD").groups().size());
    }

    private CheckoutQuote checkoutQuoteAfterSuspension() {
        var address = carts.createAddress(buyerUser, new AddressInput(marketCountryId, "9 Buyer Rd", null, "Town", null,
                "10001"));
        return checkout.quote(buyerUser, new QuoteRequest(marketCountryId, "USD", address.id(), "Buyer", null,
                Map.of(shopId, "METHOD:" + methodId), List.of()));
    }

    /** A Business Account with an accepted member in the given role. */
    private UUID businessWith(UUID owner, UUID member, String role) {
        UUID business = jdbc.queryForObject("INSERT INTO business_accounts(account_name,created_by_user_id) "
                + "VALUES('Biz Co',?) RETURNING id", UUID.class, owner);
        // The creator becomes the accepted OWNER through the database trigger.
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,invited_by_user_id,"
                + "updated_by_user_id,accepted_at) VALUES(?,?,?,?,?,now())", business, member, role, owner, owner);
        return business;
    }

    @Test
    void sellersAndTheirBusinessMembersCannotBuyOrReviewTheirOwnShop() {
        assertEquals("CANNOT_BUY_OWN_PRODUCT", assertThrows(ResponseStatusException.class,
                () -> carts.add(sellerUser, variantId, 1, marketCountryId, "USD")).getReason());

        // The shop belongs to a Business Account; every accepted member is on the selling side.
        UUID member = user("pay-biz-member");
        UUID business = businessWith(sellerUser, member, "EDITOR");
        jdbc.update("UPDATE marketplace_sellers SET seller_type='BUSINESS',owner_user_id=NULL,business_account_id=? "
                + "WHERE id=?", business, sellerId);
        assertEquals("CANNOT_BUY_OWN_PRODUCT", assertThrows(ResponseStatusException.class,
                () -> carts.add(member, variantId, 1, marketCountryId, "USD")).getReason());
        assertEquals("CANNOT_BUY_OWN_PRODUCT", assertThrows(ResponseStatusException.class,
                () -> carts.add(sellerUser, variantId, 1, marketCountryId, "USD")).getReason());

        // A cart filled before the buyer joined the business stops at the cart and quote.
        UUID joiner = user("pay-biz-joiner");
        carts.add(joiner, variantId, 1, marketCountryId, "USD");
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,invited_by_user_id,"
                + "updated_by_user_id,accepted_at) VALUES(?,?,'LISTING_MANAGER',?,?,now())", business, joiner,
                sellerUser, sellerUser);
        assertEquals("CANNOT_BUY_OWN_PRODUCT",
                carts.cart(joiner, marketCountryId, "USD").groups().getFirst().items().getFirst().issue());
        var address = carts.createAddress(joiner, new AddressInput(marketCountryId, "9 Joiner Rd", null, "Town", null,
                "10001"));
        assertFalse(checkout.quote(joiner, new QuoteRequest(marketCountryId, "USD", address.id(), "Joiner", null,
                Map.of(shopId, "METHOD:" + methodId), List.of())).canPlaceOrder());

        // A removed member is an ordinary customer again.
        jdbc.update("UPDATE business_account_members SET revoked_at=now(),revoked_by_user_id=? "
                + "WHERE business_account_id=? AND user_id=?", sellerUser, business, member);
        assertEquals(1, carts.add(member, variantId, 1, marketCountryId, "USD").groups().size());

        // Reviews: a customer who is (now) on the selling side cannot review the shop or its products.
        UUID orderId = dispatchedOrder();
        UUID so = sellerOrder(orderId);
        orders.confirmDelivery(buyerUser, so);
        UUID itemId = jdbc.queryForObject("SELECT id FROM order_items WHERE seller_order_id=?", UUID.class, so);
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,invited_by_user_id,"
                + "updated_by_user_id,accepted_at) VALUES(?,?,'BILLING_MANAGER',?,?,now())", business, buyerUser,
                sellerUser, sellerUser);
        assertEquals("CANNOT_REVIEW_OWN_SHOP", assertThrows(ResponseStatusException.class,
                () -> orders.reviewShop(buyerUser, so, 5, "Great")).getReason());
        assertEquals("CANNOT_REVIEW_OWN_SHOP", assertThrows(ResponseStatusException.class,
                () -> orders.reviewProduct(buyerUser, itemId, 5, "Great", List.of())).getReason());
        jdbc.update("UPDATE business_account_members SET revoked_at=now(),revoked_by_user_id=? "
                + "WHERE business_account_id=? AND user_id=?", sellerUser, business, buyerUser);
        assertEquals("PENDING_REVIEW", orders.reviewShop(buyerUser, so, 5, "Great").status());
    }

    // ------------------------------------------------------------------ tax liability

    private void platformLiableTax() {
        jdbc.update("UPDATE marketplace_country_settings SET tax_liable_party='PLATFORM' WHERE country_id=?",
                marketCountryId);
    }

    /** Quotes with the 10% tax double (item 4000 + shipping 500 → tax 450) and places the order. */
    private UUID placeTaxedOrder() {
        jdbc.update("UPDATE tax_provider_configurations SET provider_key=?,non_secret_configuration='{}'::jsonb "
                + "WHERE country_id=?", TenPercentTaxProvider.KEY, marketCountryId);
        CheckoutQuote quote = quote(1);
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        return checkout.place(buyerUser, quote.checkoutSessionId(), quote.paymentMethods().getFirst().optionKey())
                .orderId();
    }

    @Test
    void aPlatformLiableTaxIsOwedByThePlatformAndNeverPaidToOrTakenFromTheSeller() {
        platformLiableTax();
        tenPercentCommission();
        UUID orderId = placeTaxedOrder(); // 4000 + 500 shipping + 450 tax = 4950
        pay(orderId);
        UUID so = sellerOrder(orderId);
        // Commission is charged on the pre-tax amount; the tax is not part of the seller's net.
        Map<String, Object> row = jdbc.queryForMap("SELECT tax_amount_minor,commission_amount_minor,"
                + "seller_net_amount_minor,tax_liable_party FROM seller_orders WHERE id=?", so);
        assertEquals(450L, ((Number) row.get("tax_amount_minor")).longValue());
        assertEquals(450L, ((Number) row.get("commission_amount_minor")).longValue());
        assertEquals(4050L, ((Number) row.get("seller_net_amount_minor")).longValue());
        assertEquals("PLATFORM", row.get("tax_liable_party"));
        assertEquals(450, balance("PLATFORM.TAX_PAYABLE"));
        assertEquals(4050, balance("SELLER.PENDING"));
        assertEquals(0, balance("PLATFORM.CLEARING"));
        assertEquals("MARKETPLACE", jdbc.queryForObject("SELECT DISTINCT liable_party FROM tax_liability_records "
                + "WHERE seller_order_id=?", String.class, so));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM tax_liability_records WHERE seller_order_id=? "
                + "AND liable_seller_id IS NOT NULL", Integer.class, so));

        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        assertEquals(4050L, provider.transferAmountByKey.values().iterator().next());
        assertEquals(4500L, jdbc.queryForObject("SELECT gross_amount_minor FROM seller_transfers", Long.class));

        // A 20% refund gives back 20% of the commission and of the tax; the seller bears only the rest.
        UUID refundId = lifecycle.refundSellerOrder(so, 990, "GOODWILL", null, "tax-liable:1");
        assertEquals(90L, jdbc.queryForObject("SELECT tax_share_minor FROM marketplace_refunds WHERE id=?", Long.class,
                refundId));
        assertEquals(810L, jdbc.queryForObject("SELECT seller_share_minor FROM marketplace_refunds WHERE id=?",
                Long.class, refundId));
        assertEquals(810L, provider.reversalAmountByKey.get("reversal-tax-liable:1"));
        assertEquals(360, balance("PLATFORM.TAX_PAYABLE"));

        // The rest of the order: everything (tax included) is back where it came from.
        lifecycle.refundSellerOrder(so, 3960, "GOODWILL", null, "tax-liable:2");
        assertEquals(0, balance("PLATFORM.TAX_PAYABLE"));
        assertEquals(0, balance("PLATFORM.COMMISSION_REVENUE"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("PLATFORM.CASH"));
        assertEquals(4050L, jdbc.queryForObject("SELECT reversed_amount_minor FROM seller_transfers", Long.class));

        // A seller order cannot be switched to seller liability without its net changing.
        assertThrows(DataAccessException.class, () -> jdbc.update(
                "UPDATE seller_orders SET tax_liable_party='SELLER' WHERE id=?", so));
    }

    @Test
    void aFailedRefundOfAPlatformLiableOrderGivesTheTaxBackToThePlatform() {
        platformLiableTax();
        UUID orderId = placeTaxedOrder();
        pay(orderId);
        UUID so = sellerOrder(orderId);
        provider.refundUncertain.set(1);
        lifecycle.refundSellerOrder(so, 4950, "GOODWILL", null, "tax-failed:1");
        assertEquals(0, balance("PLATFORM.TAX_PAYABLE"));
        provider.refundsByKey.clear();
        provider.refundRejections.set(1);
        assertEquals(1, lifecycle.retryUncertainRefunds());
        assertEquals(450, balance("PLATFORM.TAX_PAYABLE"));
        assertEquals(4500, balance("SELLER.PENDING"));
    }

    @Test
    void aChargebackOnAPlatformLiableOrderNeverChargesTheSellerTheTax() {
        platformLiableTax();
        UUID orderId = placeTaxedOrder();
        pay(orderId);
        openChargeback(orderId, "dp_tax", 4950);
        // Seller share = disputed − (no commission) − the platform's tax.
        assertEquals(4500, balance(CHARGEBACK_RECOVERY));
        assertEquals(0, balance("SELLER.PENDING"));
        assertEquals(450, balance("PLATFORM.TAX_PAYABLE"));
    }

    /** Files the taxed order's committed calculation in the platform's tax account (recording double). */
    private void fileTaxTransaction(UUID orderId) {
        jdbc.update("UPDATE tax_calculations SET provider_key=? WHERE order_id=?", RecordingTaxProvider.KEY, orderId);
        assertEquals(1, taxes.recordPaidTransactions());
    }

    private String chargebackTaxReversal(String column) {
        return jdbc.queryForObject("SELECT " + column + "::text FROM tax_transaction_reversals "
                + "WHERE chargeback_allocation_id IS NOT NULL", String.class);
    }

    @Test
    void aLostChargebackOnAPlatformLiableOrderReversesItsTaxShareOnceInTheTaxFiling() {
        platformLiableTax();
        UUID orderId = placeTaxedOrder(); // 4000 + 500 shipping + 450 tax = 4950
        pay(orderId);
        fileTaxTransaction(orderId);
        openChargeback(orderId, "dp_tax_lost", 2475); // half of the order
        UUID allocation = allocation();
        // Pro rata like a refund: half of the platform's tax; the seller bears only the rest.
        assertEquals(225L, jdbc.queryForObject("SELECT tax_share_minor FROM marketplace_chargeback_allocations",
                Long.class));
        assertEquals(2250L, jdbc.queryForObject("SELECT seller_share_minor FROM marketplace_chargeback_allocations",
                Long.class));
        assertEquals(0, taxes.recordReversals()); // nothing while the dispute is open
        assertEquals(450, balance("PLATFORM.TAX_PAYABLE"));

        closeChargeback("dp_tax_lost", "lost");
        closeChargeback("dp_tax_lost", "lost"); // redelivery books nothing twice
        // The disputed sale's tax is no longer owed; the platform bore it in the dispute loss.
        assertEquals(225, balance("PLATFORM.TAX_PAYABLE"));
        assertEquals(2250, balance("PLATFORM.DISPUTE_LOSSES"));
        assertEquals(0, balance("PLATFORM.DISPUTE_LOSSES") - balance(CHARGEBACK_RECOVERY)); // no commission here
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE event_type='DISPUTE_LOST'", Integer.class));

        // The provider cannot be reached: the outcome is unknown, so it stays pending and is resent.
        taxProvider.failReversals = true;
        assertEquals(0, taxes.recordReversals());
        assertEquals("PENDING", chargebackTaxReversal("status"));
        assertEquals("1", chargebackTaxReversal("attempts"));
        jdbc.update("UPDATE tax_transaction_reversals SET attempts=20"); // uncertain: no limit inside the key window
        assertEquals(0, taxes.recordReversals());
        assertEquals("PENDING", chargebackTaxReversal("status"));
        taxProvider.failReversals = false;
        assertEquals(1, taxes.recordReversals());
        assertEquals(0, taxes.recordReversals());
        assertEquals("RECORDED", chargebackTaxReversal("status"));

        assertEquals(1, taxProvider.reversals.size());
        Object[] reversal = taxProvider.reversals.getFirst();
        assertTrue(((String) reversal[0]).startsWith("tax_txn_"));
        assertEquals("chargeback-" + allocation, reversal[1]);
        // The disputed amount, tax-inclusive: the provider reverses its 225 tax share.
        assertEquals(2475L, reversal[2]);
        assertEquals("tax-reversal:chargeback-" + allocation, reversal[3]);
        // Every attempt carried the same reference, so the filing can never be reversed twice.
        assertEquals(List.of("chargeback-" + allocation, "chargeback-" + allocation, "chargeback-" + allocation),
                taxProvider.reversalCalls);
    }

    @Test
    void aTaxReversalTheProviderRejectsGivesUpAfterItsAttemptsAndAnUncertainOneAfterTheKeyWindow() {
        platformLiableTax();
        UUID orderId = placeTaxedOrder();
        pay(orderId);
        fileTaxTransaction(orderId);
        openChargeback(orderId, "dp_tax_retry", 4950);
        closeChargeback("dp_tax_retry", "lost");
        assertEquals(0, balance("PLATFORM.TAX_PAYABLE")); // the whole sale is undone

        taxProvider.failReversals = true;
        assertEquals(0, taxes.recordReversals());
        jdbc.update("UPDATE tax_transaction_reversals SET attempts=20,created_at=now()-interval '21 hours'");
        assertEquals(0, taxes.recordReversals());
        assertEquals("FAILED", chargebackTaxReversal("status")); // past the key window: for manual filing

        taxProvider.failReversals = false;
        taxProvider.rejectReversals = true;
        jdbc.update("UPDATE tax_transaction_reversals SET status='PENDING',attempts=8,created_at=now()");
        assertEquals(0, taxes.recordReversals());
        assertEquals("PENDING", chargebackTaxReversal("status"));
        assertEquals(0, taxes.recordReversals());
        assertEquals("FAILED", chargebackTaxReversal("status")); // a definite rejection is not retried forever
        assertTrue(chargebackTaxReversal("last_error").contains("invalid_request_error"));
        assertTrue(taxProvider.reversals.isEmpty());
    }

    @Test
    void aLostChargebackOnASellerLiableOrderNeverTouchesThePlatformsTaxFiling() {
        UUID orderId = placeTaxedOrder(); // automatic liability: SELLER
        pay(orderId);
        // Even if the order's calculation had been filed, a seller-liable tax is not the platform's to reverse.
        jdbc.update("UPDATE tax_calculations SET provider_key=?,provider_transaction_id='tax_txn_seller',"
                + "transaction_recorded_at=now() WHERE order_id=?", RecordingTaxProvider.KEY, orderId);
        openChargeback(orderId, "dp_seller_tax", 4950);
        closeChargeback("dp_seller_tax", "lost");
        assertEquals(0L, jdbc.queryForObject("SELECT tax_share_minor FROM marketplace_chargeback_allocations",
                Long.class));
        assertEquals(4950L, jdbc.queryForObject("SELECT seller_share_minor FROM marketplace_chargeback_allocations",
                Long.class));
        assertEquals(0, taxes.recordReversals());
        assertTrue(taxProvider.reversalCalls.isEmpty());
        assertEquals(0, balance("PLATFORM.TAX_PAYABLE"));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE event_type='DISPUTE_LOST'", Integer.class));
    }

    @Test
    void aWonChargebackOnAPlatformLiableOrderReversesNoTax() {
        platformLiableTax();
        UUID orderId = placeTaxedOrder();
        pay(orderId);
        fileTaxTransaction(orderId);
        openChargeback(orderId, "dp_tax_won", 4950);
        closeChargeback("dp_tax_won", "won");
        assertEquals(0, taxes.recordReversals());
        assertTrue(taxProvider.reversalCalls.isEmpty());
        assertEquals(450, balance("PLATFORM.TAX_PAYABLE")); // still owed: the sale stands
        assertEquals(0, balance("PLATFORM.DISPUTE_LOSSES"));
    }

    // ------------------------------------------------------------------ seller earnings view

    @Test
    void sellerEarningsShowEveryPayoutWithItsKindAndThePlatformsTaxShare() {
        platformLiableTax();
        tenPercentCommission();
        jdbc.update("UPDATE marketplace_country_settings SET min_payout_amount_minor=0 WHERE country_id=?",
                marketCountryId);
        UUID orderId = placeTaxedOrder(); // 4950 = 4000 + 500 shipping + 450 tax; commission 450; net 4050
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so);
        lifecycle.processPendingTransfers();
        finance.adjust(admin(), sellerId, new MarketplaceFinanceAdminService.AdjustmentInput("USD", 700L, "CREDIT",
                "Goodwill credit for a late payout", "history-1"));
        assertEquals(1, sweeps.sweepBalances());
        assertEquals(1, sweeps.processSweeps());
        // A second order whose seller is suspended at release: its payout waits, BLOCKED.
        UUID second = placeOrder(1);
        pay(second);
        UUID secondSo = sellerOrder(second);
        admin.moderateSeller(moderator(), sellerId, "SUSPEND", "Review");
        lifecycle.releaseSellerOrder(secondSo);

        var earned = earnings.earnings(sellerUser, shopId);
        var history = earned.payoutHistory();
        assertEquals(3, history.size(), () -> history.toString());
        var order = history.stream().filter(p -> so.equals(p.sellerOrderId())).findFirst().orElseThrow();
        assertEquals("ORDER_PAYOUT", order.kind());
        assertEquals("PAID", order.status());
        assertNull(order.reason());
        assertEquals(4050, order.amount().amountMinor());
        assertNotNull(order.paidAt());
        assertEquals(4950, order.breakdown().orderTotal().amountMinor());
        assertEquals(450, order.breakdown().commission().amountMinor());
        assertEquals(450, order.breakdown().platformTaxMinor());
        assertEquals(4050, order.breakdown().sellerNet().amountMinor());
        assertEquals(0, order.breakdown().deductions().amountMinor());
        var sweep = history.stream().filter(p -> "BALANCE_PAYOUT".equals(p.kind())).findFirst().orElseThrow();
        assertEquals("PAID", sweep.status());
        assertEquals(700, sweep.amount().amountMinor());
        assertNull(sweep.sellerOrderId());
        assertNull(sweep.breakdown());
        var blocked = history.stream().filter(p -> secondSo.equals(p.sellerOrderId())).findFirst().orElseThrow();
        assertEquals("ORDER_PAYOUT", blocked.kind());
        assertEquals("BLOCKED", blocked.status());
        assertEquals("SELLER_NOT_ACTIVE", blocked.reason());
        assertNull(blocked.paidAt());

        // The totals add up: gross sales + tax − commission − the platform's tax = the seller's net.
        var usd = earned.totals().stream().filter(t -> "USD".equals(t.currencyCode())).findFirst().orElseThrow();
        assertEquals(usd.sellerNet().amountMinor(), usd.grossSales().amountMinor() + usd.tax().amountMinor()
                - usd.commission().amountMinor() - usd.platformTax().amountMinor());
        assertEquals(900, usd.platformTax().amountMinor()); // both orders are platform-liable
        assertEquals(0, usd.refunds().amountMinor());

        var detail = sellerOrders.detail(sellerUser, shopId, so);
        assertEquals(450, detail.platformTaxMinor());
        assertEquals(detail.sellerNet().amountMinor(), detail.subtotal().amountMinor() + detail.shipping().amountMinor()
                - detail.discount().amountMinor() + detail.tax().amountMinor() - detail.commission().amountMinor()
                - detail.platformTaxMinor());
    }

    @Test
    void aSellerLiableTaxStaysWithTheSellerAndIsNeverFiledInThePlatformsAccount() {
        UUID orderId = placeTaxedOrder(); // TEN_PERCENT does not file for the platform: automatic = SELLER
        pay(orderId);
        UUID so = sellerOrder(orderId);
        assertEquals("SELLER", jdbc.queryForObject("SELECT tax_liable_party FROM seller_orders WHERE id=?",
                String.class, so));
        assertEquals(4950L, jdbc.queryForObject("SELECT seller_net_amount_minor FROM seller_orders WHERE id=?",
                Long.class, so));
        assertEquals(0, balance("PLATFORM.TAX_PAYABLE"));
        assertEquals("SELLER", jdbc.queryForObject("SELECT DISTINCT liable_party FROM tax_liability_records "
                + "WHERE seller_order_id=?", String.class, so));

        jdbc.update("UPDATE tax_calculations SET provider_key=? WHERE order_id=?", RecordingTaxProvider.KEY, orderId);
        assertEquals(0, taxes.recordPaidTransactions());
        assertNull(jdbc.queryForObject("SELECT provider_transaction_id FROM tax_calculations WHERE order_id=?",
                String.class, orderId));
    }

    @Test
    void theTaxLiabilityIsTheMarketsChoiceAndDefaultsToWhoFilesTheTax() {
        assertEquals("SELLER", taxes.liableParty(marketCountryId, null)); // NO_COLLECTION files nothing
        assertEquals("PLATFORM", taxes.liableParty(marketCountryId, RecordingTaxProvider.KEY)); // files for us
        jdbc.update("UPDATE tax_provider_configurations SET provider_key=? WHERE country_id=?", RecordingTaxProvider.KEY,
                marketCountryId);
        assertEquals("PLATFORM", taxes.liableParty(marketCountryId, null));

        UUID adminUser = admin();
        var market = admin.updateMarket(adminUser, marketCountryId, new MarketplaceAdminService.MarketUpdate(null,
                null, null, null, null, null, null, null, "seller"));
        assertEquals("SELLER", market.taxLiableParty());
        assertEquals("SELLER", taxes.liableParty(marketCountryId, RecordingTaxProvider.KEY));
        assertNull(admin.updateMarket(adminUser, marketCountryId, new MarketplaceAdminService.MarketUpdate(null, null,
                null, null, null, null, null, null, "AUTO")).taxLiableParty());
        assertEquals("INVALID_TAX_LIABLE_PARTY", assertThrows(ResponseStatusException.class,
                () -> admin.updateMarket(adminUser, marketCountryId, new MarketplaceAdminService.MarketUpdate(null,
                        null, null, null, null, null, null, null, "BUYER"))).getReason());
    }

    // ------------------------------------------------------------------ balance sweeps and charging once

    /** Places, pays and releases one order (4500, no commission); its transfer is queued, not sent. */
    private UUID releasedOrder() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        lifecycle.releaseSellerOrder(so);
        return so;
    }

    /** Everything that left the platform for the seller: transfers and sweeps sent, minus reversals. */
    private long paidToSeller() {
        return earnings.earnings(sellerUser, shopId).balances().getFirst().paidOut().amountMinor();
    }

    @Test
    void aChargebackHoldNettedFromALaterOrderIsChargedOnceWhenTheDisputeIsLost() {
        UUID first = releasedOrder();
        lifecycle.processPendingTransfers(); // order 1 paid out: 4500
        UUID firstOrder = jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class, first);
        openChargeback(firstOrder, "dp_once", 4500);
        assertEquals(-4500, balance("SELLER.PAYABLE"));

        // While the dispute is open the next order's earnings are netted against the hold.
        UUID second = releasedOrder();
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers WHERE seller_order_id=?",
                Integer.class, second));
        assertEquals(0, balance("SELLER.PAYABLE"));

        // Lost: netting already recovered the share, so the first transfer is not reversed as well.
        closeChargeback("dp_once", "lost");
        assertTrue(provider.reversalAmountByKey.isEmpty());
        assertEquals("NOT_REQUIRED", jdbc.queryForObject("SELECT transfer_reversal_status FROM "
                + "marketplace_chargeback_allocations", String.class));
        assertEquals(0, balance("SELLER.PAYABLE"));

        // The next order is paid in full.
        releasedOrder();
        lifecycle.processPendingTransfers();
        assertEquals(0, sweeps.sweepBalances());
        // Earned 3 × 4500, charged the 4500 chargeback once: 9000 paid out.
        assertEquals(9000, paidToSeller());
        assertEquals(0, balance("SELLER.PAYABLE") + balance("SELLER.RESERVED") + balance("SELLER.PENDING"));
        assertEquals(4500, balance(CHARGEBACK_RECOVERY));
    }

    @Test
    void aLostChargebackPartlyCoveredByNettingReversesOnlyTheRest() {
        tenPercentCommission(); // net 4050 per order
        UUID first = releasedOrder();
        lifecycle.processPendingTransfers();
        UUID firstOrder = jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class, first);
        openChargeback(firstOrder, "dp_part", 4500); // hold 4050
        // Order 2's 4050 is netted against the hold, then a refund takes 2250 of its seller share back.
        lifecycle.refundSellerOrder(releasedOrder(), 2500, "GOODWILL", null, "part:1");
        assertEquals(-2250, balance("SELLER.PAYABLE"));
        closeChargeback("dp_part", "lost");
        UUID allocation = jdbc.queryForObject("SELECT id FROM marketplace_chargeback_allocations", UUID.class);
        assertEquals(2250L, provider.reversalAmountByKey.get("reversal-chargeback-" + allocation));
        assertEquals(0, balance("SELLER.PAYABLE"));
        // Earned 2 × 4050, minus the refund's seller share and the chargeback share, each once.
        assertEquals(4050 + 4050 - 2250 - 4050, paidToSeller());
    }

    @Test
    void aChargebackWonAfterItsHoldWasNettedIsPaidBackByTheBalanceSweep() {
        UUID first = releasedOrder();
        lifecycle.processPendingTransfers();
        UUID firstOrder = jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class, first);
        openChargeback(firstOrder, "dp_back", 4500);
        releasedOrder(); // netted against the hold
        closeChargeback("dp_back", "won");
        assertEquals(4500, balance("SELLER.PAYABLE")); // owed, and no per-order transfer will pay it

        assertEquals(1, sweeps.sweepBalances());
        assertEquals(0, sweeps.sweepBalances()); // one sweep at a time; nothing left to sweep
        assertEquals(4500, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(1, sweeps.processSweeps());
        UUID sweep = jdbc.queryForObject("SELECT id FROM marketplace_payouts WHERE payout_type='BALANCE_SWEEP'",
                UUID.class);
        assertEquals(4500L, provider.transferAmountByKey.get("sweep-" + sweep));
        assertEquals("none", provider.transferSourceByKey.get("sweep-" + sweep)); // no source_transaction
        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT status FROM marketplace_payouts WHERE id=?",
                String.class, sweep));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("PLATFORM.CASH"));
        assertEquals(9000, paidToSeller()); // both orders, nothing charged
        assertEquals(0, sweeps.processSweeps());

        // The internal reconciliation checks the sweep against its ledger posting.
        Map<String, Object> run = finance.reconcile(admin(), Instant.now().minusSeconds(3600),
                Instant.now().plusSeconds(60));
        assertEquals(0L, ((Number) run.get("exceptions")).longValue());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM payment_reconciliation_items WHERE item_type='PAYOUT' "
                + "AND status='MATCHED'", Integer.class));

        // The provider reverses the sweep: the money is the seller's available balance again.
        provider.registerEvent("evt_sweep_rev", "transfer.reversed", null, Map.of("id", "tr_sweep-" + sweep,
                "amount_reversed", 4500));
        payments.handleWebhook("evt_sweep_rev", "valid");
        payments.handleWebhook("evt_sweep_rev", "valid");
        assertEquals(4500, balance("SELLER.PAYABLE"));
        assertEquals("REVERSED", jdbc.queryForObject("SELECT status FROM marketplace_payouts WHERE id=?",
                String.class, sweep));
    }

    @Test
    void theBalanceSweepRespectsTheMinimumStandingEarmarksAndRetriesSafely() {
        UUID orderId = placeOrder(1);
        pay(orderId); // collected by the test provider; earnings still held
        UUID so = sellerOrder(orderId);
        UUID adminUser = admin();
        finance.adjust(adminUser, sellerId, new MarketplaceFinanceAdminService.AdjustmentInput("USD", 600L, "CREDIT",
                "Goodwill credit for a late payout", "sweep-1"));
        jdbc.update("UPDATE marketplace_country_settings SET min_payout_amount_minor=1000 WHERE country_id=?",
                marketCountryId);
        assertEquals(0, sweeps.sweepBalances()); // below the market minimum

        // A suspended seller's released earnings wait as a BLOCKED payout: earmarked, never swept.
        deliveredDaysAgo(so, 8);
        UUID moderator = moderator();
        admin.moderateSeller(moderator, sellerId, "SUSPEND", "Review");
        lifecycle.releaseSellerOrder(so);
        assertEquals(5100, balance("SELLER.PAYABLE"));
        assertEquals(0, sweeps.sweepBalances()); // not while suspended
        admin.moderateSeller(moderator, sellerId, "REINSTATE", "Cleared");
        assertEquals(600, sweeps.sweepable(sellerId, "USD"));
        assertEquals(0, sweeps.sweepBalances()); // 600 is still below the minimum

        finance.adjust(adminUser, sellerId, new MarketplaceFinanceAdminService.AdjustmentInput("USD", 500L, "CREDIT",
                "Second goodwill credit for the delay", "sweep-2"));
        // Not to an unverified payout account.
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='SUSPENDED',status_reason='test' WHERE id=?",
                payeeAccountId);
        assertEquals(0, sweeps.sweepBalances());
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='VERIFIED',status_reason=NULL WHERE id=?",
                payeeAccountId);
        assertEquals(1, sweeps.sweepBalances());
        assertEquals(1100L, jdbc.queryForObject("SELECT amount_minor FROM marketplace_payouts "
                + "WHERE payout_type='BALANCE_SWEEP'", Long.class));

        // An uncertain outcome is resent with the same key and booked once.
        provider.transferTimeouts.set(1);
        assertEquals(1, sweeps.processSweeps());
        assertEquals("PROVIDER_UNCERTAIN", jdbc.queryForObject("SELECT failure_code FROM marketplace_payouts "
                + "WHERE payout_type='BALANCE_SWEEP'", String.class));
        assertEquals(1100, balance("SELLER.RESERVED"));
        assertEquals(1, sweeps.processSweeps());
        assertEquals(1, provider.transferAmountByKey.keySet().stream().filter(k -> k.startsWith("sweep-")).count());
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_transactions "
                + "WHERE event_type='PAYOUT_COMPLETED'", Integer.class));
        assertEquals(2, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_payout_attempts", Integer.class));

        // The BLOCKED order payout is still paid by its own transfer, once.
        lifecycle.retryBlockedPayouts();
        lifecycle.processPendingTransfers();
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(4500 + 1100, paidToSeller());

        // A definite rejection gives the money back and waits a day before trying again.
        finance.adjust(adminUser, sellerId, new MarketplaceFinanceAdminService.AdjustmentInput("USD", 2000L, "CREDIT",
                "Third goodwill credit for the delay", "sweep-3"));
        assertEquals(1, sweeps.sweepBalances());
        provider.transferRejections.set(1);
        assertEquals(1, sweeps.processSweeps());
        assertEquals(2000, balance("SELLER.PAYABLE"));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, sweeps.sweepBalances());
        assertEquals(1, ((List<?>) finance.failures(adminUser).get("failedBalancePayouts")).size());
    }

    @Test
    void earningsLeftOverAfterACancelledTransferAreNeverStrandedButSweptOnce() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        UUID so = sellerOrder(orderId);
        deliveredDaysAgo(so, 8);
        lifecycle.releaseSellerOrder(so); // transfer queued and reserved
        provider.refundUncertain.set(1);
        lifecycle.refundSellerOrder(so, 4500, "GOODWILL", null, "strand:1"); // cancels the unsent transfer
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM seller_transfers", String.class));
        provider.refundsByKey.clear();
        provider.refundRejections.set(1);
        assertEquals(1, lifecycle.retryUncertainRefunds()); // the refund never happened after all
        assertEquals(4500, balance("SELLER.PAYABLE"));

        // The per-order transfer cannot be queued again (one per seller order and payment) ...
        lifecycle.queuePayout(so);
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM seller_transfers", String.class));
        // ... so the balance sweep pays it, once.
        assertEquals(1, sweeps.sweepBalances());
        assertEquals(1, sweeps.processSweeps());
        assertEquals(0, sweeps.sweepBalances());
        assertEquals(4500, paidToSeller());
        assertEquals(0, balance("SELLER.PAYABLE") + balance("SELLER.RESERVED"));
    }

    @Test
    void anAdminCannotReleaseEarningsEarlyWhileAChargebackCaseOrReturnIsOpen() {
        UUID adminUser = admin();
        String reason = "Seller verified, releasing early";
        UUID disputed = placeOrder(1);
        pay(disputed);
        UUID so = sellerOrder(disputed);
        openChargeback(disputed, "dp_early", 4500);
        assertEquals("EARNINGS_HELD_CHARGEBACK_OPEN", assertThrows(ResponseStatusException.class,
                () -> finance.releaseEarly(adminUser, so, reason)).getReason());
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM seller_transfers", Integer.class));
        closeChargeback("dp_early", "won");
        finance.releaseEarly(adminUser, so, reason);
        assertEquals(4500, balance("SELLER.RESERVED"));

        UUID withCase = sellerOrder(dispatchedOrder());
        BuyerCaseView opened = cases.open(buyerUser, withCase, "NOT_RECEIVED", "Nothing arrived yet");
        assertEquals("EARNINGS_HELD_CASE_OPEN", assertThrows(ResponseStatusException.class,
                () -> finance.releaseEarly(adminUser, withCase, reason)).getReason());
        cases.withdraw(buyerUser, opened.id());

        orders.confirmDelivery(buyerUser, withCase);
        var request = orders.requestReturn(buyerUser, withCase, "DAMAGED", "Torn",
                List.of(new OrderService.ReturnItemInput(itemOf(withCase), 1, "REFUND")), List.of());
        assertEquals("EARNINGS_HELD_RETURN_OPEN", assertThrows(ResponseStatusException.class,
                () -> finance.releaseEarly(adminUser, withCase, reason)).getReason());
        sellerOrders.decideReturn(sellerUser, shopId, request.id(), false, "Not damaged in the photos");
        finance.releaseEarly(adminUser, withCase, reason);
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM audit_logs "
                + "WHERE action_key='SHOP_EARNINGS_RELEASED_EARLY' AND target_id=?", Integer.class, withCase));
    }

    // ------------------------------------------------------------------ commission fee currency (item 4)

    @Test
    void aFixedCommissionFeeIsOnlyChargedInItsOwnCurrency() {
        jdbc.update("INSERT INTO marketplace_commission_rules(fixed_fee_minor,currency_code,priority,status) "
                + "VALUES(300,'USD',0,'ACTIVE')");
        List<CommissionService.Line> lines = List.of(new CommissionService.Line(categoryId, 1000));
        assertEquals(300, commission.commission(shopId, lines, 0, "USD"));
        assertEquals(0, commission.commission(shopId, lines, 0, "EUR")); // a USD fee is not 300 euro cents
    }

    @Test
    void aLegacyFixedFeeWithoutACurrencyIsNeverCharged() {
        // Rules saved before V88 may have a fee and no currency; the NOT VALID check lets them stay.
        jdbc.execute("ALTER TABLE marketplace_commission_rules DROP CONSTRAINT ck_marketplace_commission_rules_fee_currency");
        try {
            jdbc.update("INSERT INTO marketplace_commission_rules(commission_basis_points,fixed_fee_minor,priority,status) "
                    + "VALUES(1000,300,0,'ACTIVE')");
        } finally {
            jdbc.execute("ALTER TABLE marketplace_commission_rules ADD CONSTRAINT ck_marketplace_commission_rules_fee_currency "
                    + "CHECK (fixed_fee_minor IS NULL OR currency_code IS NOT NULL OR status = 'INACTIVE') NOT VALID");
        }
        List<CommissionService.Line> lines = List.of(new CommissionService.Line(categoryId, 1000));
        assertEquals(100, commission.commission(shopId, lines, 0, "USD")); // the rate applies, the fee does not
        assertEquals(100, commission.commission(shopId, lines, 0, "JPY"));
        // The legacy rule can still be deactivated, but not re-saved active.
        UUID ruleId = jdbc.queryForObject("SELECT id FROM marketplace_commission_rules", UUID.class);
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class, () -> jdbc.update(
                "UPDATE marketplace_commission_rules SET priority=1 WHERE id=?", ruleId));
        admin.deactivateCommissionRule(admin(), ruleId);
        assertEquals("INACTIVE", jdbc.queryForObject("SELECT status FROM marketplace_commission_rules WHERE id=?",
                String.class, ruleId));
    }

    @Test
    void aFixedCommissionFeeMustNameItsCurrency() {
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class, () -> jdbc.update(
                "INSERT INTO marketplace_commission_rules(fixed_fee_minor,priority,status) VALUES(300,0,'ACTIVE')"));
        assertEquals("FIXED_FEE_CURRENCY_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> admin.createCommissionRule(admin(), new MarketplaceAdminService.CommissionRuleInput(null, null,
                        null, 300L, null, null, null, null))).getReason());
        assertEquals(300L, admin.createCommissionRule(admin(), new MarketplaceAdminService.CommissionRuleInput(null,
                null, null, 300L, "USD", null, null, null)).fixedFeeMinor());
    }

    // ------------------------------------------------------------------ dispute fees (item 5)

    private static Map<String, Object> balanceTx(long amount, long fee, String currency) {
        return Map.of("id", "txn_" + UUID.randomUUID(), "amount", amount, "fee", fee, "currency", currency);
    }

    private long sellerAccountsTotal() {
        return jdbc.queryForObject("SELECT COALESCE(sum(CASE entry_side WHEN 'CREDIT' THEN amount_minor ELSE -amount_minor "
                + "END),0) FROM marketplace_ledger_entries WHERE ledger_account_code LIKE 'SELLER.%'", Long.class);
    }

    private void disputeEvent(String eventId, String type, Map<String, Object> object) {
        provider.registerEvent(eventId, type, null, object);
        payments.handleWebhook(eventId, "valid");
    }

    @Test
    void aChargebackFeeIsBookedOnceToThePlatformAndNeverToTheSeller() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        String charge = jdbc.queryForObject("SELECT provider_charge_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId);
        long sellerBefore = sellerAccountsTotal();
        long cashBefore = balance("PLATFORM.CASH");
        List<Map<String, Object>> withdrawn = List.of(balanceTx(-4500, 1500, "usd"));
        disputeEvent("evt_fee_open", "charge.dispute.created", Map.of("id", "dp_fee", "charge", charge,
                "amount", 4500, "currency", "usd", "balance_transactions", withdrawn));
        assertEquals(1500, -balance("PLATFORM.DISPUTE_FEES")); // an expense: debit side
        disputeEvent("evt_fee_withdrawn", "charge.dispute.funds_withdrawn", Map.of("id", "dp_fee", "charge", charge,
                "amount", 4500, "currency", "usd", "balance_transactions", withdrawn));
        payments.handleWebhook("evt_fee_withdrawn", "valid"); // redelivery
        assertEquals(1500, -balance("PLATFORM.DISPUTE_FEES")); // the same fee is never booked twice
        assertEquals(1500L, jdbc.queryForObject("SELECT provider_fee_minor FROM marketplace_disputes", Long.class));
        Map<?, ?> open = (Map<?, ?>) ((List<?>) finance.failures(admin()).get("openDisputes")).getFirst();
        assertEquals(1500L, ((Number) open.get("provider_fee_minor")).longValue()); // admins see the fee
        assertEquals("USD", open.get("provider_fee_currency"));
        assertEquals(4500 + 1500, cashBefore - balance("PLATFORM.CASH")); // matches the provider balance

        // Won, and the provider gives the fee back: the expense nets to zero.
        List<Map<String, Object>> reinstated = List.of(balanceTx(-4500, 1500, "usd"), balanceTx(4500, -1500, "usd"));
        disputeEvent("evt_fee_reinstated", "charge.dispute.funds_reinstated", Map.of("id", "dp_fee", "charge", charge,
                "amount", 4500, "currency", "usd", "balance_transactions", reinstated));
        disputeEvent("evt_fee_closed", "charge.dispute.closed", Map.of("id", "dp_fee", "charge", charge, "status", "won",
                "amount", 4500, "currency", "usd", "balance_transactions", reinstated));
        assertEquals(0, balance("PLATFORM.DISPUTE_FEES"));
        assertEquals(cashBefore, balance("PLATFORM.CASH"));
        assertEquals(0L, jdbc.queryForObject("SELECT provider_fee_minor FROM marketplace_disputes", Long.class));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM marketplace_ledger_entries e JOIN "
                + "marketplace_ledger_transactions t ON t.id=e.ledger_transaction_id WHERE t.event_type='DISPUTE_FEE' "
                + "AND e.seller_id IS NOT NULL", Integer.class));
        assertEquals(sellerBefore, sellerAccountsTotal());
    }

    @Test
    void aChargebackFeeInAnotherCurrencyIsRecordedButNotBooked() {
        UUID orderId = placeOrder(1);
        pay(orderId);
        String charge = jdbc.queryForObject("SELECT provider_charge_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId);
        disputeEvent("evt_fx_fee", "charge.dispute.created", Map.of("id", "dp_fx", "charge", charge, "amount", 4500,
                "currency", "usd", "balance_transactions", List.of(balanceTx(-4200, 1400, "eur"))));
        assertEquals(0, balance("PLATFORM.DISPUTE_FEES"));
        assertEquals("EUR", jdbc.queryForObject("SELECT provider_fee_currency_code FROM marketplace_disputes",
                String.class));
        assertEquals(1400L, jdbc.queryForObject("SELECT provider_fee_minor FROM marketplace_disputes", Long.class));
    }
}
