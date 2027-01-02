package com.diasporum.backend.ads;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.ads.internal.application.AdCampaignService;
import com.diasporum.backend.ads.internal.application.AdDeliveryService;
import com.diasporum.backend.ads.internal.application.AdFundingService;
import com.diasporum.backend.ads.internal.application.AdReviewService;
import com.diasporum.backend.ads.internal.application.AdsJobs;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeInput;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositRequest;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.billing.BillingPurchasesApi;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService;
import com.diasporum.backend.billing.internal.application.BillingCountryAdminService;
import com.diasporum.backend.billing.internal.application.BillingPaymentConfirmationService;
import com.diasporum.backend.businessdirectory.BusinessSavedEvent;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.events.EventsApi;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.messaging.MessagingApi;
import com.diasporum.backend.messaging.internal.application.MessagingService;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.diasporum.backend.shopmarketplace.ShopMarketplaceApi;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.util.AopTestUtils;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * In-app ad deposits through the billing rails (manual bank transfer verified by an admin, and
 * ArifPay hosted checkout settled only by what ArifPay's API says), and 7-day click-through
 * conversion attribution from other modules' domain events.
 */
@SpringBootTest(properties = {"diasporum.ads.moderation-mode=MANUAL", "diasporum.ads.funding-mode=MANUAL"})
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class AdsFundingAndConversionsIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    /** Stand-in for ArifPay's checkout-session API. */
    static final HttpServer ARIFPAY;
    static final AtomicInteger SESSIONS = new AtomicInteger();
    static volatile String sessionStatus = "PENDING";
    static volatile String sessionTotal = "50.00";
    static volatile String sessionRequest = "";

    static {
        try {
            ARIFPAY = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        ARIFPAY.createContext("/api/checkout/session", AdsFundingAndConversionsIntegrationTest::handle);
        ARIFPAY.start();
    }

    private static void handle(HttpExchange exchange) throws IOException {
        String body;
        if ("POST".equals(exchange.getRequestMethod())) {
            sessionRequest = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String id = "AD-S-" + SESSIONS.incrementAndGet();
            body = "{\"error\":false,\"msg\":\"\",\"data\":{\"sessionId\":\"" + id
                    + "\",\"paymentUrl\":\"https://checkout.arifpay.test/" + id + "\",\"totalAmount\":50}}";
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
        registry.add("diasporum.billing.web-return-url", () -> "https://diasporum.test/business/paid");
        registry.add("diasporum.billing.arifpay.notify-url",
                () -> "https://api.diasporum.test/api/v1/billing/webhooks/arifpay");
    }

    @Autowired AdCampaignService ads;
    @Autowired AdReviewService review;
    @Autowired AdFundingService funding;
    @Autowired AdDeliveryService delivery;
    @Autowired AdsJobs jobs;
    @Autowired BillingCheckoutService billingCheckout;
    @Autowired BillingCountryAdminService billingAdmin;
    @Autowired BillingPaymentConfirmationService confirmations;
    @Autowired PaymentsAdminService paymentsAdmin;
    @Autowired MessagingService messaging;
    @Autowired MessagingApi messagingApi;
    @Autowired CommunityService communities;
    @Autowired ApplicationEventPublisher events;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate tx;
    @Autowired MockMvc mvc;

    private UUID et, gb, etGb, etEt;
    private UUID advertiser, admin, viewer, viewer2, stranger;

    @BeforeEach
    void setup() {
        tx.executeWithoutResult(s -> {
            jdbc.execute("SET LOCAL session_replication_role = replica");
            for (String table : new String[] {"ad_click_attributions", "ad_conversion_events", "ad_serves",
                    "ad_viewer_counters", "ad_campaign_metrics", "ad_campaign_budget_ledger",
                    "ad_campaign_status_history", "ad_creative_sources", "ad_creative_assets", "ad_creatives",
                    "ad_campaign_targets", "ad_campaign_placements", "ad_campaigns", "feed_posts",
                    "direct_messages", "message_requests", "direct_conversations",
                    "billing_webhook_events", "billing_payment_proofs", "billing_payments", "billing_orders",
                    "billing_audit_events", "payment_provider_country_capabilities", "country_billing_settings",
                    "billing_usage_records", "billing_entitlement_grants", "global_user_roles",
                    "community_memberships", "communities"}) {
                jdbc.update("DELETE FROM " + table);
            }
            jdbc.update("DELETE FROM ad_rate_cards WHERE country_id IS NOT NULL");
        });
        sessionStatus = "PENDING";
        sessionTotal = "50.00";
        et = country("Ethiopia", "ET", "ETH");
        gb = country("United Kingdom", "GB", "GBR");
        etGb = jdbc.queryForObject("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('Ethiopians in the UK','funds-et-gb',?,?) RETURNING id", UUID.class, et, gb);
        etEt = jdbc.queryForObject("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('Ethiopians at home','funds-et-et',?,?) RETURNING id", UUID.class, et, et);
        // The advertiser lives in Ethiopia: their market prices ads in ETB and pays with Ethiopian rails.
        advertiser = member("funds-advertiser", et, et);
        viewer = member("funds-viewer", et, gb);
        viewer2 = member("funds-viewer2", et, gb);
        stranger = member("funds-stranger", et, gb);
        admin = IdentityTestSupport.provision(ctx, ISSUER, "funds-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                admin);
        jdbc.update("INSERT INTO billing_entitlement_grants(feature_id,user_id,source_type,quantity_granted)"
                + " SELECT id,?,'ADMIN_GRANT',20 FROM billing_features WHERE feature_key='AD_CAMPAIGN_CREATE'",
                advertiser);
        rate(et, "CPC", 500, "ETB");
        rate(et, "FLAT", 1000, "ETB");

        // The rails the Premium checkout uses in Ethiopia: bank transfer and ArifPay.
        billingAdmin.upsertCountrySettings(admin, et, true, true, "ETB", List.of("ETB"), false, true, true,
                true, null);
        paymentsAdmin.updateProvider(admin, "BANK_TRANSFER", true, null, null,
                Map.of("accounts", Map.of("ET", Map.of("bankName", "Test Bank", "accountNumber", "1000123456"))));
        billingAdmin.upsertCapability(admin, "BANK_TRANSFER", et, true, true, false, false, true,
                List.of("ETB"), List.of("BANK_TRANSFER"), null);
        paymentsAdmin.updateProvider(admin, "ARIFPAY", true, null, null);
        billingAdmin.upsertCapability(admin, "ARIFPAY", et, true, true, false, false, false,
                List.of("ETB"), List.of("MOBILE_MONEY", "CARD"), null);
    }

    // ------------------------------------------------------------------ fixtures

    private UUID country(String name, String iso2, String iso3) {
        var existing = jdbc.queryForList("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
        if (!existing.isEmpty()) {
            jdbc.update("UPDATE countries SET is_active=true WHERE id=?", existing.get(0));
            return existing.get(0);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES(?,?,?)", name, iso2, iso3);
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
    }

    private UUID member(String subject, UUID origin, UUID current) {
        UUID id = IdentityTestSupport.provision(ctx, ISSUER, subject);
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?", origin, current, id);
        communities.join(id, gb.equals(current) ? etGb : etEt);
        return id;
    }

    private void rate(UUID country, String chargeModel, long rateMinor, String currency) {
        jdbc.update("INSERT INTO ad_rate_cards(country_id,charge_model,rate_minor,currency_code) VALUES(?,?,?,?)",
                country, chargeModel, rateMinor, currency);
    }

    private UUID approved(String charge, long budget) {
        boolean flat = "FLAT".equals(charge);
        UUID id = ads.create(advertiser, new CampaignInput(null, "Campaign " + UUID.randomUUID(), null, null, null,
                flat ? "FIXED_FEE" : "PREPAID_BUDGET", charge, null, null, null, flat ? null : budget, null,
                Instant.now().minus(1, ChronoUnit.HOURS), Instant.now().plus(5, ChronoUnit.DAYS).minusSeconds(3600),
                "Africa/Addis_Ababa", null, null, List.of("FEED_NATIVE"),
                List.of(new TargetInput("COMMUNITY", "INCLUDE", etGb)))).id();
        ads.addCreative(advertiser, id, new CreativeInput("Creative", "DEDICATED", "NATIVE_CARD", "Visit us",
                "Body", null, "LEARN_MORE", "https://example.test", "en", Map.of(), List.of(), null));
        ads.submit(advertiser, id);
        review.approve(admin, id);
        return id;
    }

    private String statusOf(UUID campaignId) {
        return jdbc.queryForObject("SELECT status FROM ad_campaigns WHERE id=?", String.class, campaignId);
    }

    private long deposits(UUID campaignId) {
        return jdbc.queryForObject("SELECT COALESCE(sum(amount_minor),0) FROM ad_campaign_budget_ledger"
                + " WHERE campaign_id=? AND entry_type='DEPOSIT'", Long.class, campaignId);
    }

    private long conversions(UUID campaignId) {
        return jdbc.queryForObject("SELECT COALESCE(sum(conversions_count),0) FROM ad_campaign_metrics"
                + " WHERE campaign_id=?", Long.class, campaignId);
    }

    private static String code(Runnable call) {
        return assertThrows(ResponseStatusException.class, call::run).getReason();
    }

    private RequestPostProcessor asUser(UUID id) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(id, UUID.randomUUID(), "funds@example.test", List.of()), null, List.of()));
    }

    /** Serves the campaign to the viewer, counts the impression, then a valid click. */
    private void click(UUID who, UUID campaignId) {
        jdbc.update("UPDATE ad_serves SET served_at=served_at - interval '31 minutes'");
        AdsApi.AdSlot slot = delivery.eligibleAds(who, "FEED_NATIVE", etGb, 5).stream()
                .filter(s -> s.campaignId().equals(campaignId)).findFirst()
                .orElseThrow(() -> new AssertionError("campaign not served"));
        var ref = new AdsApi.DeliveryRef(slot.serveToken(), slot.campaignId(), slot.creativeId(),
                slot.placementCode(), slot.communityId());
        assertTrue(delivery.recordImpression(who, ref).counted());
        assertTrue(delivery.recordClick(who, ref).counted());
    }

    // ------------------------------------------------------------------ funding

    @Test
    void aBankTransferDepositLandsOnTheLedgerOnlyWhenAnAdminVerifiesIt() throws Exception {
        UUID id = approved("CPC", 5_000);
        assertEquals("PENDING_PAYMENT", statusOf(id));

        var offer = funding.funding(advertiser, id);
        assertTrue(offer.fundable());
        assertEquals("ETB", offer.currencyCode());
        assertEquals(5_000, offer.amountDueMinor());
        assertEquals(List.of("ARIFPAY", "BANK_TRANSFER"),
                offer.methods().stream().map(m -> m.providerKey()).sorted().toList());
        // Someone who does not manage the campaign cannot see or fund it.
        assertEquals("AD_CAMPAIGN_NOT_FOUND", code(() -> funding.funding(stranger, id)));

        // Over the budget limit, or zero, is refused.
        assertEquals("AD_DEPOSIT_AMOUNT_INVALID", code(() -> funding.startDeposit(advertiser, id,
                new DepositRequest(5_001L, "BANK_TRANSFER", "BANK_TRANSFER", null, "k-over"))));
        assertEquals("AD_DEPOSIT_AMOUNT_INVALID", code(() -> funding.startDeposit(advertiser, id,
                new DepositRequest(0L, "BANK_TRANSFER", "BANK_TRANSFER", null, "k-zero"))));

        var started = funding.startDeposit(advertiser, id,
                new DepositRequest(3_000L, "BANK_TRANSFER", "BANK_TRANSFER", null, "k-1"));
        assertEquals("PENDING", started.status());
        assertEquals("30.00", started.details().get("amount"));
        assertNotNull(started.details().get("paymentReference"));
        // Replaying the request re-hands the same order; reusing its key for another amount is refused.
        assertEquals(started.depositId(), funding.startDeposit(advertiser, id,
                new DepositRequest(3_000L, "BANK_TRANSFER", "BANK_TRANSFER", null, "k-1")).depositId());
        assertEquals("IDEMPOTENCY_KEY_REUSED", code(() -> funding.startDeposit(advertiser, id,
                new DepositRequest(2_000L, "BANK_TRANSFER", "BANK_TRANSFER", null, "k-1"))));
        assertEquals(0, deposits(id), "nothing is credited before the money is confirmed");
        assertEquals("AWAITING_PAYMENT", funding.deposits(advertiser).getFirst().status());

        // The advertiser submits the transfer reference through the existing billing endpoint.
        mvc.perform(post("/api/v1/me/billing/payments/" + started.paymentId() + "/proofs").with(asUser(advertiser))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"proofReference\":\"TRX-123\"}"))
                .andExpect(status().isOk());
        assertEquals("AWAITING_VERIFICATION", funding.deposits(advertiser).getFirst().status());

        // It shows up in the admin's existing manual-payment queue, saying what it pays for.
        var proof = billingAdmin.paymentProofs(admin, "PENDING", 50, 0).getFirst();
        assertEquals("AD_DEPOSIT", proof.purpose());
        assertEquals(id, proof.purposeReferenceId());
        assertEquals(0, new BigDecimal("30.00").compareTo(proof.amount()));
        assertEquals("ETB", proof.currencyCode());

        billingAdmin.verifyPaymentProof(admin, proof.id());
        assertEquals(3_000, deposits(id));
        assertEquals("ACTIVE", statusOf(id));
        var entry = jdbc.queryForMap("SELECT billing_order_id,billing_payment_id,created_by_user_id"
                + " FROM ad_campaign_budget_ledger WHERE campaign_id=? AND entry_type='DEPOSIT'", id);
        assertEquals(started.depositId(), entry.get("billing_order_id"));
        assertEquals(started.paymentId(), entry.get("billing_payment_id"));
        assertEquals(advertiser, entry.get("created_by_user_id"));
        assertEquals("PAID", funding.deposits(advertiser).getFirst().status());

        // A replayed settlement credits nothing more.
        assertEquals("BILLING_PROOF_NOT_PENDING", code(() -> billingAdmin.verifyPaymentProof(admin, proof.id())));
        tx.executeWithoutResult(s -> events.publishEvent(new BillingPurchasesApi.OneTimePurchasePaidEvent(
                started.depositId(), started.paymentId(), advertiser, "AD_DEPOSIT", id, new BigDecimal("30.00"),
                "ETB", "BANK_TRANSFER")));
        assertEquals(3_000, deposits(id));

        // The remaining budget can still be topped up; the offer shrinks accordingly.
        assertEquals(2_000, funding.funding(advertiser, id).amountDueMinor());
        mvc.perform(get("/api/v1/ads/campaigns/" + id + "/funding").with(asUser(advertiser)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.amountDueMinor").value(2000))
                .andExpect(jsonPath("$.fundable").value(true));
        mvc.perform(get("/api/v1/ads/deposits").with(asUser(advertiser)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].status").value("PAID"))
                .andExpect(jsonPath("$.items[0].amountMinor").value(3000));
    }

    @Test
    void aHostedCheckoutDepositIsSettledOnlyByWhatTheProviderSays() throws Exception {
        UUID id = approved("FLAT", 0);
        long fee = jdbc.queryForObject("SELECT fixed_fee_amount_minor FROM ad_campaigns WHERE id=?", Long.class, id);
        assertEquals(5_000, fee);
        // A fixed fee is paid in full.
        assertEquals("AD_DEPOSIT_AMOUNT_INVALID", code(() -> funding.startDeposit(advertiser, id,
                new DepositRequest(1_000L, "ARIFPAY", null, null, "f-part"))));

        String body = mvc.perform(post("/api/v1/ads/campaigns/" + id + "/deposits").with(asUser(advertiser))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amountMinor\":5000,\"providerKey\":\"ARIFPAY\",\"idempotencyKey\":\"f-1\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("REQUIRES_ACTION"))
                .andReturn().getResponse().getContentAsString();
        UUID paymentId = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(body)
                .get("paymentId").asString());

        // Back from the page before paying: nothing is credited.
        assertEquals("PENDING", confirmations.confirmForUser(advertiser, paymentId).status());
        assertEquals(0, deposits(id));
        // The provider collected the wrong amount: never credited.
        sessionStatus = "SUCCESS";
        sessionTotal = "5.00";
        assertEquals("PENDING", confirmations.confirmForUser(advertiser, paymentId).status());
        assertEquals(0, deposits(id));

        sessionTotal = "50.00";
        mvc.perform(post("/api/v1/me/billing/payments/" + paymentId + "/confirm").with(asUser(advertiser)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("SUCCEEDED"));
        assertEquals(5_000, deposits(id));
        assertEquals("ACTIVE", statusOf(id));
        // Confirming again, or the reconcile job, credits nothing more.
        assertEquals("SUCCEEDED", confirmations.confirmForUser(advertiser, paymentId).status());
        confirmations.reconcilePending();
        assertEquals(5_000, deposits(id));
        assertEquals("AD_CAMPAIGN_FULLY_FUNDED", funding.funding(advertiser, id).reason());
    }

    @Test
    void onTheWebsiteTheAdvertiserChoosesTheAmountAndTheBudgetGrowsWithIt() throws Exception {
        UUID id = approved("CPC", 50_000);
        // Ten clicks at least; the app keeps to the planned budget.
        var offer = funding.funding(advertiser, id, "WEB");
        assertEquals(50_000, offer.amountDueMinor());
        assertEquals(5_000, offer.minAmountMinor());
        assertEquals(50_000_000, offer.maxAmountMinor());
        assertEquals(50_000, funding.funding(advertiser, id).maxAmountMinor());
        for (long amount : new long[] {4_999, 50_000_001}) {
            assertEquals("AD_DEPOSIT_AMOUNT_INVALID", code(() -> funding.startDeposit(advertiser, id,
                    new DepositRequest(amount, "ARIFPAY", null, null, "w-" + amount), "WEB")));
        }

        // Half of the plan starts it, and the rest stays due.
        payOnTheWebsite(id, 25_000);
        assertEquals("ACTIVE", statusOf(id));
        assertEquals(25_000, funding.funding(advertiser, id, "WEB").amountDueMinor());
        assertEquals(50_000, ads.get(advertiser, id).budgetLimitMinor());

        // More than the plan: all of it can be spent.
        payOnTheWebsite(id, 100_000);
        assertEquals(125_000, ads.get(advertiser, id).budgetLimitMinor());
        assertEquals(125_000, ads.get(advertiser, id).availableMinor());

        // Used up, and paid on: it runs again. In the app there is nothing left to pay.
        jdbc.update("UPDATE ad_campaigns SET total_spend_minor=125000,status='BUDGET_EXHAUSTED' WHERE id=?", id);
        assertEquals("AD_CAMPAIGN_FULLY_FUNDED", funding.funding(advertiser, id, "android").reason());
        assertEquals("AD_CAMPAIGN_FULLY_FUNDED", code(() -> funding.startDeposit(advertiser, id,
                new DepositRequest(5_000L, "ARIFPAY", null, null, "w-app"))));
        assertTrue(funding.funding(advertiser, id, "WEB").fundable());
        payOnTheWebsite(id, 5_000);
        assertEquals("ACTIVE", statusOf(id));
        assertEquals(5_000, ads.get(advertiser, id).availableMinor());

        // A fixed fee stays what it is.
        UUID flat = approved("FLAT", 0);
        assertEquals(5_000, funding.funding(advertiser, flat, "WEB").minAmountMinor());
        assertEquals(5_000, funding.funding(advertiser, flat, "WEB").maxAmountMinor());
        assertEquals("AD_DEPOSIT_AMOUNT_INVALID", code(() -> funding.startDeposit(advertiser, flat,
                new DepositRequest(6_000L, "ARIFPAY", null, null, "w-flat"), "WEB")));
    }

    @Test
    void withoutAPageToComeBackToTheWebsiteOffersNoHostedCheckout() {
        UUID id = approved("CPC", 50_000);
        Object target = AopTestUtils.getUltimateTargetObject(ctx.getBean(BillingPurchasesApi.class));
        Object page = ReflectionTestUtils.getField(target, "webReturnUrl");
        ReflectionTestUtils.setField(target, "webReturnUrl", null);
        try {
            assertEquals(List.of("BANK_TRANSFER"), funding.funding(advertiser, id, "WEB").methods().stream()
                    .map(m -> m.providerKey()).toList());
            assertEquals("PAYMENT_PROVIDER_NOT_AVAILABLE", code(() -> funding.startDeposit(advertiser, id,
                    new DepositRequest(5_000L, "ARIFPAY", null, null, "w-none"), "WEB")));
            assertEquals(2, funding.funding(advertiser, id).methods().size());
        } finally {
            ReflectionTestUtils.setField(target, "webReturnUrl", page);
        }
    }

    /** Pays on the provider's page and comes back to the website. */
    private void payOnTheWebsite(UUID campaignId, long amountMinor) throws Exception {
        sessionStatus = "PENDING";
        String body = mvc.perform(post("/api/v1/ads/campaigns/" + campaignId + "/deposits").with(asUser(advertiser))
                        .header("X-Client-Platform", "WEB").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amountMinor\":" + amountMinor + ",\"providerKey\":\"ARIFPAY\","
                                + "\"idempotencyKey\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String paymentId = new tools.jackson.databind.ObjectMapper().readTree(body).get("paymentId").asString();
        assertTrue(sessionRequest.contains("https://diasporum.test/business/paid?paymentId=" + paymentId
                + "&result=success"), sessionRequest);
        sessionStatus = "SUCCESS";
        sessionTotal = new BigDecimal(amountMinor).movePointLeft(2).toPlainString();
        assertEquals("SUCCEEDED", confirmations.confirmForUser(advertiser, UUID.fromString(paymentId)).status());
    }

    @Test
    void campaignsThatAreNotApprovedOrHaveNoPaymentRailCannotBeFunded() {
        UUID draft = ads.create(advertiser, new CampaignInput(null, "Draft", null, null, null, "PREPAID_BUDGET",
                "CPC", null, null, null, 1_000L, null, Instant.now(), Instant.now().plus(2, ChronoUnit.DAYS),
                "UTC", null, null, List.of("FEED_NATIVE"), List.of(new TargetInput("COMMUNITY", "INCLUDE", etGb))))
                .id();
        assertEquals("AD_CAMPAIGN_NOT_FUNDABLE", funding.funding(advertiser, draft).reason());
        assertEquals("AD_CAMPAIGN_NOT_FUNDABLE", code(() -> funding.startDeposit(advertiser, draft,
                new DepositRequest(500L, "BANK_TRANSFER", null, null, "d-1"))));

        UUID id = approved("CPC", 5_000);
        jdbc.update("DELETE FROM payment_provider_country_capabilities");
        var offer = funding.funding(advertiser, id);
        assertFalse(offer.fundable());
        assertEquals("AD_NO_PAYMENT_METHOD", offer.reason());
        assertEquals("PAYMENT_PROVIDER_NOT_AVAILABLE", code(() -> funding.startDeposit(advertiser, id,
                new DepositRequest(500L, "BANK_TRANSFER", null, null, "d-2"))));
    }

    // ------------------------------------------------------------------ conversions

    @Test
    void messagingTheAdvertiserWithinSevenDaysOfAClickIsOneConversion() throws Exception {
        UUID id = approved("CPC", 5_000);
        review.deposit(admin, id, 5_000, "BANK-REF", "conv-dep-" + id);
        click(viewer, id);

        UUID conversation = messagingApi.ensureAcceptedGeneralConversation(viewer, advertiser);
        messaging.sendMessage(viewer, conversation, "Is this still available?", null, null);
        assertEquals(1, conversions(id));
        // Each (viewer, campaign) converts at most once, even after clicking again.
        messaging.sendMessage(viewer, conversation, "Hello again", null, null);
        click(viewer, id);
        messaging.sendMessage(viewer, conversation, "And again", null, null);
        assertEquals(1, conversions(id));
        // The advertiser replying is not a conversion; neither is a member who never clicked.
        messaging.sendMessage(advertiser, conversation, "Yes it is", null, null);
        UUID other = messagingApi.ensureAcceptedGeneralConversation(viewer2, advertiser);
        messaging.sendMessage(viewer2, other, "Hi", null, null);
        assertEquals(1, conversions(id));

        // Nothing identifies who converted: no click row is left and the event row has no viewer id.
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM ad_click_attributions"
                + " WHERE campaign_id=? AND viewer_user_id=?", Integer.class, id, viewer));
        assertEquals("CONTACT", jdbc.queryForObject("SELECT conversion_type FROM ad_conversion_events"
                + " WHERE campaign_id=?", String.class, id));

        // The analytics API reports the count only.
        mvc.perform(get("/api/v1/ads/campaigns/" + id + "/metrics").with(asUser(advertiser)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].conversions").value(1));
    }

    @Test
    void aClickOlderThanSevenDaysNeverConverts() {
        UUID id = approved("CPC", 5_000);
        review.deposit(admin, id, 5_000, "BANK-REF", "old-dep-" + id);
        click(viewer, id);
        jdbc.update("UPDATE ad_click_attributions SET clicked_at=now()-interval '7 days 1 minute'");
        UUID conversation = messagingApi.ensureAcceptedGeneralConversation(viewer, advertiser);
        messaging.sendMessage(viewer, conversation, "Hi", null, null);
        assertEquals(0, conversions(id));

        // The purge job forgets clicks past the window.
        jdbc.update("UPDATE ad_click_attributions SET clicked_at=now()-interval '9 days'");
        jobs.purgeCounters();
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM ad_click_attributions", Integer.class));
    }

    @Test
    void purchasesAndSavesOfThePromotedThingConvertWithLastClickAttribution() {
        UUID event = approved("CPC", 5_000);
        UUID shop = approved("CPC", 5_000);
        UUID business = approved("CPC", 5_000);
        for (UUID id : List.of(event, shop, business)) review.deposit(admin, id, 5_000, "BANK-REF", "ps-" + id);
        click(viewer, event);
        click(viewer, shop);
        click(viewer, business);
        // What each campaign promotes (attached after delivery: the fixtures are not real listings).
        UUID eventId = UUID.randomUUID();
        UUID productId = UUID.randomUUID();
        UUID businessId = UUID.randomUUID();
        promote(event, "EVENT", eventId);
        promote(shop, "SHOP_PRODUCT", productId);
        promote(business, "BUSINESS_PROFILE", businessId);

        // Another product, another event: nothing.
        tx.executeWithoutResult(s -> events.publishEvent(new ShopMarketplaceApi.OrderPaidEvent(UUID.randomUUID(),
                viewer, List.of(UUID.randomUUID()))));
        tx.executeWithoutResult(s -> events.publishEvent(new EventsApi.TicketOrderPaidEvent(UUID.randomUUID(),
                UUID.randomUUID(), viewer)));
        assertEquals(0, conversions(event) + conversions(shop) + conversions(business));

        tx.executeWithoutResult(s -> events.publishEvent(new EventsApi.TicketOrderPaidEvent(UUID.randomUUID(),
                eventId, viewer)));
        tx.executeWithoutResult(s -> events.publishEvent(new ShopMarketplaceApi.OrderPaidEvent(UUID.randomUUID(),
                viewer, List.of(UUID.randomUUID(), productId))));
        tx.executeWithoutResult(s -> events.publishEvent(new BusinessSavedEvent(viewer, businessId)));
        // Someone else buying the same things did not click.
        tx.executeWithoutResult(s -> events.publishEvent(new EventsApi.TicketOrderPaidEvent(UUID.randomUUID(),
                eventId, viewer2)));
        assertEquals(1, conversions(event));
        assertEquals(1, conversions(shop));
        assertEquals(1, conversions(business));
        assertEquals(List.of("PURCHASE", "PURCHASE", "SAVE"), jdbc.queryForList(
                "SELECT conversion_type FROM ad_conversion_events ORDER BY conversion_type", String.class));

        // Last click: messaging the advertiser credits only the most recently clicked campaign.
        UUID a = approved("CPC", 5_000);
        UUID b = approved("CPC", 5_000);
        review.deposit(admin, a, 5_000, "BANK-REF", "lc-" + a);
        review.deposit(admin, b, 5_000, "BANK-REF", "lc-" + b);
        click(viewer2, a);
        click(viewer2, b);
        jdbc.update("UPDATE ad_click_attributions SET clicked_at=now()-interval '1 day' WHERE campaign_id=?", a);
        UUID conversation = messagingApi.ensureAcceptedGeneralConversation(viewer2, advertiser);
        messaging.sendMessage(viewer2, conversation, "Hi", null, null);
        assertEquals(0, conversions(a));
        assertEquals(1, conversions(b));
    }

    private void promote(UUID campaignId, String type, UUID sourceId) {
        UUID creative = jdbc.queryForObject("SELECT id FROM ad_creatives WHERE campaign_id=? LIMIT 1", UUID.class,
                campaignId);
        jdbc.update("INSERT INTO ad_creative_sources(creative_id,source_type,source_id) VALUES(?,?,?)",
                creative, type, sourceId);
    }

    @Test
    void conversionRowsArePurgedOnceTheCampaignCanNoLongerConvert() {
        UUID id = approved("CPC", 5_000);
        review.deposit(admin, id, 5_000, "BANK-REF", "purge-" + id);
        click(viewer, id);
        UUID conversation = messagingApi.ensureAcceptedGeneralConversation(viewer, advertiser);
        messaging.sendMessage(viewer, conversation, "Hi", null, null);
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM ad_conversion_events", Integer.class));
        assertNull(jdbc.queryForList("SELECT 1 FROM ad_conversion_events WHERE attribution_reference_hash IS NULL")
                .stream().findFirst().orElse(null));

        tx.executeWithoutResult(s -> {
            jdbc.execute("SET LOCAL session_replication_role = replica");
            jdbc.update("UPDATE ad_campaigns SET starts_at=now()-interval '20 days',ends_at=now()-interval '9 days'"
                    + " WHERE id=?", id);
        });
        jobs.purgeCounters();
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM ad_conversion_events", Integer.class));
        assertEquals(1, conversions(id), "the daily aggregate stays");
    }
}
