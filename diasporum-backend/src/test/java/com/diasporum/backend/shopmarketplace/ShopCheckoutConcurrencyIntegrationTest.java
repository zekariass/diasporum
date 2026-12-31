package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.shopmarketplace.internal.application.CartService;
import com.diasporum.backend.shopmarketplace.internal.application.CheckoutService;
import com.diasporum.backend.shopmarketplace.internal.application.DiscountService;
import com.diasporum.backend.shopmarketplace.internal.application.InventoryService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderService;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.CheckoutStatus;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentService;
import com.diasporum.backend.shopmarketplace.internal.application.ProductService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingConfigService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutQuote;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.DiscountCodeInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.InventoryRow;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PriceInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.QuoteRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerProduct;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingRules;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingZoneView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.VariantInput;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Checkout placement races on real migrated PostgreSQL/PostGIS: the last unit of stock, a stock
 * adjustment meeting a checkout, and discount-code usage limits while orders await payment.
 *
 * <p>Each race is made deterministic with a row lock the test holds on a connection of its own:
 * every competing call runs in its own thread and transaction and is let go only once all of
 * them are waiting on that lock, so each has already started the statement that reads stock (or
 * code usage) before any of them may commit. That is how two buyers placing at the same moment
 * interleave in production, without depending on thread timing.
 *
 * <p>State-machine tests of Diasporum's own code with the recording provider double; no real
 * payment provider is called.
 */
@SpringBootTest(properties = {"diasporum.shop.moderation-mode=AUTO_APPROVE",
        "diasporum.shop.jobs.enabled=false", "diasporum.shop.tax-environment=TEST",
        "diasporum.shop.payment-return-url=https://api.test/api/v1/shop/checkout/return?result=success&orderId={ORDER_ID}",
        "diasporum.shop.payment-cancel-url=https://api.test/api/v1/shop/checkout/return?result=cancelled&orderId={ORDER_ID}"})
