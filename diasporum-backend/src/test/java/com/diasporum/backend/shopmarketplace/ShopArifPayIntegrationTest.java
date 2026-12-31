package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.CartService;
import com.diasporum.backend.shopmarketplace.internal.application.CheckoutService;
import com.diasporum.backend.shopmarketplace.internal.application.ManualPayoutSettlementService;
import com.diasporum.backend.shopmarketplace.internal.application.ManualRefundService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceFinanceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderLifecycleService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderService;
import com.diasporum.backend.shopmarketplace.internal.application.ProductService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerPayoutService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingConfigService;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider;
import com.diasporum.backend.shopmarketplace.internal.application.TaxService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutQuote;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.OrderDetail;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PlacedOrder;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PriceInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.QuoteRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.RegisterPayoutAccountRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerProduct;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingRules;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingZoneView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.VariantInput;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Shop orders paid with ArifPay's hosted checkout (Ethiopia, ETB), against local stand-ins for
 * ArifPay's API and for Stripe (which is configured, so a Stripe call would be seen, and must never
 * happen). ArifPay is chosen by the payments routing tables only; an order is confirmed only from
 * ArifPay's API (unsigned notify, buyer return, order view); sellers are paid on the manual payout
 * rail; refunds are owed and sent by finance staff (no refund API).
 */
@SpringBootTest(properties = {"diasporum.shop.moderation-mode=AUTO_APPROVE",
        "diasporum.shop.jobs.enabled=false", "diasporum.shop.tax-environment=TEST",
        "diasporum.payments.payout-data-key=" + ShopArifPayIntegrationTest.PAYOUT_KEY,
        "diasporum.shop.payment-return-url=https://api.test/api/v1/shop/checkout/return?result=success&orderId={ORDER_ID}",
        "diasporum.shop.payment-cancel-url=https://api.test/api/v1/shop/checkout/return?result=cancelled&orderId={ORDER_ID}",
        "diasporum.shop.arifpay.notify-url=" + ShopArifPayIntegrationTest.NOTIFY_URL,
        "diasporum.shop.stripe.secret-key=sk_test_must_not_be_used"})
