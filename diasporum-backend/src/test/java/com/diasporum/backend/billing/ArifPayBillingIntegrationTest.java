package com.diasporum.backend.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.billing.internal.application.BillingCheckoutService;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService.CheckoutRequest;
import com.diasporum.backend.billing.internal.application.BillingCountryAdminService;
import com.diasporum.backend.billing.internal.application.BillingPaymentConfirmationService;
import com.diasporum.backend.billing.internal.application.BillingSubscriptionService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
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
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * ArifPay hosted checkout for Ethiopian subscriptions, against a local stand-in for ArifPay's
 * API. What matters: a payment is only settled by what ArifPay's API says — never by the app or
 * the unsigned notify callback — and an open checkout page is never duplicated.
 */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class ArifPayBillingIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final ObjectMapper JSON = new ObjectMapper();

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    /** Stand-in for gateway.arifpay.net. */
    static final HttpServer ARIFPAY;
    static final List<JsonNode> CREATED = new CopyOnWriteArrayList<>();
    static final List<String> API_KEYS = new CopyOnWriteArrayList<>();
    static final AtomicInteger SESSIONS = new AtomicInteger();
    static volatile String sessionStatus = "PENDING";
    static volatile String sessionTotal = "300.00";

    static {
        try {
            ARIFPAY = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        ARIFPAY.createContext("/api/checkout/session", ArifPayBillingIntegrationTest::handle);
        ARIFPAY.start();
    }

    private static void handle(HttpExchange exchange) throws IOException {
        API_KEYS.add(exchange.getRequestHeaders().getFirst("x-arifpay-key"));
        String body;
        if ("POST".equals(exchange.getRequestMethod())) {
            CREATED.add(JSON.readTree(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            String id = "S-" + SESSIONS.incrementAndGet();
            body = "{\"error\":false,\"msg\":\"\",\"data\":{\"sessionId\":\"" + id
                    + "\",\"paymentUrl\":\"https://checkout.arifpay.test/" + id + "\",\"totalAmount\":300}}";
        } else {
            String id = exchange.getRequestURI().getPath().substring("/api/checkout/session/".length());
            body = "{\"error\":false,\"data\":{\"uuid\":\"" + id + "\",\"totalAmount\":" + sessionTotal
                    + ",\"transaction\":{\"transactionId\":\"T-" + id + "\",\"transactionStatus\":\""
                    + sessionStatus + "\"}}}";
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    @AfterAll
    static void stop() {
        ARIFPAY.stop(0);
    }

    @DynamicPropertySource
    static void arifPay(DynamicPropertyRegistry registry) {
        registry.add("diasporum.billing.arifpay.base-url",
                () -> "http://127.0.0.1:" + ARIFPAY.getAddress().getPort());
        registry.add("diasporum.billing.arifpay.api-key", () -> "test-merchant-key");
        registry.add("diasporum.billing.arifpay.return-url",
                () -> "https://api.diasporum.test/api/v1/billing/checkout/return");
        registry.add("diasporum.billing.arifpay.notify-url",
                () -> "https://api.diasporum.test/api/v1/billing/webhooks/arifpay");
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

    @BeforeEach
    void setup() {
        for (String t : new String[] {"billing_webhook_events", "billing_payment_proofs", "billing_payments",
                "billing_orders", "billing_subscriptions", "billing_audit_events", "notifications",
                "payment_provider_country_capabilities", "country_billing_settings", "global_user_roles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        jdbc.update("DELETE FROM billing_plan_prices WHERE billing_interval<>'NONE'");
        CREATED.clear();
        API_KEYS.clear();
        sessionStatus = "PENDING";
        sessionTotal = "300.00";

        UUID ethiopia = country();
        buyer = IdentityTestSupport.provision(ctx, ISSUER, "arifpay-buyer");
        UUID adminUser = IdentityTestSupport.provision(ctx, ISSUER, "arifpay-admin");
        jdbc.update("UPDATE profiles SET current_country_id=?,origin_country_id=? WHERE id=?",
                ethiopia, ethiopia, buyer);
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                adminUser);
        admin.upsertCountrySettings(adminUser, ethiopia, true, true, "ETB", List.of("ETB"),
                false, true, true, true, null);
        admin.upsertCapability(adminUser, "ARIFPAY", ethiopia, true, true, false, false, false,
                List.of("ETB"), List.of("MOBILE_MONEY", "CARD"), null);
        paymentsAdmin.updateProvider(adminUser, "ARIFPAY", true, null, null);
        priceId = admin.addPriceOption(adminUser, "SILVER", ethiopia, "ETB", new BigDecimal("300.00"),
                "MONTH", 1, "PREPAID");
    }

    private UUID country() {
        var existing = jdbc.queryForList("SELECT id FROM countries WHERE iso2='ET'", UUID.class);
        if (!existing.isEmpty()) {
            jdbc.update("UPDATE countries SET is_active=true WHERE id=?", existing.get(0));
            return existing.get(0);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Ethiopia','ET','ETH')");
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'", UUID.class);
    }

    private BillingCheckoutService.CheckoutResult buy(String key) {
        return checkout.checkout(buyer, new CheckoutRequest(null, null, priceId, "PREPAID", null, null, null,
                "ARIFPAY", null, key, "0911 22 33 44"));
    }

    private String paymentStatus(UUID paymentId) {
        return jdbc.queryForObject("SELECT status FROM billing_payments WHERE id=?", String.class, paymentId);
    }

    @Test
    void hostedCheckoutIsSettledOnlyByWhatArifPaySays() {
        var result = buy("ap-1");
        assertEquals("REQUIRES_ACTION", result.status());
        assertEquals("https://checkout.arifpay.test/" + result.details().get("providerPaymentId"),
                result.details().get("paymentUrl"));

        JsonNode sent = CREATED.getFirst();
        assertEquals("test-merchant-key", API_KEYS.getFirst());
        assertTrue(sent.get("nonce").asString().startsWith(result.paymentId().toString()));
        assertEquals("251911223344", sent.get("phone").asString());
        assertEquals(0, new BigDecimal("300.00").compareTo(new BigDecimal(sent.get("items").get(0).get("price")
                .asString())));
        assertTrue(sent.get("successUrl").asString().contains("paymentId=" + result.paymentId()));
        assertEquals("https://api.diasporum.test/api/v1/billing/webhooks/arifpay", sent.get("notifyUrl").asString());

        // Back from the page before paying: still pending, nothing activated.
        assertEquals("PENDING", confirmations.confirmForUser(buyer, result.paymentId()).status());
        assertTrue(subscriptions.currentSubscription(buyer).map(s -> !"ACTIVE".equals(s.status())).orElse(true));

        sessionStatus = "SUCCESS";
        assertEquals("SUCCEEDED", confirmations.confirmForUser(buyer, result.paymentId()).status());
        assertEquals("ACTIVE", subscriptions.currentSubscription(buyer).orElseThrow().status());
        assertEquals("PAID", jdbc.queryForObject("SELECT status FROM billing_orders WHERE id=?", String.class,
                result.orderId()));
        // Confirming again or replaying the checkout changes nothing.
        assertEquals("SUCCEEDED", confirmations.confirmForUser(buyer, result.paymentId()).status());
        assertEquals("SUCCEEDED", buy("ap-1").status());
        assertEquals(1, CREATED.size());
    }

    @Test
    void replayingACheckoutReusesTheOpenArifPayPage() {
        var first = buy("ap-replay");
        var again = buy("ap-replay");
        assertEquals(first.paymentId(), again.paymentId());
        assertEquals(first.details().get("paymentUrl"), again.details().get("paymentUrl"));
        assertEquals(1, CREATED.size());
    }

    @Test
    void theNotifyCallbackIsOnlyAHintToAskArifPay() throws Exception {
        var result = buy("ap-notify");
        String sessionId = (String) result.details().get("providerPaymentId");

        // A forged "success" body changes nothing while ArifPay says the session is open.
        mvc.perform(post("/api/v1/billing/webhooks/arifpay").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sessionId\":\"" + sessionId + "\",\"transactionStatus\":\"SUCCESS\"}"))
                .andExpect(status().isOk());
        assertEquals("PENDING", paymentStatus(result.paymentId()));

        // Once ArifPay reports it paid, a callback naming only the nonce settles it.
        sessionStatus = "SUCCESS";
        String nonce = CREATED.getFirst().get("nonce").asString();
        confirmations.onProviderCallback("ARIFPAY", Map.of("nonce", nonce));
        assertEquals("SUCCEEDED", paymentStatus(result.paymentId()));
        assertEquals("ACTIVE", subscriptions.currentSubscription(buyer).orElseThrow().status());
    }

    @Test
    void aWrongCollectedAmountIsNeverActivated() {
        var result = buy("ap-amount");
        sessionStatus = "SUCCESS";
        sessionTotal = "3.00";
        assertEquals("PENDING", confirmations.confirmForUser(buyer, result.paymentId()).status());
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM billing_audit_events "
                + "WHERE action_key='BILLING_PAYMENT_AMOUNT_MISMATCH'", Integer.class));
    }

    @Test
    void aCancelledCheckoutFailsThePaymentAndTheReconcileJobFindsPaidOnes() {
        var cancelled = buy("ap-cancel");
        sessionStatus = "CANCELLED";
        assertEquals("FAILED", confirmations.confirmForUser(buyer, cancelled.paymentId()).status());

        var paid = buy("ap-late");
        sessionStatus = "SUCCESS";
        jdbc.update("UPDATE billing_payments SET created_at=now()-interval '10 minutes' WHERE id=?", paid.paymentId());
        assertEquals(1, confirmations.reconcilePending());
        assertEquals("SUCCEEDED", paymentStatus(paid.paymentId()));
    }

    @Test
    void onlyThePayerCanConfirmAndTheReturnPageIsPublic() throws Exception {
        var result = buy("ap-owner");
        UUID stranger = IdentityTestSupport.provision(ctx, ISSUER, "arifpay-stranger");
        var e = assertThrows(ResponseStatusException.class,
                () -> confirmations.confirmForUser(stranger, result.paymentId()));
        assertEquals("BILLING_PAYMENT_NOT_FOUND", e.getReason());

        mvc.perform(get("/api/v1/billing/checkout/return").param("paymentId", result.paymentId().toString())
                        .param("result", "success"))
                .andExpect(status().isOk());
    }

    @Test
    void anInvalidPhoneIsRejectedBeforeArifPayIsCalled() {
        var e = assertThrows(ResponseStatusException.class, () -> checkout.checkout(buyer, new CheckoutRequest(
                null, null, priceId, "PREPAID", null, null, null, "ARIFPAY", null, "ap-phone", "12345")));
        assertEquals("PAYER_PHONE_INVALID", e.getReason());
        assertEquals(0, CREATED.size());
    }
}