@Testcontainers
@Import(ShopCheckoutConcurrencyIntegrationTest.ProviderConfig.class)
class ShopCheckoutConcurrencyIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String KEY = RecordingPaymentProvider.KEY;
    private static final String LOCK_STOCK = "SELECT id FROM inventory_items WHERE variant_id=? FOR UPDATE";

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
    }

    @Autowired RecordingPaymentProvider provider;
    @Autowired SellerService sellers;
    @Autowired ProductService products;
    @Autowired CartService carts;
    @Autowired CheckoutService checkout;
    @Autowired ShippingConfigService shipping;
    @Autowired InventoryService inventory;
    @Autowired DiscountService discounts;
    @Autowired OrderService orders;
    @Autowired PaymentService payments;
    @Autowired PaymentsApi paymentsApi;
    @Autowired ApplicationContext ctx;
    @Autowired DataSource dataSource;
    @Autowired JdbcTemplate jdbc;

    private UUID sellerUser;
    private UUID buyerA;
    private UUID buyerB;
    private UUID sellerId;
    private UUID marketCountryId;
    private UUID shopId;
    private UUID methodId;
    private UUID variantId;
    private final Map<UUID, UUID> addresses = new java.util.HashMap<>();

    @BeforeEach
    void setup() {
        provider.reset();
        addresses.clear();
        jdbc.execute("TRUNCATE tax_transaction_reversals, payment_reconciliation_items,payment_reconciliation_runs,"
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
        sellerUser = user("race-seller");
        buyerA = user("race-buyer-a");
        buyerB = user("race-buyer-b");
        marketCountryId = jdbc.queryForObject("SELECT id FROM countries ORDER BY iso2 LIMIT 1", UUID.class);
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,buyer_checkout_enabled,"
                + "seller_onboarding_enabled,shipping_enabled,tax_enabled,default_currency,supported_currencies) "
                + "VALUES(?,'ACTIVE',true,true,true,true,'USD',ARRAY['USD'])", marketCountryId);
        jdbc.update("INSERT INTO tax_provider_configurations(provider_key,country_id,environment,is_enabled,"
                + "non_secret_configuration) VALUES('NO_COLLECTION',?,'TEST',true,"
                + "'{\"approvalReference\":\"test-approval\"}'::jsonb)", marketCountryId);
        UUID categoryId = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", categoryId,
                "race-cat-" + categoryId.toString().substring(0, 8));
        sellerId = sellers.createSeller(sellerUser, "INDIVIDUAL", null, marketCountryId, "Seller Legal",
                "Seller Display").id();
        shopId = sellers.createShop(sellerUser, sellerId, "Race Shop", "Checkout race test shop", marketCountryId)
                .shop().id();
        sellers.updateShippingProfile(sellerUser, shopId, new ShippingProfileInput(
                new AddressInput(marketCountryId, "1 Test St", null, "Testville", null, "12345"), 1, 3, null, null,
                null, null));
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Domestic", List.of(marketCountryId));
        methodId = shipping.saveMethod(sellerUser, shopId, zone.id(), null,
                new ShippingMethodInput("Standard", "FLAT_RATE", "USD", new ShippingRules(500L, null, null, null, 2, 5)))
                .id();
        sellers.updatePolicy(sellerUser, shopId, "RETURNS", "30-day returns accepted.");
        sellers.submitShop(sellerUser, shopId);
        UUID image = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,'PRODUCT','PUBLIC','READY','image/jpeg')", image, sellerUser,
                "k/" + image);
        SellerProduct product = products.create(sellerUser, shopId, new ProductInput(categoryId, "Jacket", "Nice",
                "Brand", "NEW", Map.of(), List.of(), List.of(image), List.of(marketCountryId),
                List.of(new VariantInput(null, "M", "SKU-R", null, 500, null, null, null, List.of(),
                        List.of(new PriceInput(marketCountryId, "USD", 4000, null)), 50))));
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
            jdbc.update("INSERT INTO payment_provider_capabilities(provider_key,capability,platform_country_id,"
                    + "country_id,currency_code,payment_method,verification_status,source_url,verified_on,is_enabled) "
                    + "VALUES(?,?,?,?,'USD',?,'VERIFIED_SUPPORTED','https://example.invalid/docs',current_date,true)",
                    KEY, cap[0], marketCountryId, marketCountryId, cap[1]);
        }
        UUID providerAccountId = jdbc.queryForObject("INSERT INTO payment_provider_accounts(provider_key,account_label,"
                + "merchant_country_id,environment,secret_reference,status,compliance_approved_at,compliance_reference) "
                + "VALUES(?,'platform',?,'TEST','TEST_SECRET','ACTIVE',now(),'TEST-APPROVAL') RETURNING id", UUID.class,
                KEY, marketCountryId);
        jdbc.update("INSERT INTO marketplace_collection_routes(market_country_id,currency_code,payment_method,"
                + "provider_account_id,is_active) VALUES(?,'USD','CARD',?,true)", marketCountryId, providerAccountId);
        jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,destination_type,"
                + "provider_account_id,is_active) VALUES(?,'USD','CONNECTED_ACCOUNT',?,true)", marketCountryId,
                providerAccountId);
        jdbc.update("INSERT INTO settlement_funding_routes(collection_account_id,payout_account_id,currency_code,"
                + "funding_mechanism,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'USD','SAME_PROVIDER_BALANCE',true,now(),'TEST-APPROVAL')", providerAccountId,
                providerAccountId);
        UUID spa = jdbc.queryForObject("INSERT INTO seller_payment_accounts(seller_id,provider_key,connected_account_id,"
                + "account_type,onboarding_status,charges_enabled,payouts_enabled,details_submitted) "
                + "VALUES(?,?,'acct_seller','EXPRESS','COMPLETE',true,true,true) RETURNING id", UUID.class, sellerId, KEY);
        paymentsApi.upsertConnectedAccount(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, marketCountryId),
                KEY, spa, "acct_seller", marketCountryId, sellerUser);
        paymentsApi.syncConnectedAccount(spa, true, true, false, false);
    }

    private UUID user(String subject) {
        UUID userId = IdentityTestSupport.provision(ctx, ISSUER, subject + "-" + UUID.randomUUID());
        jdbc.update("UPDATE profiles SET profile_completed_at=now() WHERE id=?", userId);
        return userId;
    }

    // ------------------------------------------------------------------ helpers

    private void stock(int onHand) {
        jdbc.update("UPDATE inventory_items SET quantity_on_hand=? WHERE variant_id=?", onHand, variantId);
    }

    /**
     * Quotes one jacket for the buyer with the given codes. The cart stays as it is while orders
     * await payment and is converted when one is paid, so the jacket is added only to an empty cart.
     */
    private CheckoutQuote quote(UUID buyer, String... codes) {
        if (jdbc.queryForObject("SELECT count(*)::int FROM shopping_cart_items i JOIN shopping_carts c ON c.id=i.cart_id "
                + "WHERE c.user_id=? AND c.status='ACTIVE'", Integer.class, buyer) == 0) {
            carts.add(buyer, variantId, 1, marketCountryId, "USD");
        }
        UUID address = addresses.computeIfAbsent(buyer, b -> carts.createAddress(b,
                new AddressInput(marketCountryId, "9 Buyer Rd", null, "Town", null, "10001")).id());
        CheckoutQuote quote = checkout.quote(buyer, new QuoteRequest(marketCountryId, "USD", address, "Buyer", null,
                Map.of(shopId, "METHOD:" + methodId), List.of(codes)));
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        return quote;
    }

    private UUID place(UUID buyer, CheckoutQuote quote) {
        return checkout.place(buyer, quote.checkoutSessionId(), quote.paymentMethods().getFirst().optionKey())
                .orderId();
    }

    private UUID code(String code, Integer totalLimit, Integer perUserLimit) {
        return discounts.create(sellerUser, shopId, new DiscountCodeInput(code, "PERCENTAGE", new BigDecimal("10"),
                null, null, totalLimit, perUserLimit, Instant.now().minusSeconds(60), Instant.now().plusSeconds(86400)))
                .id();
    }

    private String checkoutId(UUID orderId) {
        return jdbc.queryForObject("SELECT provider_checkout_id FROM marketplace_payments WHERE order_id=?", String.class,
                orderId);
    }

    private void pay(UUID orderId) {
        provider.markPaid(checkoutId(orderId));
        payments.reconcilePayment(orderId);
    }

    private void expirePayment(UUID orderId) {
        provider.checkouts.put(checkoutId(orderId), new CheckoutStatus("EXPIRED", null, null, "expired",
                "The checkout expired."));
        payments.reconcilePayment(orderId);
    }

    private int activeReserved() {
        return jdbc.queryForObject("SELECT COALESCE(sum(r.quantity),0)::int FROM inventory_reservations r "
                + "JOIN inventory_items ii ON ii.id=r.inventory_item_id WHERE ii.variant_id=? AND r.status='ACTIVE'",
                Integer.class, variantId);
    }

    private int ordersOf(UUID buyer) {
        return jdbc.queryForObject("SELECT count(*)::int FROM orders WHERE customer_user_id=?", Integer.class, buyer);
    }

    private static String reason(Object outcome) {
        return assertInstanceOf(ResponseStatusException.class, outcome, () -> "expected a refusal, got " + outcome)
                .getReason();
    }

    /**
     * Runs each call in its own thread (each call opens its own transactions) while this test holds
     * {@code lockSql}'s row locks on a separate connection, and lets them go only once all of them
     * are waiting on a lock. With {@code inOrder} each call is started only after the previous one
     * waits, so they take the lock in that order (PostgreSQL queues row-lock waiters first come,
     * first served); otherwise a latch starts them together. Returns each call's result, or the
     * exception it threw, in call order.
     */
    private List<Object> raceBehindLock(String lockSql, Object lockArg, boolean inOrder, List<Callable<?>> calls)
            throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(calls.size());
        try (Connection blocker = dataSource.getConnection()) {
            blocker.setAutoCommit(false);
            try (PreparedStatement lock = blocker.prepareStatement(lockSql)) {
                lock.setObject(1, lockArg);
                lock.executeQuery().close();
            }
            CountDownLatch start = new CountDownLatch(1);
            List<Future<Object>> futures = new ArrayList<>();
            for (Callable<?> call : calls) {
                futures.add(pool.submit(() -> {
                    start.await();
                    try {
                        return call.call();
                    } catch (Exception e) {
                        return e;
                    }
                }));
                if (inOrder) {
                    start.countDown();
                    awaitLockWaiters(futures.size());
                }
            }
            start.countDown();
            awaitLockWaiters(calls.size());
            blocker.commit();
            List<Object> outcomes = new ArrayList<>();
            for (Future<Object> f : futures) {
                outcomes.add(f.get(60, TimeUnit.SECONDS));
            }
            return outcomes;
        } finally {
            pool.shutdownNow();
        }
    }

    /** Waits until {@code n} sessions of this database are blocked on a lock. */
    private void awaitLockWaiters(int n) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
        while (jdbc.queryForObject("SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() "
                + "AND wait_event_type='Lock'", Integer.class) < n) {
            if (System.nanoTime() > deadline) {
                fail("Expected " + n + " transactions waiting on a lock");
            }
            Thread.sleep(20);
        }
    }

    // ------------------------------------------------------------------ stock

    @Test
    void twoBuyersPlacingAtOnceCannotBothReserveTheLastUnit() throws Exception {
        stock(1);
        CheckoutQuote quoteA = quote(buyerA);
        CheckoutQuote quoteB = quote(buyerB);

        List<Object> outcomes = raceBehindLock(LOCK_STOCK, variantId, false, List.of(
                () -> place(buyerA, quoteA), () -> place(buyerB, quoteB)));

        long placed = outcomes.stream().filter(UUID.class::isInstance).count();
        assertEquals(1, placed, () -> "outcomes=" + outcomes);
        Object refused = outcomes.stream().filter(o -> !(o instanceof UUID)).findFirst().orElseThrow();
        assertEquals("OUT_OF_STOCK:Jacket", reason(refused));
        assertEquals(1, activeReserved());
        assertEquals(1, ordersOf(buyerA) + ordersOf(buyerB));
    }

    @Test
    void aStockAdjustmentQueuedBehindACheckoutSeesItsReservation() throws Exception {
        stock(1);
        CheckoutQuote quoteA = quote(buyerA);

        List<Object> outcomes = raceBehindLock(LOCK_STOCK, variantId, true, List.of(
                () -> place(buyerA, quoteA),
                () -> inventory.adjust(sellerUser, shopId, variantId, null, -1, "ADJUSTMENT", "Recount", null)));

        assertInstanceOf(UUID.class, outcomes.get(0), () -> "outcomes=" + outcomes);
        assertEquals("STOCK_BELOW_RESERVED", reason(outcomes.get(1)));
        assertEquals(1, (int) jdbc.queryForObject("SELECT quantity_on_hand FROM inventory_items WHERE variant_id=?",
                Integer.class, variantId));
        assertEquals(1, activeReserved());
    }

    @Test
    void aCheckoutQueuedBehindAStockAdjustmentSeesTheNewStock() throws Exception {
        stock(1);
        CheckoutQuote quoteA = quote(buyerA);

        List<Object> outcomes = raceBehindLock(LOCK_STOCK, variantId, true, List.of(
                () -> inventory.adjust(sellerUser, shopId, variantId, null, -1, "DAMAGE", "Broken zip", null),
                () -> place(buyerA, quoteA)));

        assertEquals(0, assertInstanceOf(InventoryRow.class, outcomes.get(0), () -> "outcomes=" + outcomes).onHand());
        assertEquals("OUT_OF_STOCK:Jacket", reason(outcomes.get(1)));
        assertEquals(0, activeReserved());
        assertEquals(0, ordersOf(buyerA));
    }

    // ------------------------------------------------------------------ discount limits

    @Test
    void aSingleUseCodeCannotGoOnASecondOrderWhileTheFirstAwaitsPayment() {
        code("ONCE", null, 1);
        UUID first = place(buyerA, quote(buyerA, "ONCE"));

        // The first order is unpaid, so no redemption exists yet; its use still counts.
        ResponseStatusException e = assertThrows(ResponseStatusException.class,
                () -> place(buyerA, quote(buyerA, "ONCE")));
        assertEquals("DISCOUNT_ALREADY_USED", e.getReason());
        assertEquals(1, ordersOf(buyerA));

        // An unpaid order that is cancelled, or whose payment fails or expires, stops counting.
        orders.cancelOrder(buyerA, first);
        UUID second = place(buyerA, quote(buyerA, "ONCE"));
        expirePayment(second);
        assertEquals("PAYMENT_FAILED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, second));
        UUID third = place(buyerA, quote(buyerA, "ONCE"));

        // Paid, it is a redemption: the code stays used.
        pay(third);
        assertEquals("PLACED", jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, third));
        assertEquals("DISCOUNT_ALREADY_USED", assertThrows(ResponseStatusException.class,
                () -> quote(buyerA, "ONCE")).getReason());
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*)::int FROM discount_redemptions", Integer.class));
    }

    @Test
    void aCodeWithATotalLimitCannotBeOversubscribedByBuyersQuotedTogether() {
        code("FIRST1", 1, null);
        CheckoutQuote quoteA = quote(buyerA, "FIRST1");
        CheckoutQuote quoteB = quote(buyerB, "FIRST1"); // both quoted before either order exists

        place(buyerA, quoteA);
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> place(buyerB, quoteB));
        assertEquals("DISCOUNT_EXHAUSTED", e.getReason());
        assertEquals(409, e.getStatusCode().value());
        assertEquals(0, ordersOf(buyerB));
        assertEquals(1, activeReserved()); // the refused placement holds no stock
    }

    @Test
    void buyersPlacingAtOnceCannotBothUseTheLastUseOfACode() throws Exception {
        code("LAST1", 1, null);
        CheckoutQuote quoteA = quote(buyerA, "LAST1");
        CheckoutQuote quoteB = quote(buyerB, "LAST1");

        // Held on the stock row: the first placement waits there holding the code, the second waits
        // for the code, so it counts the code's uses only after the first placement committed.
        List<Object> outcomes = raceBehindLock(LOCK_STOCK, variantId, false, List.of(
                () -> place(buyerA, quoteA), () -> place(buyerB, quoteB)));

        assertEquals(1, outcomes.stream().filter(UUID.class::isInstance).count(), () -> "outcomes=" + outcomes);
        assertEquals("DISCOUNT_EXHAUSTED",
                reason(outcomes.stream().filter(o -> !(o instanceof UUID)).findFirst().orElseThrow()));
        assertEquals(1, ordersOf(buyerA) + ordersOf(buyerB));
    }

    @Test
    void placingReChecksTheBuyersLimitAgainstTheirOtherUnpaidOrders() {
        code("ONCE2", null, 1);
        CheckoutQuote older = quote(buyerA, "ONCE2");
        CheckoutQuote newer = quote(buyerA, "ONCE2");
        // A newer quote expires the older one; reopen it as if its placement had already begun when
        // the newer quote was priced, so both reach placement with the code.
        jdbc.update("UPDATE checkout_sessions SET status='QUOTED' WHERE id=?", older.checkoutSessionId());

        place(buyerA, older);
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> place(buyerA, newer));
        assertEquals("DISCOUNT_ALREADY_USED", e.getReason());
        assertEquals(1, ordersOf(buyerA));
    }

    @Test
    void aCodeTypedInLowerCaseIsRedeemedWhenTheOrderIsPaid() {
        code("SAVE10", null, 1);
        UUID orderId = place(buyerA, quote(buyerA, " save10 "));
        pay(orderId);

        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*)::int FROM discount_redemptions WHERE order_id=?",
                Integer.class, orderId));
        assertEquals("DISCOUNT_ALREADY_USED", assertThrows(ResponseStatusException.class,
                () -> quote(buyerA, "SAVE10")).getReason());
    }
}