@Testcontainers
@AutoConfigureMockMvc
@Import(ShopArifPayIntegrationTest.TaxConfig.class)
class ShopArifPayIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    static final String PAYOUT_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
    static final String NOTIFY_URL = "https://api.test/api/v1/shop/webhooks/arifpay";
    private static final ObjectMapper JSON = new ObjectMapper();

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    // ------------------------------------------------------------------ ArifPay and Stripe stand-ins

    static final HttpServer ARIFPAY;
    static final HttpServer STRIPE;
    static final List<JsonNode> CREATED = new CopyOnWriteArrayList<>();
    static final AtomicInteger SESSIONS = new AtomicInteger();
    static final AtomicInteger STATUS_CHECKS = new AtomicInteger();
    static final AtomicInteger STRIPE_CALLS = new AtomicInteger();
    /** Per session: what ArifPay reports (transactionStatus), and the totalAmount JSON it reports. */
    static final Map<String, String> STATUS = new ConcurrentHashMap<>();
    static final Map<String, String> TOTAL = new ConcurrentHashMap<>();

    static {
        try {
            ARIFPAY = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            STRIPE = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        ARIFPAY.createContext("/api/checkout/session", ShopArifPayIntegrationTest::arifPay);
        ARIFPAY.start();
        STRIPE.createContext("/", exchange -> {
            STRIPE_CALLS.incrementAndGet();
            respond(exchange, 500, "{\"error\":{\"message\":\"Stripe must not be called for ArifPay orders\"}}");
        });
        STRIPE.start();
    }

    private static void arifPay(HttpExchange exchange) throws IOException {
        if ("POST".equals(exchange.getRequestMethod())) {
            JsonNode request = JSON.readTree(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            CREATED.add(request);
            String id = "SS-" + SESSIONS.incrementAndGet();
            BigDecimal total = BigDecimal.ZERO;
            for (JsonNode item : request.get("items")) {
                total = total.add(item.get("price").decimalValue().multiply(BigDecimal.valueOf(item.get("quantity").asInt())));
            }
            STATUS.put(id, "PENDING");
            TOTAL.put(id, total.toPlainString());
            respond(exchange, 200, "{\"error\":false,\"data\":{\"sessionId\":\"" + id
                    + "\",\"paymentUrl\":\"https://checkout.arifpay.test/" + id + "\"}}");
            return;
        }
        STATUS_CHECKS.incrementAndGet();
        String id = exchange.getRequestURI().getPath().substring("/api/checkout/session/".length());
        if (!STATUS.containsKey(id)) {
            respond(exchange, 404, "{\"error\":true,\"msg\":\"not found\"}");
            return;
        }
        respond(exchange, 200, "{\"error\":false,\"data\":{\"uuid\":\"" + id + "\",\"totalAmount\":" + TOTAL.get(id)
                + ",\"transaction\":{\"transactionId\":\"T-" + id + "\",\"transactionStatus\":\"" + STATUS.get(id)
                + "\"}}}");
    }

    private static void respond(HttpExchange exchange, int code, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(code, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    @AfterAll
    static void stop() {
        ARIFPAY.stop(0);
        STRIPE.stop(0);
    }

    @DynamicPropertySource
    static void providers(DynamicPropertyRegistry registry) {
        registry.add("diasporum.arifpay.base-url", () -> "http://127.0.0.1:" + ARIFPAY.getAddress().getPort());
        registry.add("diasporum.arifpay.api-key", () -> "test-merchant-key");
        registry.add("diasporum.shop.stripe.api-base", () -> "http://127.0.0.1:" + STRIPE.getAddress().getPort());
    }

    /** A tax engine that files in the platform's account (as Stripe Tax does): 10% of every line. */
    static class FilingTaxProvider implements TaxProvider {
        static final String KEY = "TEST_FILING_TAX";
        final AtomicInteger filed = new AtomicInteger();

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
            Map<String, LineTax> lines = new HashMap<>();
            Map<String, LineTax> shipping = new HashMap<>();
            long total = 0;
            for (TaxLine line : request.lines()) {
                total += line.amountMinor() / 10;
                lines.put(line.reference(), new LineTax(line.amountMinor() / 10, new BigDecimal("0.10"), "ET", "VAT"));
            }
            for (TaxShipping line : request.shipping()) {
                total += line.amountMinor() / 10;
                shipping.put(line.reference(), new LineTax(line.amountMinor() / 10, new BigDecimal("0.10"), "ET", "VAT"));
            }
            return new TaxResult("filing-" + UUID.randomUUID(), lines, shipping, total, "PROVIDER", "test");
        }

        @Override
        public boolean recordsTransactions() {
            return true;
        }

        @Override
        public String recordTransaction(String providerCalculationId, String reference, String idempotencyKey) {
            filed.incrementAndGet();
            return "tax_txn_" + providerCalculationId;
        }

        @Override
        public String reverseTransaction(String providerTransactionId, String reference, long refundedAmountMinor,
                String currency, String idempotencyKey) {
            return "tax_rev_" + reference;
        }
    }

    @TestConfiguration
    static class TaxConfig {
        @Bean
        FilingTaxProvider filingTaxProvider() {
            return new FilingTaxProvider();
        }
    }

    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired SellerService sellers;
    @Autowired ProductService products;
    @Autowired CartService carts;
    @Autowired CheckoutService checkout;
    @Autowired ShippingConfigService shipping;
    @Autowired OrderService orders;
    @Autowired OrderLifecycleService lifecycle;
    @Autowired SellerPayoutService sellerPayouts;
    @Autowired PaymentsAdminService paymentsAdmin;
    @Autowired ManualPayoutSettlementService manualPayouts;
    @Autowired ManualRefundService manualRefunds;
    @Autowired MarketplaceFinanceAdminService finance;
    @Autowired TaxService taxes;
    @Autowired FilingTaxProvider filingTax;

    UUID et;
    UUID admin;
    UUID buyerUser;
    UUID categoryId;
    UUID arifPayAccount;
    UUID collectionRoute;
    Shop shop;

    record Shop(UUID owner, UUID sellerId, UUID shopId, UUID methodId, UUID variantId) {
    }

    @BeforeEach
    void setup() {
        CREATED.clear();
        STATUS.clear();
        TOTAL.clear();
        STRIPE_CALLS.set(0);
        filingTax.filed.set(0);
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
        et = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'", UUID.class);
        admin = user("ap-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')", admin);
        buyerUser = user("ap-buyer");
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,buyer_checkout_enabled,"
                + "seller_onboarding_enabled,shipping_enabled,tax_enabled,default_currency,supported_currencies) "
                + "VALUES(?,'ACTIVE',true,true,true,true,'ETB',ARRAY['ETB'])", et);
        jdbc.update("INSERT INTO tax_provider_configurations(provider_key,country_id,environment,is_enabled,"
                + "non_secret_configuration) VALUES('NO_COLLECTION',?,'TEST',true,"
                + "'{\"approvalReference\":\"test-approval\"}'::jsonb)", et);
        jdbc.update("INSERT INTO marketplace_commission_rules(commission_basis_points,priority,status) "
                + "VALUES(1000,0,'ACTIVE')");
        categoryId = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", categoryId,
                "ap-cat-" + categoryId.toString().substring(0, 8));
        configureRouting();
        shop = shop("Addis Crafts", "Scarf", 3000, "1000 2345 6789");
    }

    /**
     * What an admin enables for Ethiopia: ArifPay collects ETB from ET buyers into the platform's
     * Ethiopian ArifPay account; finance pays ET sellers' banks from it on the manual rail.
     */
    private void configureRouting() {
        jdbc.update("UPDATE payment_providers SET is_active=true,operational_status='OPERATIONAL' "
                + "WHERE provider_key IN ('ARIFPAY',?)", PaymentsApi.MANUAL_PAYOUT_PROVIDER);
        capability("ARIFPAY", "COLLECT_PAYMENT", "ETB", "ARIFPAY");
        arifPayAccount = account("ARIFPAY", "arifpay-et");
        collectionRoute = jdbc.queryForObject("INSERT INTO marketplace_collection_routes(market_country_id,"
                + "buyer_country_id,currency_code,payment_method,provider_account_id,is_active) "
                + "VALUES(?,?,'ETB','ARIFPAY',?,true) RETURNING id", UUID.class, et, et, arifPayAccount);
        capability(PaymentsApi.MANUAL_PAYOUT_PROVIDER, "PAYOUT_TO_BANK", "ETB", null);
        UUID manualAccount = account(PaymentsApi.MANUAL_PAYOUT_PROVIDER, "treasury-et");
        jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,destination_type,"
                + "provider_account_id,is_active) VALUES(?,'ETB','BANK_ACCOUNT',?,true)", et, manualAccount);
        jdbc.update("INSERT INTO settlement_funding_routes(collection_account_id,payout_account_id,currency_code,"
                + "funding_mechanism,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'ETB','PLATFORM_TREASURY_TRANSFER',true,now(),'TREASURY-APPROVAL')", arifPayAccount,
                manualAccount);
    }

    void capability(String providerKey, String capability, String currency, String method) {
        jdbc.update("INSERT INTO payment_provider_capabilities(provider_key,capability,platform_country_id,"
                + "country_id,currency_code,payment_method,verification_status,source_url,verified_on,is_enabled) "
                + "VALUES(?,?,?,?,?,?,'VERIFIED_SUPPORTED','https://example.invalid/docs',current_date,true)",
                providerKey, capability, et, et, currency, method);
    }

    UUID account(String providerKey, String label) {
        return jdbc.queryForObject("INSERT INTO payment_provider_accounts(provider_key,account_label,merchant_country_id,"
                + "environment,secret_reference,status,compliance_approved_at,compliance_reference,settlement_currencies) "
                + "VALUES(?,?,?,'TEST','TEST_SECRET','ACTIVE',now(),'TEST-APPROVAL',ARRAY['ETB']) RETURNING id",
                UUID.class, providerKey, label, et);
    }

    UUID user(String subject) {
        UUID userId = IdentityTestSupport.provision(ctx, ISSUER, subject + "-" + UUID.randomUUID());
        jdbc.update("UPDATE profiles SET profile_completed_at=now() WHERE id=?", userId);
        return userId;
    }

    /** An ET shop selling one product in ETB, whose seller is paid to a verified bank account (manual rail). */
    Shop shop(String name, String productName, long priceMinor, String bankAccount) {
        UUID owner = user("ap-seller");
        UUID seller = sellers.createSeller(owner, "INDIVIDUAL", null, et, name + " Legal", name).id();
        UUID shopId = sellers.createShop(owner, seller, name, "Handmade", et).shop().id();
        sellers.updateShippingProfile(owner, shopId, new ShippingProfileInput(
                new AddressInput(et, "1 Bole Rd", null, "Addis Ababa", null, "1000"), 1, 3, null, null, null, null));
        ShippingZoneView zone = shipping.saveZone(owner, shopId, null, "Ethiopia", List.of(et));
        UUID method = shipping.saveMethod(owner, shopId, zone.id(), null, new ShippingMethodInput("Courier",
                "FLAT_RATE", "ETB", new ShippingRules(500L, null, null, null, 2, 5))).id();
        sellers.updatePolicy(owner, shopId, "RETURNS", "14-day returns.");
        sellers.submitShop(owner, shopId);
        UUID image = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,'PRODUCT','PUBLIC','READY','image/jpeg')", image, owner,
                "k/" + image);
        SellerProduct product = products.create(owner, shopId, new ProductInput(categoryId, productName, "Woven",
                "Brand", "NEW", Map.of(), List.of(), List.of(image), List.of(et),
                List.of(new VariantInput(null, "One size", "SKU-" + productName, null, 200, null, null, null, List.of(),
                        List.of(new PriceInput(et, "ETB", priceMinor, null)), 5))));
        products.publish(owner, shopId, product.id());
        UUID payoutAccount = sellerPayouts.register(owner, shopId, new RegisterPayoutAccountRequest("BANK_ACCOUNT",
                "MANUAL_PAYOUT", "ETB", "Dashen Bank", name + " Owner", bankAccount, null)).accounts().stream()
                .filter(a -> "MANUAL_PAYOUT".equals(a.providerKey())).findFirst().orElseThrow().id();
        paymentsAdmin.setPayeeAccountStatus(admin, payoutAccount, "VERIFIED", "Bank letter checked by finance");
        return new Shop(owner, seller, shopId, method, product.variants().getFirst().id());
    }

    UUID address() {
        return carts.createAddress(buyerUser, new AddressInput(et, "9 Piassa", null, "Addis Ababa", null, "1000")).id();
    }

    CheckoutQuote quote(Shop... shops) {
        Map<UUID, String> methods = new HashMap<>();
        for (Shop s : shops) {
            carts.add(buyerUser, s.variantId(), 1, et, "ETB");
            methods.put(s.shopId(), "METHOD:" + s.methodId());
        }
        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(et, "ETB", address(), "Buyer", "+251911223344",
                methods, List.of(), "ET"));
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        return quote;
    }

    PlacedOrder place(Shop... shops) {
        PlacedOrder placed = checkout.place(buyerUser, quote(shops).checkoutSessionId(), null, "ET");
        assertEquals("ARIFPAY", placed.paymentProvider());
        return placed;
    }

    String session(UUID orderId) {
        return jdbc.queryForObject("SELECT provider_checkout_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId);
    }

    void notifyArifPay(String sessionId, String nonce) throws Exception {
        Map<String, Object> callback = new HashMap<>();
        callback.put("sessionId", sessionId);
        callback.put("transactionStatus", "SUCCESS"); // a hint only: ArifPay's API is asked
        if (nonce != null) {
            callback.put("nonce", nonce);
        }
        String body = JSON.writeValueAsString(callback);
        mvc.perform(post("/api/v1/shop/webhooks/arifpay").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());
    }

    String orderStatus(UUID orderId) {
        return jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId);
    }

    long balance(String account) {
        String sign = "PLATFORM.CASH".equals(account) ? "CASE entry_side WHEN 'DEBIT' THEN 1 ELSE -1 END"
                : "CASE entry_side WHEN 'CREDIT' THEN 1 ELSE -1 END";
        return jdbc.queryForObject("SELECT COALESCE(sum(" + sign + "*amount_minor),0) FROM marketplace_ledger_entries "
                + "WHERE ledger_account_code=?", Long.class, account);
    }

    long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    long notifications(UUID recipient, String title) {
        return count("SELECT count(*) FROM notifications WHERE recipient_user_id=? AND title=?", recipient, title);
    }

    void assertLedgerBalanced() {
        assertEquals(0L, count("SELECT COALESCE(sum(CASE entry_side WHEN 'DEBIT' THEN amount_minor "
                + "ELSE -amount_minor END),0) FROM marketplace_ledger_entries"));
    }

    // ------------------------------------------------------------------ tests

    @Test
    void anEthiopianBuyerPaysWithArifPayAndTheSellerIsPaidOnTheManualRail() throws Exception {
        PlacedOrder placed = place(shop);
        UUID orderId = placed.orderId();
        assertTrue(placed.paymentUrl().startsWith("https://checkout.arifpay.test/SS-"), placed.paymentUrl());
        assertEquals("https://api.test/api/v1/shop/checkout/return", placed.paymentReturnUrlPrefix());
        assertEquals(collectionRoute, jdbc.queryForObject("SELECT collection_route_id FROM marketplace_payments "
                + "WHERE order_id=?", UUID.class, orderId));

        JsonNode sent = CREATED.getLast();
        assertEquals(NOTIFY_URL, sent.get("notifyUrl").asString());
        assertEquals("251911223344", sent.get("phone").asString());
        assertTrue(sent.get("nonce").asString().startsWith(orderId + "."));
        assertTrue(sent.get("successUrl").asString().endsWith("result=success&orderId=" + orderId));
        assertTrue(sent.get("errorUrl").asString().contains("result=error"));
        assertEquals(1, sent.get("items").size());
        assertEquals(0, new BigDecimal("35.00").compareTo(sent.get("items").get(0).get("price").decimalValue()));
        // Stock is held past the page's expiry (31+ minutes), like the Stripe rule.
        assertTrue(count("SELECT count(*) FROM inventory_reservations r JOIN orders o "
                + "ON o.checkout_session_id=r.checkout_session_id WHERE o.id=? AND r.status='ACTIVE' "
                + "AND r.expires_at>now()+interval '31 minutes'", orderId) > 0);
        assertEquals("PAYMENT_PENDING", orderStatus(orderId));

        String sessionId = session(orderId);
        STATUS.put(sessionId, "SUCCESS");
        notifyArifPay(sessionId, sent.get("nonce").asString());

        assertEquals("PLACED", orderStatus(orderId));
        UUID so = jdbc.queryForObject("SELECT id FROM seller_orders WHERE order_id=?", UUID.class, orderId);
        assertEquals("PLACED", jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, so));
        assertEquals("T-" + sessionId, jdbc.queryForObject("SELECT provider_charge_id FROM marketplace_payments "
                + "WHERE order_id=? AND status='SUCCEEDED'", String.class, orderId));
        assertEquals(3500, balance("PLATFORM.CASH"));
        long commission = jdbc.queryForObject("SELECT commission_amount_minor FROM seller_orders WHERE id=?", Long.class, so);
        assertTrue(commission > 0);
        assertEquals(1, notifications(buyerUser, "Order confirmed"));

        lifecycle.releaseSellerOrder(so);
        UUID payoutId = jdbc.queryForObject("SELECT id FROM marketplace_payouts WHERE status='AWAITING_MANUAL_PAYMENT' "
                + "AND marketplace_seller_id=?", UUID.class, shop.sellerId());
        assertEquals(3500 - commission, (long) jdbc.queryForObject("SELECT amount_minor FROM marketplace_payouts "
                + "WHERE id=?", Long.class, payoutId));
        assertEquals(0, count("SELECT count(*) FROM seller_transfers"), "no provider transfer for ArifPay orders");
        manualPayouts.markPaid(admin, payoutId, "CBE-FT-001", "Treasury transfer");
        assertEquals(commission, balance("PLATFORM.CASH"), "only the commission stays with the platform");
        assertEquals(0, balance("SELLER.RESERVED"));
        assertLedgerBalanced();
        assertEquals(0, STRIPE_CALLS.get(), "Stripe is configured but never called");
    }

    @Test
    void aPaymentForAnotherAmountIsFlaggedAndNeverFulfilled() throws Exception {
        UUID orderId = place(shop).orderId();
        String sessionId = session(orderId);
        STATUS.put(sessionId, "SUCCESS");
        TOTAL.put(sessionId, "null"); // ArifPay did not say what it collected
        notifyArifPay(sessionId, null);
        assertEquals("PAYMENT_PENDING", orderStatus(orderId));
        assertEquals("AMOUNT_MISMATCH", jdbc.queryForObject("SELECT failure_code FROM marketplace_payments "
                + "WHERE order_id=?", String.class, orderId));

        TOTAL.put(sessionId, "30.00");
        notifyArifPay(sessionId, null);
        assertEquals("PAYMENT_PENDING", orderStatus(orderId));
        Map<String, Object> payment = jdbc.queryForMap("SELECT status,failure_code,failure_message FROM marketplace_payments "
                + "WHERE order_id=?", orderId);
        assertEquals("PROCESSING", payment.get("status"));
        assertEquals("AMOUNT_MISMATCH", payment.get("failure_code"));
        assertTrue(String.valueOf(payment.get("failure_message")).contains("3000 ETB"), payment.toString());
        assertEquals(0, count("SELECT count(*) FROM marketplace_ledger_transactions"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> flagged = (List<Map<String, Object>>) finance.failures(admin).get("flaggedPayments");
        assertEquals(1, flagged.size());
        assertEquals(0, STRIPE_CALLS.get());
    }

    @Test
    void duplicateAndLateNotificationsChangeNothingTwice() throws Exception {
        UUID orderId = place(shop).orderId();
        String sessionId = session(orderId);
        STATUS.put(sessionId, "SUCCESS");
        for (int i = 0; i < 3; i++) {
            notifyArifPay(sessionId, orderId + ".abcdefgh");
        }
        assertEquals("PLACED", orderStatus(orderId));
        assertEquals(1, count("SELECT count(*) FROM marketplace_ledger_transactions WHERE event_type='ORDER_PAYMENT'"));
        assertEquals(1, count("SELECT count(*) FROM marketplace_payment_transactions WHERE transaction_type='CAPTURE'"));
        assertEquals(1, notifications(buyerUser, "Order confirmed"));
        assertEquals(1, notifications(shop.owner(), "New order"));
        assertLedgerBalanced();
    }

    @Test
    void theBuyersReturnConfirmsThePaymentWithArifPayWithoutANotification() throws Exception {
        UUID orderId = place(shop).orderId();
        String sessionId = session(orderId);
        // A return while ArifPay still says pending proves nothing.
        mvc.perform(get("/api/v1/shop/checkout/return").param("orderId", orderId.toString()).param("result", "success"))
                .andExpect(status().isOk());
        assertEquals("PAYMENT_PENDING", orderStatus(orderId));

        STATUS.put(sessionId, "SUCCESS");
        int checks = STATUS_CHECKS.get();
        mvc.perform(get("/api/v1/shop/checkout/return").param("orderId", orderId.toString()).param("result", "success"))
                .andExpect(status().isOk());
        assertTrue(STATUS_CHECKS.get() > checks, "the return asked ArifPay");
        assertEquals("PLACED", orderStatus(orderId));
        OrderDetail detail = orders.detail(buyerUser, orderId);
        assertEquals("SUCCEEDED", detail.paymentStatus());
        assertEquals("ARIFPAY", detail.paymentProvider());
        assertEquals("https://api.test/api/v1/shop/checkout/return", detail.paymentReturnUrlPrefix());

        mvc.perform(get("/api/v1/shop/checkout/return").param("orderId", orderId.toString()).param("result", "error"))
                .andExpect(status().isOk()).andExpect(content().string(
                        org.hamcrest.Matchers.containsString("did not go through")));
    }

    @Test
    void theOrderViewAlsoConfirmsAPaidPage() {
        UUID orderId = place(shop).orderId();
        STATUS.put(session(orderId), "SUCCESS");
        assertEquals("PLACED", orders.detail(buyerUser, orderId).status());
    }

    @Test
    void anExpiredPageFreesTheStockAndAPaymentThatStillLandsIsOwedBack() throws Exception {
        UUID orderId = place(shop).orderId();
        String sessionId = session(orderId);
        jdbc.update("UPDATE inventory_reservations SET expires_at=now()-interval '1 minute',"
                + "created_at=now()-interval '2 hours' WHERE status='ACTIVE'");
        lifecycle.expireStaleSessions(); // ArifPay still says PENDING and never reports expiry itself
        assertEquals("PAYMENT_FAILED", orderStatus(orderId));
        assertEquals("CHECKOUT_EXPIRED", jdbc.queryForObject("SELECT failure_code FROM marketplace_payments "
                + "WHERE order_id=?", String.class, orderId));
        assertEquals(0, count("SELECT count(*) FROM inventory_reservations WHERE status='ACTIVE'"));

        // The buyer paid anyway: the money is owed back by hand.
        STATUS.put(sessionId, "SUCCESS");
        notifyArifPay(sessionId, null);
        assertEquals("PAYMENT_FAILED", orderStatus(orderId));
        Map<String, Object> refund = jdbc.queryForMap("SELECT id,status,settlement_mode,amount_minor FROM marketplace_refunds");
        assertEquals("PENDING", refund.get("status"));
        assertEquals("MANUAL", refund.get("settlement_mode"));
        assertEquals(3500L, refund.get("amount_minor"));
        assertEquals(3500, balance("PLATFORM.REFUNDS_PAYABLE"));
        assertEquals(1, notifications(buyerUser, "Refund being processed"));
        assertEquals(1, manualRefunds.awaiting(admin).size());

        manualRefunds.markPaid(admin, (UUID) refund.get("id"), "TELEBIRR-REF-77", null);
        assertEquals(0, balance("PLATFORM.REFUNDS_PAYABLE"));
        assertEquals(0, balance("PLATFORM.CASH"));
        assertLedgerBalanced();
        assertEquals(0, STRIPE_CALLS.get());
    }

    @Test
    void aPageTheBuyerCancelledFailsTheOrder() throws Exception {
        UUID orderId = place(shop).orderId();
        String sessionId = session(orderId);
        STATUS.put(sessionId, "CANCELLED");
        notifyArifPay(sessionId, null);
        assertEquals("PAYMENT_FAILED", orderStatus(orderId));
        assertEquals("CANCELLED_BY_CUSTOMER", jdbc.queryForObject("SELECT failure_code FROM marketplace_payments "
                + "WHERE order_id=?", String.class, orderId));
        assertEquals(0, count("SELECT count(*) FROM inventory_reservations WHERE status='ACTIVE'"));
    }

    @Test
    void aRefundWaitsForFinanceToSendItAndTheBuyerSeesItBeingProcessed() throws Exception {
        UUID orderId = place(shop).orderId();
        String sessionId = session(orderId);
        STATUS.put(sessionId, "SUCCESS");
        notifyArifPay(sessionId, null);
        UUID so = jdbc.queryForObject("SELECT id FROM seller_orders WHERE order_id=?", UUID.class, orderId);
        int arifPayCalls = STATUS_CHECKS.get() + SESSIONS.get();

        UUID refundId = lifecycle.refundSellerOrder(so, 3500, "CUSTOMER_REQUEST", shop.owner(), "test-refund-" + so);
        assertEquals(arifPayCalls, STATUS_CHECKS.get() + SESSIONS.get(), "nothing was sent to ArifPay");
        Map<String, Object> refund = jdbc.queryForMap("SELECT status,settlement_mode,provider_refund_id "
                + "FROM marketplace_refunds WHERE id=?", refundId);
        assertEquals("PENDING", refund.get("status"));
        assertEquals("MANUAL", refund.get("settlement_mode"));
        assertNull(refund.get("provider_refund_id"));
        assertEquals(3500, balance("PLATFORM.CASH"), "the money has not left yet");
        assertEquals(3500, balance("PLATFORM.REFUNDS_PAYABLE"));
        assertEquals(0, balance("PLATFORM.COMMISSION_REVENUE"));
        assertEquals(1, notifications(buyerUser, "Refund being processed"));
        assertEquals("PENDING", orders.detail(buyerUser, orderId).sellerOrders().getFirst().refunds().getFirst().status());

        // The provider-refund retry never picks it up, and it is not reported as stuck.
        jdbc.update("UPDATE marketplace_refunds SET created_at=now()-interval '2 days' WHERE id=?", refundId);
        assertEquals(0, lifecycle.retryUncertainRefunds());
        Map<String, Object> failures = finance.failures(admin);
        assertTrue(((List<?>) failures.get("failedRefunds")).isEmpty(), failures.toString());
        assertEquals(1, ((List<?>) failures.get("awaitingManualRefunds")).size());
        List<Map<String, Object>> queue = manualRefunds.awaiting(admin);
        assertEquals(1, queue.size());
        assertEquals("T-" + sessionId, queue.getFirst().get("provider_transaction_id"));
        assertEquals("+251911223344", queue.getFirst().get("buyer_phone"));

        assertEquals("PLATFORM_ADMIN_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> manualRefunds.markPaid(shop.owner(), refundId, "REF-1", null)).getReason());
        assertEquals("SETTLEMENT_REFERENCE_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> manualRefunds.markPaid(admin, refundId, " ", null)).getReason());
        assertEquals("SUCCEEDED", manualRefunds.markPaid(admin, refundId, "CBE-RF-9", "sent by CBE").get("status"));
        manualRefunds.markPaid(admin, refundId, "CBE-RF-9", null); // replay
        assertEquals("MANUAL_REFUND_NOT_AWAITING", assertThrows(ResponseStatusException.class,
                () -> manualRefunds.markPaid(admin, refundId, "OTHER-REF", null)).getReason());
        assertEquals(1, count("SELECT count(*) FROM marketplace_ledger_transactions WHERE event_type='MANUAL_REFUND_PAID'"));
        assertEquals(0, balance("PLATFORM.REFUNDS_PAYABLE"));
        assertEquals(0, balance("PLATFORM.CASH"));
        assertEquals(1, notifications(buyerUser, "Refund sent"));
        assertEquals(1, count("SELECT count(*) FROM audit_logs WHERE action_key='SHOP_MANUAL_REFUND_PAID' "
                + "AND target_id=?", refundId));
        assertTrue(manualRefunds.awaiting(admin).isEmpty());
        assertLedgerBalanced();

        Map<String, Object> run = finance.reconcile(admin, Instant.now().minus(3, ChronoUnit.DAYS),
                Instant.now().plus(1, ChronoUnit.MINUTES), false);
        assertEquals("MATCHED", jdbc.queryForObject("SELECT status FROM payment_reconciliation_items WHERE run_id=? "
                + "AND item_type='REFUND'", String.class, run.get("runId")));
        assertEquals(0, STRIPE_CALLS.get());

        // With provider statements: ArifPay has no statement API and says so; the configured Stripe
        // account is only read (one balance-transactions page, which this stub refuses), and neither
        // fails the run.
        Map<String, Object> withStatements = finance.reconcile(admin, Instant.now().minus(3, ChronoUnit.DAYS),
                Instant.now().plus(1, ChronoUnit.MINUTES));
        @SuppressWarnings("unchecked")
        var statements = (List<Map<String, Object>>) withStatements.get("providerStatements");
        assertEquals("STATEMENT_NOT_SUPPORTED", statements.stream().filter(s -> "ARIFPAY".equals(s.get("providerKey")))
                .findFirst().orElseThrow().get("status"));
        assertEquals("FAILED", statements.stream().filter(s -> "STRIPE".equals(s.get("providerKey")))
                .findFirst().orElseThrow().get("status"));
        assertEquals(1, STRIPE_CALLS.get());
        assertEquals("MATCHED", jdbc.queryForObject("SELECT status FROM payment_reconciliation_items WHERE run_id=? "
                + "AND item_type='REFUND'", String.class, withStatements.get("runId")));
    }

    // ------------------------------------------------------------------ manual payouts after refunds

    /** An order paid with ArifPay and released: its earnings wait for finance as a manual payout. */
    UUID releasedOrder() throws Exception {
        UUID orderId = place(shop).orderId();
        String sessionId = session(orderId);
        STATUS.put(sessionId, "SUCCESS");
        notifyArifPay(sessionId, null);
        UUID so = jdbc.queryForObject("SELECT id FROM seller_orders WHERE order_id=?", UUID.class, orderId);
        lifecycle.releaseSellerOrder(so);
        return so;
    }

    UUID awaitingPayout() {
        return jdbc.queryForObject("SELECT id FROM marketplace_payouts WHERE status='AWAITING_MANUAL_PAYMENT'",
                UUID.class);
    }

    long payoutAmount(UUID payoutId) {
        return count("SELECT amount_minor FROM marketplace_payouts WHERE id=?", payoutId);
    }

    long paidOut(UUID payoutId) {
        return count("SELECT COALESCE(sum(e.amount_minor),0) FROM marketplace_ledger_entries e JOIN "
                + "marketplace_ledger_transactions t ON t.id=e.ledger_transaction_id WHERE t.event_type='PAYOUT_COMPLETED' "
                + "AND t.marketplace_payout_id=? AND e.ledger_account_code='PLATFORM.CASH'", payoutId);
    }

    String refusal(UUID payoutId, String reference) {
        return assertThrows(ResponseStatusException.class, () -> manualPayouts.markPaid(admin, payoutId, reference,
                null)).getReason();
    }

    @Test
    void aReturnRefundTakesTheSellersShareOutOfTheQueuedManualPayout() throws Exception {
        UUID so = releasedOrder(); // 35.00 ETB, 10% commission: 31.50 queued for finance
        UUID payoutId = awaitingPayout();
        assertEquals(3150, payoutAmount(payoutId));
        assertEquals(3150, balance("SELLER.RESERVED"));

        // A return refunds 20.00: the seller bears 18.00 of it, the platform gives back 2.00 of commission.
        lifecycle.refundSellerOrder(so, 2000, "RETURN", shop.owner(), "return:test-" + so);
        assertEquals(1350, payoutAmount(payoutId), "the queued payout drops by the seller's share");
        assertEquals(1350L, count("SELECT amount_minor FROM marketplace_payout_items WHERE payout_id=?", payoutId));
        assertEquals("AWAITING_MANUAL_PAYMENT", jdbc.queryForObject("SELECT status FROM marketplace_payouts WHERE id=?",
                String.class, payoutId));
        assertEquals(1350, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"), "the seller owes nothing and is owed nothing else");

        manualPayouts.markPaid(admin, payoutId, "CBE-FT-002", null);
        assertEquals(1350, paidOut(payoutId), "finance pays only what is still due");
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertLedgerBalanced();
    }

    @Test
    void aFullRefundCancelsTheQueuedManualPayout() throws Exception {
        UUID so = releasedOrder();
        UUID payoutId = awaitingPayout();

        lifecycle.refundSellerOrder(so, 3500, "RETURN", shop.owner(), "return:test-" + so);
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM marketplace_payouts WHERE id=?", String.class,
                payoutId));
        assertEquals(0, balance("SELLER.RESERVED"));
        assertEquals(0, balance("SELLER.PAYABLE"));
        assertTrue(manualPayouts.awaiting(admin).isEmpty());
        assertEquals("MANUAL_PAYOUT_NOT_AWAITING", refusal(payoutId, "CBE-FT-003"));
        assertEquals(0, paidOut(payoutId));
        assertLedgerBalanced();
    }

    @Test
    void financeCannotMarkAPayoutPaidOnceTheSellerOrItsAccountLostStandingOrItIsNoLongerDue() throws Exception {
        UUID so = releasedOrder();
        UUID payoutId = awaitingPayout();
        UUID account = jdbc.queryForObject("SELECT payee_payout_account_id FROM marketplace_payouts WHERE id=?",
                UUID.class, payoutId);

        jdbc.update("UPDATE marketplace_sellers SET status='SUSPENDED' WHERE id=?", shop.sellerId());
        assertEquals("MANUAL_PAYOUT_SELLER_NOT_PAYABLE", refusal(payoutId, "CBE-FT-004"));
        jdbc.update("UPDATE marketplace_sellers SET status='ACTIVE' WHERE id=?", shop.sellerId());

        paymentsAdmin.setPayeeAccountStatus(admin, account, "SUSPENDED", "Bank flagged the account");
        assertEquals("MANUAL_PAYOUT_ACCOUNT_NOT_VERIFIED", refusal(payoutId, "CBE-FT-004"));
        paymentsAdmin.setPayeeAccountStatus(admin, account, "VERIFIED", "Bank cleared the account");

        // A payout left at its old amount after a refund (as payouts queued before refunds reduced them were).
        lifecycle.refundSellerOrder(so, 2000, "RETURN", shop.owner(), "return:test-" + so);
        jdbc.update("UPDATE marketplace_payouts SET amount_minor=3150 WHERE id=?", payoutId);
        assertEquals("MANUAL_PAYOUT_AMOUNT_NOT_DUE", refusal(payoutId, "CBE-FT-004"));
        assertEquals("AWAITING_MANUAL_PAYMENT", jdbc.queryForObject("SELECT status FROM marketplace_payouts WHERE id=?",
                String.class, payoutId));
        assertEquals(0, paidOut(payoutId));
        assertEquals(0L, count("SELECT count(*) FROM audit_logs WHERE action_key='SHOP_MANUAL_PAYOUT_PAID' "
                + "AND target_id=?", payoutId));
    }

    @Test
    void taxIsTheSellersAndNeverFiledWhenArifPayCollects() throws Exception {
        jdbc.update("UPDATE tax_provider_configurations SET provider_key=?,non_secret_configuration='{}'::jsonb "
                + "WHERE country_id=?", FilingTaxProvider.KEY, et);
        // On its own this tax engine would make the platform liable (it files for the platform)...
        assertEquals("PLATFORM", taxes.liableParty(et, FilingTaxProvider.KEY));
        UUID first = place(shop).orderId();
        STATUS.put(session(first), "SUCCESS");
        notifyArifPay(session(first), null);
        // ...but ArifPay has no tax engine, so AUTO resolves to SELLER.
        assertEquals("SELLER", jdbc.queryForObject("SELECT DISTINCT tax_liable_party FROM seller_orders WHERE order_id=?",
                String.class, first));
        assertEquals(0, balance("PLATFORM.TAX_PAYABLE"));

        // A market that names the platform liable keeps that choice, but nothing is filed in the
        // platform's tax account for an ArifPay order.
        jdbc.update("UPDATE marketplace_country_settings SET tax_liable_party='PLATFORM' WHERE country_id=?", et);
        UUID second = place(shop).orderId();
        STATUS.put(session(second), "SUCCESS");
        notifyArifPay(session(second), null);
        assertEquals("PLATFORM", jdbc.queryForObject("SELECT DISTINCT tax_liable_party FROM seller_orders "
                + "WHERE order_id=?", String.class, second));
        assertTrue(balance("PLATFORM.TAX_PAYABLE") > 0);
        // A committed, platform-liable calculation of a paid order: a Stripe order like it would be filed.
        assertEquals(1, count("SELECT count(*) FROM tax_calculations WHERE order_id=? AND status='COMMITTED'", second));
        assertEquals(0, taxes.recordPaidTransactions());
        assertEquals(0, filingTax.filed.get());
        assertEquals(0, STRIPE_CALLS.get());
    }

    @Test
    void oneArifPayPageCoversAMultiSellerCheckout() throws Exception {
        Shop second = shop("Gondar Weaves", "Basket", 2000, "2000 3456 7890");
        int before = SESSIONS.get();
        UUID orderId = place(shop, second).orderId();
        assertEquals(before + 1, SESSIONS.get(), "one ArifPay session for the whole checkout");
        JsonNode sent = CREATED.getLast();
        assertEquals(2, sent.get("items").size());
        BigDecimal total = BigDecimal.ZERO;
        for (JsonNode item : sent.get("items")) {
            total = total.add(item.get("price").decimalValue());
        }
        assertEquals(0, new BigDecimal("60.00").compareTo(total));

        STATUS.put(session(orderId), "SUCCESS");
        notifyArifPay(session(orderId), null);
        assertEquals(List.of("PLACED", "PLACED"), jdbc.queryForList("SELECT status FROM seller_orders WHERE order_id=? "
                + "ORDER BY seller_order_number", String.class, orderId));
        for (UUID so : jdbc.queryForList("SELECT id FROM seller_orders WHERE order_id=?", UUID.class, orderId)) {
            lifecycle.releaseSellerOrder(so);
        }
        assertEquals(2, count("SELECT count(DISTINCT marketplace_seller_id) FROM marketplace_payouts "
                + "WHERE status='AWAITING_MANUAL_PAYMENT'"));
        assertEquals(0, count("SELECT count(*) FROM seller_transfers"));
        assertLedgerBalanced();
        assertEquals(0, STRIPE_CALLS.get());
    }

    @Test
    void unknownOrForgedCallbacksAreIgnored() throws Exception {
        UUID orderId = place(shop).orderId();
        int checks = STATUS_CHECKS.get();
        notifyArifPay("SS-unknown", "not-an-order");
        notifyArifPay("SS-unknown", UUID.randomUUID() + ".xx");
        mvc.perform(post("/api/v1/shop/webhooks/arifpay").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isOk());
        assertEquals(checks, STATUS_CHECKS.get(), "ArifPay was not even asked");
        assertEquals("PAYMENT_PENDING", orderStatus(orderId));
    }

    @Test
    void arifPayIsOfferedOnlyWhereARouteSaysSo() {
        jdbc.update("UPDATE marketplace_collection_routes SET is_active=false WHERE id=?", collectionRoute);
        carts.add(buyerUser, shop.variantId(), 1, et, "ETB");
        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(et, "ETB", address(), "Buyer", null,
                Map.of(shop.shopId(), "METHOD:" + shop.methodId()), List.of(), "ET"));
        assertFalse(quote.canPlaceOrder());
        assertTrue(quote.blockingIssues().stream().anyMatch(i -> i.startsWith("PAYMENT_UNAVAILABLE")),
                () -> "blocking=" + quote.blockingIssues());
    }
}
