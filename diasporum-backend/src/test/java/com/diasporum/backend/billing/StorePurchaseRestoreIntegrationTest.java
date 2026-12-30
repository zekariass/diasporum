package com.diasporum.backend.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.billing.internal.application.BillingCheckoutService;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService.CheckoutRequest;
import com.diasporum.backend.billing.internal.application.BillingCountryAdminService;
import com.diasporum.backend.billing.internal.application.BillingSubscriptionService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * "Restore purchases" against a local stand-in for RevenueCat's REST API. What matters: the
 * account only changes on what RevenueCat says about the caller (asked with the server-side
 * key), a restore never creates a second order for the same store term, and a purchase left
 * pending is settled rather than duplicated.
 */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class StorePurchaseRestoreIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String RESTORE = "/api/v1/me/billing/store-purchases/restore";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    /** Stand-in for api.revenuecat.com/v1. */
    static final HttpServer REVENUECAT;
    static final List<String> PATHS = new CopyOnWriteArrayList<>();
    static final List<String> AUTHORIZATIONS = new CopyOnWriteArrayList<>();
    static volatile int answerStatus = 200;
    /** The {@code entitlements} object RevenueCat answers with. */
    static volatile String entitlements = "{}";

    static {
        try {
            REVENUECAT = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        REVENUECAT.createContext("/subscribers/", StorePurchaseRestoreIntegrationTest::handle);
        REVENUECAT.start();
    }

    private static void handle(HttpExchange exchange) throws IOException {
        PATHS.add(exchange.getRequestURI().getPath());
        AUTHORIZATIONS.add(exchange.getRequestHeaders().getFirst("Authorization"));
        String body = "{\"subscriber\":{\"entitlements\":" + entitlements + ",\"subscriptions\":{}}}";
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(answerStatus, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    @AfterAll
    static void stop() {
        REVENUECAT.stop(0);
    }

    @DynamicPropertySource
    static void revenueCat(DynamicPropertyRegistry registry) {
        registry.add("diasporum.billing.revenuecat.base-url",
                () -> "http://127.0.0.1:" + REVENUECAT.getAddress().getPort());
        registry.add("diasporum.billing.revenuecat.api-key", () -> "sk_test_server_secret");
        registry.add("diasporum.billing.revenuecat.webhook-authorization-header", () -> "Bearer rc_webhook_test");
    }

    @Autowired BillingCheckoutService checkout;
    @Autowired BillingCountryAdminService admin;
    @Autowired PaymentsAdminService paymentsAdmin;
    @Autowired BillingSubscriptionService subscriptions;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID member;
    private UUID priceId;

    @BeforeEach
    void setup() {
        for (String t : new String[] {"billing_webhook_events", "billing_payment_proofs", "billing_payments",
                "billing_orders", "billing_subscriptions", "billing_audit_events", "notifications",
                "payment_provider_country_capabilities", "country_billing_settings", "global_user_roles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        jdbc.update("DELETE FROM billing_plan_prices WHERE billing_interval<>'NONE'");
        PATHS.clear();
        AUTHORIZATIONS.clear();
        answerStatus = 200;
        entitlements = "{}";

        UUID uk = country();
        member = IdentityTestSupport.provision(ctx, ISSUER, "store-restore-member");
        UUID adminUser = IdentityTestSupport.provision(ctx, ISSUER, "store-restore-admin");
        jdbc.update("UPDATE profiles SET current_country_id=?,origin_country_id=? WHERE id=?", uk, uk, member);
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                adminUser);
        admin.upsertCountrySettings(adminUser, uk, true, true, "GBP", List.of("GBP"),
                true, false, false, true, null);
        admin.upsertCapability(adminUser, "REVENUECAT", uk, true, false, true, false, false,
                List.of("GBP"), List.of("APPLE_IAP", "GOOGLE_PLAY"), null);
        paymentsAdmin.updateProvider(adminUser, "REVENUECAT", true, null, null);
        priceId = admin.addPriceOption(adminUser, "SILVER", uk, "GBP", new BigDecimal("4.99"),
                "MONTH", 1, "RECURRING");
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

    private static String premium(String productId, Instant expires) {
        return "{\"premium\":{\"product_identifier\":\"" + productId
                + "\",\"purchase_date\":\"2026-12-01T10:00:00Z\",\"expires_date\":\"" + expires + "\"}}";
    }

    private static Instant nextMonth() {
        return Instant.now().plus(30, ChronoUnit.DAYS);
    }

    private RequestPostProcessor asMember() {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(member, UUID.randomUUID(), "member@example.test", List.of()),
                null, List.of()));
    }

    private ResultActions restore() throws Exception {
        return mvc.perform(post(RESTORE).with(asMember()));
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    @Test
    void nothingToRestoreWithoutAnActivePremiumEntitlement() throws Exception {
        restore().andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("NOTHING_TO_RESTORE"));

        // An entitlement that has run out is nothing to restore either.
        entitlements = premium(priceId.toString(), Instant.now().minus(1, ChronoUnit.DAYS));
        restore().andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("NOTHING_TO_RESTORE"));

        assertTrue(subscriptions.currentSubscription(member).isEmpty());
        assertEquals(0, count("SELECT count(*) FROM billing_orders WHERE user_id=?", member));
        // Asked about this member, with the server-side secret.
        assertEquals("/subscribers/" + member, PATHS.getFirst());
        assertEquals("Bearer sk_test_server_secret", AUTHORIZATIONS.getFirst());
    }

    @Test
    void aStorePurchaseMissingFromTheAccountIsRecordedOnce() throws Exception {
        entitlements = premium(priceId.toString(), nextMonth());

        restore().andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESTORED"))
                .andExpect(jsonPath("$.subscription.status").value("ACTIVE"))
                .andExpect(jsonPath("$.subscription.planKey").value("SILVER"));
        var live = subscriptions.currentSubscription(member).orElseThrow();
        assertEquals("REVENUECAT", live.providerKey());
        assertEquals(1, count("SELECT count(*) FROM billing_orders WHERE user_id=? AND status='PAID' "
                + "AND provider_key='REVENUECAT' AND plan_price_id=?", member, priceId));

        // Restoring again finds Premium already on the account and records nothing new.
        restore().andExpect(status().isOk()).andExpect(jsonPath("$.status").value("RESTORED"));
        assertEquals(1, count("SELECT count(*) FROM billing_orders WHERE user_id=?", member));
        assertEquals(2, count("SELECT count(*) FROM billing_audit_events "
                + "WHERE action_key='BILLING_STORE_PURCHASE_RESTORED'"));
    }

    @Test
    void aPurchaseLeftPendingIsSettledNotDuplicated() throws Exception {
        var started = checkout.checkout(member, new CheckoutRequest(null, null, priceId, "RECURRING", null,
                null, null, "REVENUECAT", "APPLE_IAP", "rc-checkout-1"));
        assertEquals("REQUIRES_ACTION", started.status());
        assertEquals(true, started.details().get("nativePurchase"));

        // The store took the money but the app never confirmed.
        entitlements = premium(priceId.toString(), nextMonth());
        restore().andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESTORED"))
                .andExpect(jsonPath("$.subscription.id").value(started.subscriptionId().toString()));

        assertEquals("SUCCEEDED", jdbc.queryForObject("SELECT status FROM billing_payments WHERE id=?",
                String.class, started.paymentId()));
        assertEquals(1, count("SELECT count(*) FROM billing_orders WHERE user_id=?", member));
    }

    @Test
    void anUnknownStoreProductIsNotGuessedAt() throws Exception {
        entitlements = premium("com.example.premium.monthly", nextMonth());
        restore().andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("STORE_PURCHASE_NOT_RECOGNISED"));
        assertTrue(subscriptions.currentSubscription(member).isEmpty());
    }

    @Test
    void revenueCatBeingDownIsAnErrorNotNothingToRestore() throws Exception {
        answerStatus = 500;
        restore().andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("STORE_PURCHASES_UNAVAILABLE"));
    }

    @Test
    void restoringNeedsASignedInMember() throws Exception {
        mvc.perform(post(RESTORE)).andExpect(status().isUnauthorized());
        assertTrue(PATHS.isEmpty());
    }

    @Test
    void revenueCatWebhooksReachTheHandlerWithoutAMemberSession() throws Exception {
        String testEvent = "{\"event\":{\"type\":\"TEST\",\"app_user_id\":\"rc-test\"}}";
        mvc.perform(post("/api/v1/billing/webhooks/revenuecat")
                        .header("Authorization", "Bearer rc_webhook_test")
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(testEvent))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.received").value(true));
        mvc.perform(post("/api/v1/billing/webhooks/revenuecat")
                        .header("Authorization", "Bearer wrong")
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(testEvent))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.received").value(false));
    }
}
