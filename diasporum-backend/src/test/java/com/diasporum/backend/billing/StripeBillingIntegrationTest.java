package com.diasporum.backend.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.billing.internal.application.BillingCheckoutService;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService.CheckoutRequest;
import com.diasporum.backend.billing.internal.application.BillingCountryAdminService;
import com.diasporum.backend.billing.internal.application.BillingPaymentConfirmationService;
import com.diasporum.backend.billing.internal.application.BillingSubscriptionService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.payments.stripe.StripeSignatures;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Stripe Checkout for Premium prepaid terms, against a local stand-in for Stripe's API (no network,
 * no real keys). What matters: a payment is settled only by what Stripe's API says when asked,
 * never by a webhook body or the app; unsigned webhooks store nothing; redeliveries are no-ops.
 */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class StripeBillingIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String WEBHOOK_SECRET = "whsec_test_placeholder";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    /** Stand-in for api.stripe.com: Checkout Sessions with state set by the test. */
    static final HttpServer STRIPE;
    static final List<Map<String, String>> CREATED = new CopyOnWriteArrayList<>();
    static final List<String> IDEMPOTENCY_KEYS = new CopyOnWriteArrayList<>();
    static final AtomicInteger SESSIONS = new AtomicInteger();
    /** session id -> [client_reference_id, status, payment_status, amount_total, purpose] */
    static final Map<String, String[]> STATE = new ConcurrentHashMap<>();

    static {
        try {
            STRIPE = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        STRIPE.createContext("/v1/checkout/sessions", StripeBillingIntegrationTest::handle);
        STRIPE.start();
    }

    private static void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();
        String body;
        int status = 200;
        if ("POST".equals(method) && path.equals("/v1/checkout/sessions")) {
            Map<String, String> form = form(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            CREATED.add(form);
            IDEMPOTENCY_KEYS.add(exchange.getRequestHeaders().getFirst("Idempotency-Key"));
            String id = "cs_test_" + SESSIONS.incrementAndGet();
            STATE.put(id, new String[] {form.get("client_reference_id"), "open", "unpaid",
                form.get("line_items[0][price_data][unit_amount]"), form.get("metadata[purpose]")});
            body = sessionJson(id);
        } else if ("POST".equals(method) && path.endsWith("/expire")) {
            String id = path.substring("/v1/checkout/sessions/".length(), path.length() - "/expire".length());
            String[] s = STATE.get(id);
            if (s != null && "open".equals(s[1])) {
                s[1] = "expired";
            }
            body = s == null ? "{}" : sessionJson(id);
        } else {
            String id = path.substring("/v1/checkout/sessions/".length());
            if (STATE.containsKey(id)) {
                body = sessionJson(id);
            } else {
                status = 404;
                body = "{\"error\":{\"code\":\"resource_missing\"}}";
            }
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    private static String sessionJson(String id) {
        String[] s = STATE.get(id);
        String purpose = s[4] == null ? "" : "\"purpose\":\"" + s[4] + "\"";
        return "{\"id\":\"" + id + "\",\"object\":\"checkout.session\",\"url\":\"https://checkout.stripe.test/c/" + id
                + "\",\"expires_at\":" + Instant.now().plusSeconds(3600).getEpochSecond()
                + ",\"client_reference_id\":" + (s[0] == null ? "null" : "\"" + s[0] + "\"")
                + ",\"status\":\"" + s[1] + "\",\"payment_status\":\"" + s[2] + "\",\"amount_total\":" + s[3]
                + ",\"currency\":\"gbp\",\"payment_intent\":\"pi_" + id + "\",\"metadata\":{" + purpose + "}}";
    }

    private static Map<String, String> form(String body) {
        return Arrays.stream(body.split("&")).map(p -> p.split("=", 2)).collect(Collectors.toMap(
                p -> URLDecoder.decode(p[0], StandardCharsets.UTF_8),
                p -> p.length > 1 ? URLDecoder.decode(p[1], StandardCharsets.UTF_8) : ""));
    }

    @AfterAll
    static void stop() {
        STRIPE.stop(0);
    }

    @DynamicPropertySource
    static void stripe(DynamicPropertyRegistry registry) {
        registry.add("diasporum.billing.stripe.api-base", () -> "http://127.0.0.1:" + STRIPE.getAddress().getPort());
        registry.add("diasporum.billing.stripe.secret-key", () -> "sk_test_placeholder");
        registry.add("diasporum.billing.stripe.webhook-secret", () -> WEBHOOK_SECRET);
        registry.add("diasporum.billing.stripe.return-url",
                () -> "https://api.diasporum.test/api/v1/billing/checkout/return");
    }

    @Autowired BillingCheckoutService checkout;
    @Autowired BillingCountryAdminService admin;
    @Autowired PaymentsAdminService paymentsAdmin;
    @Autowired BillingSubscriptionService subscriptions;
    @Autowired BillingPaymentConfirmationService confirmations;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID buyer;
    private UUID priceId;
    private UUID gb;

    @BeforeEach
    void setup() {
        for (String t : new String[] {"billing_webhook_events", "billing_payment_proofs", "billing_payments",
                "billing_orders", "billing_subscriptions", "billing_audit_events", "notifications",
                "payment_provider_country_capabilities", "country_billing_settings", "global_user_roles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        jdbc.update("DELETE FROM billing_plan_prices WHERE billing_interval<>'NONE'");
        CREATED.clear();
        IDEMPOTENCY_KEYS.clear();
        STATE.clear();

        gb = country();
        buyer = IdentityTestSupport.provision(ctx, ISSUER, "stripe-buyer");
        UUID adminUser = IdentityTestSupport.provision(ctx, ISSUER, "stripe-admin");
        jdbc.update("UPDATE profiles SET current_country_id=?,origin_country_id=? WHERE id=?", gb, gb, buyer);
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                adminUser);
        admin.upsertCountrySettings(adminUser, gb, true, true, "GBP", List.of("GBP"), true, false, true, true, null);
        admin.upsertCapability(adminUser, "STRIPE", gb, true, true, false, true, false, List.of("GBP"),
                List.of("CARD"), null);
        // Activation is an operator decision in the payments console, never a seed.
        paymentsAdmin.updateProvider(adminUser, "STRIPE", true, null, null);
        priceId = admin.addPriceOption(adminUser, "SILVER", gb, "GBP", new BigDecimal("9.99"), "MONTH", 1, "PREPAID");
    }

    private UUID country() {
        var existing = jdbc.queryForList("SELECT id FROM countries WHERE iso2='GB'", UUID.class);
        if (!existing.isEmpty()) {
            jdbc.update("UPDATE countries SET is_active=true WHERE id=?", existing.get(0));
            return existing.get(0);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('United Kingdom','GB','GBR')");
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2='GB'", UUID.class);
    }

    private BillingCheckoutService.CheckoutResult buy(String key) {
        return checkout.checkout(buyer, new CheckoutRequest(null, null, priceId, "PREPAID", null, null, null,
                "STRIPE", null, key, null));
    }

    private String paymentStatus(UUID paymentId) {
        return jdbc.queryForObject("SELECT status FROM billing_payments WHERE id=?", String.class, paymentId);
    }

    private static String event(String id, String type, String sessionId, String extra) {
        return "{\"id\":\"" + id + "\",\"object\":\"event\",\"type\":\"" + type + "\",\"data\":{\"object\":{\"id\":\""
                + sessionId + "\",\"object\":\"checkout.session\"" + extra + "}}}";
    }

    private String sign(String payload) {
        return StripeSignatures.header(WEBHOOK_SECRET, Instant.now().getEpochSecond(), payload);
    }

    @Test
    void stripeIsOfferedAndOpensAHostedCheckoutPage() {
        var options = checkout.options(buyer, null);
        assertTrue(options.options().stream().anyMatch(o -> "STRIPE".equals(o.providerKey())
                && o.priceId().equals(priceId)));

        var result = buy("st-1");
        assertEquals("REQUIRES_ACTION", result.status());
        String sessionId = (String) result.details().get("providerPaymentId");
        assertEquals("https://checkout.stripe.test/c/" + sessionId, result.details().get("paymentUrl"));
        assertEquals("https://api.diasporum.test/api/v1/billing/checkout/return", result.details().get("returnUrlPrefix"));
        Map<String, String> sent = CREATED.getFirst();
        assertEquals("999", sent.get("line_items[0][price_data][unit_amount]"));
        assertEquals("gbp", sent.get("line_items[0][price_data][currency]"));
        assertEquals(result.paymentId().toString(), sent.get("client_reference_id"));
        assertTrue(IDEMPOTENCY_KEYS.getFirst().startsWith("billing-checkout:" + result.paymentId() + ":"));
        assertEquals(sessionId, jdbc.queryForObject("SELECT provider_payment_id FROM billing_payments WHERE id=?",
                String.class, result.paymentId()));

        // Replaying the checkout hands back the same open page.
        var again = buy("st-1");
        assertEquals(result.details().get("paymentUrl"), again.details().get("paymentUrl"));
        assertEquals(1, CREATED.size());

        // Back in the app before paying: still pending.
        assertEquals("PENDING", confirmations.confirmForUser(buyer, result.paymentId()).status());
    }

    @Test
    void aSignedWebhookSettlesFromStripeNotFromThePayloadAndRedeliveryIsANoOp() throws Exception {
        var result = buy("st-webhook");
        String sessionId = (String) result.details().get("providerPaymentId");

        // Unsigned / wrongly signed: 400 and nothing stored.
        String forged = event("evt_forged", "checkout.session.completed", sessionId,
                ",\"status\":\"complete\",\"payment_status\":\"paid\",\"amount_total\":999");
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(forged))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(forged)
                        .header("Stripe-Signature", StripeSignatures.header("whsec_wrong", Instant.now().getEpochSecond(),
                                forged)))
                .andExpect(status().isBadRequest());
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM billing_webhook_events", Integer.class));

        // Signed, claiming payment, but Stripe says the session is still open: nothing settles.
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(forged)
                        .header("Stripe-Signature", sign(forged)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("RECEIVED"));
        assertEquals("PENDING", paymentStatus(result.paymentId()));

        // Stripe reports it paid: the (re)delivered event settles the payment.
        STATE.get(sessionId)[1] = "complete";
        STATE.get(sessionId)[2] = "paid";
        String payload = event("evt_paid", "checkout.session.completed", sessionId, "");
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(payload)
                        .header("Stripe-Signature", sign(payload)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PROCESSED"));
        assertEquals("SUCCEEDED", paymentStatus(result.paymentId()));
        assertEquals("ACTIVE", subscriptions.currentSubscription(buyer).orElseThrow().status());
        assertEquals("PAID", jdbc.queryForObject("SELECT status FROM billing_orders WHERE id=?", String.class,
                result.orderId()));

        // Redelivery: acknowledged, nothing done again.
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(payload)
                        .header("Stripe-Signature", sign(payload)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DUPLICATE"));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM billing_audit_events "
                + "WHERE action_key='BILLING_PAYMENT_CONFIRMED'", Integer.class));
        assertEquals("PROCESSED", jdbc.queryForObject("SELECT status FROM billing_webhook_events "
                + "WHERE provider_key='STRIPE' AND provider_event_id='evt_paid'", String.class));
    }

    @Test
    void aWrongCollectedAmountIsNeverActivated() {
        var result = buy("st-amount");
        String sessionId = (String) result.details().get("providerPaymentId");
        STATE.get(sessionId)[1] = "complete";
        STATE.get(sessionId)[2] = "paid";
        STATE.get(sessionId)[3] = "100";
        assertEquals("PENDING", confirmations.confirmForUser(buyer, result.paymentId()).status());
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM billing_audit_events "
                + "WHERE action_key='BILLING_PAYMENT_AMOUNT_MISMATCH'", Integer.class));
    }

    @Test
    void anExpiredSessionFailsThePaymentAndOtherCheckoutsOnTheAccountAreIgnored() throws Exception {
        var result = buy("st-expire");
        String sessionId = (String) result.details().get("providerPaymentId");
        STATE.get(sessionId)[1] = "expired";
        String payload = event("evt_expired", "checkout.session.expired", sessionId, "");
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(payload)
                        .header("Stripe-Signature", sign(payload)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PROCESSED"));
        assertEquals("FAILED", paymentStatus(result.paymentId()));

        // A shop checkout on the same Stripe account (no billing purpose) is not ours.
        STATE.put("cs_shop", new String[] {null, "complete", "paid", "5000", null});
        String shop = event("evt_shop", "checkout.session.completed", "cs_shop", "");
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(shop)
                        .header("Stripe-Signature", sign(shop)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("IGNORED"));
    }

    @Test
    void theReconcileJobSettlesAPaidSessionWhoseWebhookWasLost() {
        var result = buy("st-late");
        String sessionId = (String) result.details().get("providerPaymentId");
        STATE.get(sessionId)[1] = "complete";
        STATE.get(sessionId)[2] = "paid";
        jdbc.update("UPDATE billing_payments SET created_at=now()-interval '10 minutes' WHERE id=?", result.paymentId());
        assertEquals(1, confirmations.reconcilePending());
        assertEquals("SUCCEEDED", paymentStatus(result.paymentId()));
        assertEquals("ACTIVE", subscriptions.currentSubscription(buyer).orElseThrow().status());
    }

    @Test
    void aPaidOlderSessionSettlesThePaymentAndTheNewerPageIsClosed() throws Exception {
        var result = buy("st-two");
        String first = (String) result.details().get("providerPaymentId");
        // The first page is about to expire, so a replay opens a second one for the same payment.
        jdbc.update("UPDATE billing_payments SET provider_checkout_expires_at=now()+interval '1 minute' WHERE id=?",
                result.paymentId());
        String second = (String) buy("st-two").details().get("providerPaymentId");
        assertTrue(!first.equals(second));

        // The customer pays on the first page after all.
        STATE.get(first)[1] = "complete";
        STATE.get(first)[2] = "paid";
        String payload = event("evt_first", "checkout.session.completed", first, "");
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content(payload)
                        .header("Stripe-Signature", sign(payload)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PROCESSED"));
        assertEquals("SUCCEEDED", paymentStatus(result.paymentId()));
        assertEquals("expired", STATE.get(second)[1]);
    }
}
