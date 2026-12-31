package com.diasporum.backend.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.ads.internal.application.AdBoostPackService;
import com.diasporum.backend.ads.internal.application.AdBoostService;
import com.diasporum.backend.ads.internal.application.AdCampaignService;
import com.diasporum.backend.ads.internal.application.AdFundingService;
import com.diasporum.backend.ads.internal.application.AdReviewService;
import com.diasporum.backend.ads.internal.application.AdsJobs;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostInput;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositRequest;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService.CheckoutRequest;
import com.diasporum.backend.billing.internal.application.BillingCountryAdminService;
import com.diasporum.backend.billing.internal.application.BillingPaymentConfirmationService;
import com.diasporum.backend.billing.internal.application.BillingSubscriptionService;
import com.diasporum.backend.billing.internal.application.ManualTransferService;
import com.diasporum.backend.billing.internal.application.PaymentMethodsAdminService;
import com.diasporum.backend.billing.internal.application.PaymentMethodsAdminService.AccountView;
import com.diasporum.backend.billing.internal.application.StoreEventService;
import com.diasporum.backend.billing.internal.application.StorePurchaseRestoreService;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * The app store everywhere except where a country has its own methods switched on for the app's
 * platform; there, manual transfers settle by what the bank's receipt says. RevenueCat and
 * veritas.et are local stand-ins.
 */
@SpringBootTest(properties = {"diasporum.ads.moderation-mode=MANUAL", "diasporum.ads.funding-mode=MANUAL"})
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class PaymentsByCountryIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String RECEIVER = "Diasporum Trading PLC";
    private static final String PRODUCT = "boost_1000";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    static final HttpServer SERVER;
    /** Receipts veritas.et knows, by the reference the member entered. */
    static final Map<String, String> RECEIPTS = new ConcurrentHashMap<>();
    static final List<String> LOOKUPS = new CopyOnWriteArrayList<>();
    static volatile int veritasStatus = 200;
    static volatile String entitlements = "{}";
    static volatile String oneTime = "{}";
    static volatile String storeSubscriptions = "{}";
    static volatile int storeStatus = 200;

    static {
        try {
            SERVER = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        SERVER.createContext("/subscribers/", x -> answer(x, storeStatus, "{\"subscriber\":{\"entitlements\":" + entitlements
                + ",\"subscriptions\":" + storeSubscriptions + ",\"non_subscriptions\":" + oneTime + "}}"));
        SERVER.createContext("/verify-", x -> {
            String body = new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            LOOKUPS.add(x.getRequestURI().getPath() + " " + x.getRequestHeaders().getFirst("x-api-key") + " " + body);
            String receipt = RECEIPTS.entrySet().stream().filter(e -> body.contains("\"" + e.getKey() + "\""))
                    .map(Map.Entry::getValue).findFirst().orElse("{\"success\":false,\"error\":\"Receipt not found\"}");
            answer(x, veritasStatus, receipt);
        });
        SERVER.start();
    }

    private static void answer(com.sun.net.httpserver.HttpExchange x, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().add("Content-Type", "application/json");
        x.sendResponseHeaders(status, bytes.length);
        x.getResponseBody().write(bytes);
        x.close();
    }

    @AfterAll
    static void stop() {
        SERVER.stop(0);
    }

    @DynamicPropertySource
    static void providers(DynamicPropertyRegistry registry) {
        String url = "http://127.0.0.1:" + SERVER.getAddress().getPort();
        registry.add("diasporum.billing.revenuecat.base-url", () -> url);
        registry.add("diasporum.billing.revenuecat.api-key", () -> "sk_test");
        registry.add("diasporum.billing.revenuecat.webhook-authorization-header", () -> "rc_webhook_test");
        registry.add("diasporum.billing.veritas.base-url", () -> url);
        registry.add("diasporum.billing.veritas.api-key", () -> "vk_test");
    }

    @Autowired BillingCheckoutService checkout;
    @Autowired ManualTransferService transfers;
    @Autowired PaymentMethodsAdminService methods;
    @Autowired BillingCountryAdminService billingAdmin;
    @Autowired PaymentsAdminService paymentsAdmin;
    @Autowired BillingPaymentConfirmationService confirmations;
    @Autowired BillingSubscriptionService subscriptions;
    @Autowired StoreEventService storeEvents;
    @Autowired AdBoostPackService packs;
    @Autowired AdBoostService boosts;
    @Autowired AdFundingService funding;
    @Autowired AdReviewService review;
    @Autowired AdCampaignService campaigns;
    @Autowired AdsJobs jobs;
    @Autowired StorePurchaseRestoreService restores;
    @Autowired CommunityService communities;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate tx;
    @Autowired MockMvc mvc;

    private UUID et, gb, admin, local, abroad, prepaid, recurring, community;

    @BeforeEach
    void setup() {
        tx.executeWithoutResult(s -> {
            jdbc.execute("SET LOCAL session_replication_role = replica");
            for (String t : new String[] {"ad_campaign_budget_ledger", "ad_campaign_status_history",
                    "ad_creative_sources", "ad_creative_assets", "ad_creatives", "ad_campaign_targets",
                    "ad_campaign_placements", "ad_campaigns", "ad_boost_packs", "feed_posts",
                    "billing_webhook_events", "billing_payment_proofs", "billing_payments", "billing_orders",
                    "billing_subscriptions", "billing_audit_events", "billing_usage_records",
                    "billing_entitlement_grants", "notifications", "payment_provider_country_capabilities",
                    "country_billing_settings", "global_user_roles", "community_memberships", "communities"}) {
                jdbc.update("DELETE FROM " + t);
            }
            jdbc.update("DELETE FROM billing_plan_prices WHERE billing_interval<>'NONE'");
            jdbc.update("DELETE FROM ad_rate_cards WHERE country_id IS NOT NULL");
        });
        RECEIPTS.clear();
        LOOKUPS.clear();
        veritasStatus = 200;
        entitlements = "{}";
        oneTime = "{}";
        storeSubscriptions = "{}";
        storeStatus = 200;

        et = country("Ethiopia", "ET", "ETH");
        gb = country("United Kingdom", "GB", "GBR");
        community = jdbc.queryForObject("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('Ethiopians in the UK','pay-et-gb',?,?) RETURNING id", UUID.class, et, gb);
        admin = IdentityTestSupport.provision(ctx, ISSUER, "pay-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                admin);
        local = member("pay-local", et);
        abroad = member("pay-abroad", gb);

        billingAdmin.upsertCountrySettings(admin, et, true, true, "ETB", List.of("ETB"), false, true, true, true, null);
        billingAdmin.upsertCapability(admin, "BANK_TRANSFER", et, true, true, false, false, true, List.of("ETB"),
                List.of("BANK_TRANSFER"), null);
        paymentsAdmin.updateProvider(admin, "BANK_TRANSFER", true, null, null, Map.of());
        paymentsAdmin.updateProvider(admin, "REVENUECAT", true, null, null);
        methods.setAccounts(admin, et, List.of(
                new AccountView("CBE", null, RECEIVER, "1000 1234 56789"),
                new AccountView("TELEBIRR", null, RECEIVER, "0911223344"),
                new AccountView(null, "Awash Bank", RECEIVER, "013200001111")));
        methods.setPlatforms(admin, et, List.of("IOS", "ANDROID"));
        prepaid = billingAdmin.addPriceOption(admin, "SILVER", et, "ETB", new BigDecimal("300.00"), "MONTH", 1,
                "PREPAID");
        recurring = billingAdmin.addPriceOption(admin, "SILVER", null, "USD", new BigDecimal("4.99"), "MONTH", 1,
                "RECURRING");
    }

    // ------------------------------------------------------------------ who pays how

    @Test
    void theStoreEverywhereExceptOnThePlatformsEthiopiaHasItsOwnMethodsOn() {
        assertEquals(List.of("BANK_TRANSFER"), offered(local, "ios"));
        assertEquals(List.of("BANK_TRANSFER"), offered(local, "android"));
        // The United Kingdom has no billing settings at all and still sells through the store.
        assertEquals(List.of("REVENUECAT"), offered(abroad, "ios"));
        assertEquals(List.of("REVENUECAT"), offered(abroad, "android"));
        assertEquals("BILLING_COUNTRY_NOT_CONFIGURED", code(() -> offered(abroad, "web")));

        methods.setPlatforms(admin, et, List.of("android"));
        assertEquals(List.of("REVENUECAT"), offered(local, "ios"));
        assertEquals(List.of("BANK_TRANSFER"), offered(local, "android"));
        assertEquals(List.of("BANK_TRANSFER"), offered(local, "web"), "a browser has no app store");
        // The rule holds at checkout, not only in what is listed.
        assertEquals("PAYMENT_PROVIDER_NOT_AVAILABLE", code(() -> transferCheckout(local, "ios", "k-ios")));
        assertEquals("PENDING", transferCheckout(local, "android", "k-android").status());
    }

    @Test
    void theAdminSeesAndChangesWhatIsSetUp() throws Exception {
        mvc.perform(get("/api/v1/admin/billing/payment-methods").with(as(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.storeReady").value(true))
                .andExpect(jsonPath("$.transferCheckReady").value(true))
                .andExpect(jsonPath("$.countries.length()").value(1))
                .andExpect(jsonPath("$.countries[0].iso2").value("ET"))
                .andExpect(jsonPath("$.countries[0].methods[0].displayName").value("Manual transfer"))
                .andExpect(jsonPath("$.countries[0].methods[0].ready").value(true))
                .andExpect(jsonPath("$.countries[0].accounts[0].bankName").value("Commercial Bank of Ethiopia"));
        mvc.perform(put("/api/v1/admin/billing/payment-methods/" + et + "/platforms").with(as(admin))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"platforms\":[\"IOS\"]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.localPaymentPlatforms[0]").value("IOS"));
        assertEquals("BILLING_PLATFORM_INVALID", code(() -> methods.setPlatforms(admin, et, List.of("WINDOWS"))));
        assertEquals("BILLING_COUNTRY_HAS_NO_OWN_METHODS", code(() -> methods.setPlatforms(admin, gb, List.of("IOS"))));
        assertEquals("BILLING_ACCOUNT_BANK_REPEATED", code(() -> methods.setAccounts(admin, et, List.of(
                new AccountView("CBE", null, RECEIVER, "1000123456789"),
                new AccountView("CBE", null, RECEIVER, "1000999999999")))));
        assertEquals("PLATFORM_ADMIN_REQUIRED", code(() -> methods.view(local)));
        assertFalse(jdbc.queryForObject("SELECT string_agg(metadata::text,' ') FROM audit_logs"
                + " WHERE action_key='PAYMENTS_RECEIVING_ACCOUNTS_UPDATED'", String.class).contains("0911223344"));
        // Saving a country's policy leaves its platforms alone.
        billingAdmin.upsertCountrySettings(admin, et, true, true, "ETB", List.of("ETB"), false, true, true, true, null);
        assertEquals(List.of("BANK_TRANSFER"), offered(local, "ios"));
    }

    // ------------------------------------------------------------------ manual transfer

    @Test
    void aMatchingReceiptStartsPremiumRightAway() throws Exception {
        var started = transferCheckout(local, "ios", "k-1");
        assertEquals(3, ((List<?>) started.details().get("accounts")).size());
        RECEIPTS.put("FT26365ABC", cbe("FT26365ABC", "300", RECEIVER, "1****6789"));

        mvc.perform(post("/api/v1/me/billing/payments/" + started.paymentId() + "/proofs").with(as(local))
                        .contentType(MediaType.APPLICATION_JSON).content(
                                "{\"bank\":\"CBE\",\"proofReference\":\" FT26365 ABC \",\"payerDetail\":\"1000 8765 4321\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("VERIFIED"))
                .andExpect(jsonPath("$.check").value("VERIFIED"));

        assertEquals("ACTIVE", subscriptions.currentSubscription(local).orElseThrow().status());
        assertEquals("/verify-cbe vk_test {\"reference\":\"FT26365ABC\",\"accountSuffix\":\"87654321\"}",
                LOOKUPS.getFirst());
        var proof = billingAdmin.paymentProofs(admin, "VERIFIED", 10, 0).getFirst();
        assertTrue(proof.verifiedAutomatically());
        assertNull(proof.verifiedByUserId());

        // The same receipt cannot pay for anything else, whoever sends it.
        UUID other = member("pay-local-2", et);
        var second = transferCheckout(other, "ios", "k-2");
        var reuse = transfers.submit(other, second.paymentId(), "FT26365ABC", null, null, "CBE", null);
        assertEquals("PENDING", reuse.status());
        assertEquals("REFERENCE_USED", reuse.check());
        assertTrue(subscriptions.currentSubscription(other).isEmpty());
        assertEquals("BILLING_PROOF_REFERENCE_USED", code(() -> billingAdmin.verifyPaymentProof(admin, reuse.id())));
        assertTrue(subscriptions.currentSubscription(other).isEmpty());
    }

    @Test
    void aWrongReferenceCanBeCorrectedAndALateReceiptIsFoundAgain() {
        var started = transferCheckout(local, "android", "k-1");
        var wrong = transfers.submit(local, started.paymentId(), "CLV0000000", null, null, "TELEBIRR", null);
        assertEquals("NOT_FOUND", wrong.check());

        RECEIPTS.put("CLV1111111", telebirr("CLV1111111", "30.00 Birr"));
        var short30 = transfers.submit(local, started.paymentId(), "CLV1111111", null, null, "TELEBIRR", null);
        assertEquals("MISMATCH", short30.check());
        assertEquals("REJECTED", proofStatus(wrong.id()), "the new reference replaces the old one");
        var view = transfers.view(local, started.paymentId());
        assertEquals("CBE", view.accounts().getFirst().get("bank"));
        assertEquals("MISMATCH", view.proof().check());
        assertEquals("BILLING_PAYMENT_NOT_FOUND", code(() -> transfers.view(abroad, started.paymentId())));

        var late = transfers.submit(local, started.paymentId(),
                "https://transactioninfo.ethiotelecom.et/receipt/CLV2222222", null, null, "TELEBIRR", null);
        assertEquals("NOT_FOUND", late.check());
        RECEIPTS.put("CLV2222222", telebirr("CLV2222222", "300.00 Birr"));
        transfers.recheck();
        assertEquals("PENDING", proofStatus(late.id()), "it waits a while before asking again");
        jdbc.update("UPDATE billing_payment_proofs SET checked_at=now()-interval '1 hour' WHERE id=?", late.id());
        transfers.recheck();
        assertEquals("VERIFIED", proofStatus(late.id()));
        assertEquals("ACTIVE", subscriptions.currentSubscription(local).orElseThrow().status());
        assertEquals("BILLING_PAYMENT_NOT_PENDING", code(() -> transfers.submit(local, started.paymentId(),
                "CLV3333333", null, null, "TELEBIRR", null)));
    }

    @Test
    void whatCannotBeCheckedWaitsForAnAdmin() {
        var started = transferCheckout(local, "ios", "k-1");
        veritasStatus = 402;
        var down = transfers.submit(local, started.paymentId(), "CLV4444444", null, null, "TELEBIRR", null);
        assertEquals("UNAVAILABLE", down.check());

        // A bank veritas.et does not cover is not looked up at all.
        int asked = LOOKUPS.size();
        var awash = transfers.submit(local, started.paymentId(), "AW-9", null, null, "Awash Bank", null);
        assertEquals("PENDING", awash.status());
        assertNull(awash.check());
        jdbc.update("UPDATE billing_payment_proofs SET created_at=now()-interval '1 hour' WHERE id=?", awash.id());
        transfers.recheck();
        assertEquals(asked, LOOKUPS.size());
        // Someone is already looking at it, so it is not replaced.
        assertEquals("BILLING_PROOF_ALREADY_SUBMITTED", code(() -> transfers.submit(local, started.paymentId(),
                "AW-10", null, null, "Awash Bank", null)));

        assertEquals("VERIFIED", billingAdmin.verifyPaymentProof(admin, awash.id()).status());
        assertEquals("ACTIVE", subscriptions.currentSubscription(local).orElseThrow().status());
    }

    // ------------------------------------------------------------------ the app store

    @Test
    void aBoostIsAPackFromTheStoreAbroadAndABudgetInEthiopia() {
        UUID post = feedPost(abroad);
        assertNull(boosts.options(abroad, post, "ios").payWith(), "nothing to buy until packs exist");
        var small = packs.save(admin, null, new BoostPackInput(1000, 3, PRODUCT, true));
        packs.save(admin, null, new BoostPackInput(5000, 7, "boost_5000", true));
        packs.save(admin, null, new BoostPackInput(9000, 7, "boost_9000", false));
        assertEquals("AD_BOOST_PACK_DUPLICATE",
                code(() -> packs.save(admin, null, new BoostPackInput(1000, 5, "boost_other", true))));

        var options = boosts.options(abroad, post, "ios");
        assertEquals("STORE", options.payWith());
        assertEquals(List.of(PRODUCT, "boost_5000"), options.packs().stream().map(p -> p.storeProductId()).toList());

        var campaign = boosts.boost(abroad, new BoostInput(post, "COMMUNITY", false, null, null, small.id()));
        // Review took two days: the boost still runs its three.
        jdbc.update("UPDATE ad_campaigns SET starts_at=starts_at-interval '2 days',ends_at=ends_at-interval '2 days'"
                + " WHERE id=?", campaign.id());
        var approved = review.approve(admin, campaign.id());
        assertEquals("PENDING_PAYMENT", approved.status());
        assertTrue(approved.endsAt().isAfter(Instant.now().plus(70, ChronoUnit.HOURS)));

        var offer = funding.funding(abroad, campaign.id(), "ios");
        assertEquals("STORE", offer.payWith());
        assertEquals(List.of(small.id()), offer.packs().stream().map(p -> p.id()).toList(), "not more than it needs");
        assertFalse(funding.funding(abroad, campaign.id(), "web").fundable());

        var started = funding.startDeposit(abroad, campaign.id(),
                new DepositRequest(null, "REVENUECAT", null, null, "d-1", small.id()), "ios");
        assertEquals("REQUIRES_ACTION", started.status());
        assertEquals(PRODUCT, started.details().get("storeProductId"));
        // The member closed the store sheet and tries again: the same order.
        assertEquals(started.depositId(), funding.startDeposit(abroad, campaign.id(),
                new DepositRequest(null, "REVENUECAT", null, null, "d-2", small.id()), "ios").depositId());
        assertEquals("PENDING", confirmations.confirmForUser(abroad, started.paymentId()).status());

        oneTime = "{\"" + PRODUCT + "\":[{\"id\":\"rc-1\",\"purchase_date\":\"2026-12-31T00:00:00Z\","
                + "\"store\":\"app_store\",\"is_sandbox\":false}]}";
        assertEquals("SUCCEEDED", confirmations.confirmForUser(abroad, started.paymentId()).status());
        assertEquals("ACTIVE", stateOf(campaign.id()));

        // One purchase pays once: a second boost needs a second purchase.
        var again = boosts.boost(abroad, new BoostInput(feedPost(abroad), "COMMUNITY", false, null, null, small.id()));
        review.approve(admin, again.id());
        var next = funding.startDeposit(abroad, again.id(),
                new DepositRequest(null, "REVENUECAT", null, null, "d-3", small.id()), "ios");
        assertEquals("PENDING", confirmations.confirmForUser(abroad, next.paymentId()).status());
        assertEquals("PENDING_PAYMENT", stateOf(again.id()));

        // In Ethiopia the same screen takes a budget in birr.
        jdbc.update("INSERT INTO ad_rate_cards(country_id,charge_model,rate_minor,currency_code)"
                + " VALUES(?,'CPM',5000,'ETB')", et);
        UUID localPost = feedPost(local);
        assertEquals("LOCAL", boosts.options(local, localPost, "ios").payWith());
        methods.setPlatforms(admin, et, List.of());
        assertEquals("STORE", boosts.options(local, localPost, "ios").payWith());
    }

    @Test
    void aRenewalInTheStoreKeepsPremiumGoingAndAnEndedOneEndsIt() {
        var started = checkout.checkout(abroad, new CheckoutRequest(null, null, recurring, "RECURRING", null, null,
                null, "REVENUECAT", null, "sub-1", null, "ios"));
        // Cancelled in the store sheet the first time, bought the second: both attempts can be made.
        var second = checkout.checkout(abroad, new CheckoutRequest(null, null, recurring, "RECURRING", null, null,
                null, "REVENUECAT", null, "sub-2", null, "ios"));
        entitlements = premium(Instant.now().plus(30, ChronoUnit.DAYS));
        assertEquals("SUCCEEDED", confirmations.confirmForUser(abroad, second.paymentId()).status());
        assertEquals("FAILED", confirmations.confirmForUser(abroad, started.paymentId()).status(),
                "one purchase does not settle the attempt that was closed");

        jdbc.update("UPDATE billing_subscriptions SET current_period_end=now()+interval '10 minutes'"
                + " WHERE user_id=? AND status='ACTIVE'", abroad);
        Instant renewed = Instant.now().plus(31, ChronoUnit.DAYS);
        entitlements = premium(renewed);
        storeEvents.handle(Map.of("event", Map.of("id", "evt-1", "type", "RENEWAL", "app_user_id",
                abroad.toString())));
        assertTrue(subscriptions.currentSubscription(abroad).orElseThrow().currentPeriodEnd()
                .isAfter(renewed.minus(1, ChronoUnit.MINUTES)));

        entitlements = "{}";
        jdbc.update("UPDATE billing_subscriptions SET current_period_start=now()-interval '2 days',"
                + "current_period_end=now()-interval '1 minute'"
                + " WHERE user_id=? AND status='ACTIVE'", abroad);
        storeEvents.checkEndingSubscriptions();
        assertTrue(subscriptions.currentSubscription(abroad).isPresent(), "a late renewal gets a moment to arrive");
        jdbc.update("UPDATE billing_subscriptions SET current_period_end=now()-interval '2 hours'"
                + " WHERE user_id=? AND status='ACTIVE'", abroad);
        storeEvents.checkEndingSubscriptions();
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM billing_subscriptions WHERE user_id=?"
                + " AND status='ACTIVE'", Integer.class, abroad));
    }

    @Test
    void aStorePurchasePaysForTheAttemptItWasMadeIn() {
        var pack = packs.save(admin, null, new BoostPackInput(1000, 3, PRODUCT, true));
        UUID first = approvedBoost(pack.id());
        var closed = deposit(first, pack.id(), "d-1");
        jdbc.update("UPDATE billing_payments SET last_attempt_at=now()-interval '1 day',"
                + "created_at=now()-interval '1 day' WHERE id=?", closed);
        UUID second = approvedBoost(pack.id());
        var bought = deposit(second, pack.id(), "d-2");

        oneTime = purchase("rc-free", Instant.now(), true);
        assertEquals("PENDING", confirmations.confirm(bought).status(), "a free test purchase pays for nothing");

        oneTime = purchase("rc-1", Instant.now(), false);
        confirmations.reconcilePending();
        assertEquals("PENDING_PAYMENT", stateOf(first));
        assertEquals("SUCCEEDED", confirmations.confirm(bought).status());
        assertEquals("ACTIVE", stateOf(second));

        // Going back to the first one makes it the latest attempt.
        assertEquals(closed, deposit(first, pack.id(), "d-3"));
        oneTime = purchase("rc-2", Instant.now().plusSeconds(1), false);
        assertEquals("SUCCEEDED", confirmations.confirm(closed).status());
        assertEquals("ACTIVE", stateOf(first));
    }

    @Test
    void aRefundInTheStoreTakesTheBoostBack() {
        var pack = packs.save(admin, null, new BoostPackInput(1000, 3, PRODUCT, true));
        UUID campaign = approvedBoost(pack.id());
        UUID payment = deposit(campaign, pack.id(), "d-1");
        Instant at = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        oneTime = purchase("rc-1", at, false);
        confirmations.confirm(payment);
        assertEquals("ACTIVE", stateOf(campaign));

        var event = Map.<String, Object>of("id", "evt-r", "type", "CANCELLATION", "app_user_id", abroad.toString(),
                "product_id", PRODUCT, "transaction_id", "2000000123", "purchased_at_ms", at.toEpochMilli() + 400);
        storeEvents.handle(Map.of("event", event));
        assertEquals("BUDGET_EXHAUSTED", stateOf(campaign));
        assertEquals("REFUNDED", funding.deposits(abroad).getFirst().status());
        assertEquals(0L, jdbc.queryForObject("SELECT SUM(amount_minor) FROM ad_campaign_budget_ledger"
                + " WHERE campaign_id=?", Long.class, campaign));
        var again = new java.util.HashMap<>(event);
        again.put("id", "evt-r2");
        storeEvents.handle(Map.of("event", again));
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM ad_campaign_budget_ledger WHERE campaign_id=?",
                Integer.class, campaign));
        // The refunded purchase cannot pay again; a new one can.
        UUID retry = deposit(campaign, pack.id(), "d-2");
        assertEquals("PENDING", confirmations.confirm(retry).status());
        oneTime = purchase("rc-2", Instant.now().plusSeconds(1), false);
        assertEquals("SUCCEEDED", confirmations.confirm(retry).status());
        assertEquals("ACTIVE", stateOf(campaign));
    }

    @Test
    void aBoostStaysPayableWithThePackItWasMadeWith() {
        var pack = packs.save(admin, null, new BoostPackInput(1000, 3, PRODUCT, true));
        UUID campaign = approvedBoost(pack.id());
        packs.save(admin, pack.id(), new BoostPackInput(1200, 3, PRODUCT, false));
        assertEquals("AD_BOOST_PACK_IN_USE", code(() -> packs.delete(admin, pack.id())));

        var offer = funding.funding(abroad, campaign, "ios");
        assertEquals(1000, offer.packs().getFirst().views());
        UUID payment = deposit(campaign, pack.id(), "d-1");
        oneTime = purchase("rc-1", Instant.now(), false);
        assertEquals("SUCCEEDED", confirmations.confirm(payment).status());
        assertEquals("ACTIVE", stateOf(campaign));
        packs.delete(admin, pack.id());
    }

    @Test
    void aRescheduledBoostRunsOnTheDatesTheMemberChose() {
        var pack = packs.save(admin, null, new BoostPackInput(1000, 3, PRODUCT, true));
        var made = boosts.boost(abroad, new BoostInput(feedPost(abroad), "COMMUNITY", false, null, null, pack.id()));
        campaigns.withdraw(abroad, made.id());
        Instant start = Instant.now().plus(5, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
        campaigns.update(abroad, made.id(), edited(made, start, start.plus(3, ChronoUnit.DAYS),
                made.budgetLimitMinor()));
        campaigns.submit(abroad, made.id());
        assertEquals(start, review.approve(admin, made.id()).startsAt());
        assertEquals(List.of(pack.id()), funding.funding(abroad, made.id(), "ios").packs().stream()
                .map(p -> p.id()).toList());

        // A bigger budget is no longer what the pack was agreed to pay for.
        var other = boosts.boost(abroad, new BoostInput(feedPost(abroad), "COMMUNITY", false, null, null, pack.id()));
        campaigns.withdraw(abroad, other.id());
        campaigns.update(abroad, other.id(), edited(other, other.startsAt(), other.endsAt(),
                other.budgetLimitMinor() * 50));
        campaigns.submit(abroad, other.id());
        review.approve(admin, other.id());
        UUID payment = deposit(other.id(), pack.id(), "d-1");
        assertEquals(made.budgetLimitMinor(), funding.deposits(abroad).stream()
                .filter(d -> d.paymentId().equals(payment)).findFirst().orElseThrow().amountMinor());
    }

    @Test
    void aTransferCheckedAfterTheBoostsDaysStillRunsIt() {
        jdbc.update("INSERT INTO ad_rate_cards(country_id,charge_model,rate_minor,currency_code)"
                + " VALUES(?,'CPM',5000,'ETB')", et);
        var boost = boosts.boost(local, new BoostInput(feedPost(local), "COMMUNITY", false, 5000L, 3, null));
        review.approve(admin, boost.id());
        var started = funding.startDeposit(local, boost.id(),
                new DepositRequest(5000L, "BANK_TRANSFER", "BANK_TRANSFER", null, "d-1", null), "ios");
        var proof = transfers.submit(local, started.paymentId(), "AW-1", null, null, "Awash Bank", null);
        jdbc.update("UPDATE ad_campaigns SET starts_at=now()-interval '4 days',ends_at=now()-interval '1 day'"
                + " WHERE id=?", boost.id());
        jobs.endSchedules();
        billingAdmin.verifyPaymentProof(admin, proof.id());
        assertEquals("ACTIVE", stateOf(boost.id()));

        var unpaid = boosts.boost(local, new BoostInput(feedPost(local), "COMMUNITY", false, 5000L, 3, null));
        review.approve(admin, unpaid.id());
        jdbc.update("UPDATE ad_campaigns SET starts_at=now()-interval '12 days',ends_at=now()-interval '9 days'"
                + " WHERE id=?", unpaid.id());
        jobs.endSchedules();
        assertEquals("CANCELLED", stateOf(unpaid.id()));
    }

    @Test
    void oneCbeReceiptPaysOnceHoweverItIsWritten() {
        var first = transferCheckout(local, "ios", "k-1");
        veritasStatus = 503;
        var link = transfers.submit(local, first.paymentId(), "https://apps.cbe.com.et:100/?id=FT26365AB1CD87654321",
                null, null, "CBE", null);
        assertEquals("UNAVAILABLE", link.check());
        billingAdmin.verifyPaymentProof(admin, link.id());

        veritasStatus = 200;
        RECEIPTS.put("FT26365AB1CD", cbe("FT26365AB1CD", "300", RECEIVER, "1****6789"));
        var second = transferCheckout(local, "ios", "k-2");
        assertEquals("REFERENCE_USED",
                transfers.submit(local, second.paymentId(), "FT26365AB1CD", null, null, "CBE", null).check());

        // A link that hides the reference is approved by the reference on the receipt, or not at all.
        var third = transferCheckout(member("pay-local-3", et), "ios", "k-3");
        UUID owner = jdbc.queryForObject("SELECT o.user_id FROM billing_orders o JOIN billing_payments p"
                + " ON p.order_id=o.id WHERE p.id=?", UUID.class, third.paymentId());
        String hidden = "https://cbe.example/r/abc";
        var unread = transfers.submit(owner, third.paymentId(), hidden, null, null, "CBE", null);
        assertEquals("BILLING_PROOF_REFERENCE_UNREADABLE",
                code(() -> billingAdmin.verifyPaymentProof(admin, unread.id())));
        RECEIPTS.put(hidden, cbe("FT26365AB1CD", "200", RECEIVER, "1****6789"));
        assertEquals("MISMATCH", transfers.check(unread.id()).checkStatus());
        assertEquals("BILLING_PROOF_REFERENCE_USED", code(() -> billingAdmin.verifyPaymentProof(admin, unread.id())));
    }

    @Test
    void aStoreSubscriptionStartsThePlanThatWasBought() {
        UUID monthly = storePrice(null, "USD", "MONTH", "premium_monthly");
        UUID yearly = storePrice(null, "USD", "YEAR", "premium_yearly");
        // A price for the country that names no store product does not hide the one that does.
        billingAdmin.addPriceOption(admin, "SILVER", gb, "GBP", new BigDecimal("3.99"), "MONTH", 1, "RECURRING");
        assertEquals("premium_monthly", checkout.options(abroad, null, "ios").options().stream()
                .filter(o -> "MONTH".equals(o.billingInterval())).findFirst().orElseThrow().storeProductId());

        var closed = subscribe(yearly, "sub-1");
        var bought = subscribe(monthly, "sub-2");
        storeStatus = 500;
        assertEquals("PENDING", confirmations.confirmForUser(abroad, bought.paymentId()).status(),
                "an outage settles nothing");
        storeStatus = 200;
        entitlements = premium(Instant.now().plus(30, ChronoUnit.DAYS));
        assertEquals("PENDING", confirmations.confirmForUser(abroad, closed.paymentId()).status());
        assertEquals("RESTORED", restores.restore(abroad).status());
        assertTrue(subscriptions.currentSubscription(abroad).orElseThrow().currentPeriodEnd()
                .isBefore(Instant.now().plus(40, ChronoUnit.DAYS)));
        assertEquals("FAILED", confirmations.confirmForUser(abroad, closed.paymentId()).status());
    }

    @Test
    void theStoresGracePeriodAndRefundsDecideWhenPremiumEnds() throws Exception {
        var bought = subscribe(storePrice(null, "USD", "MONTH", "premium_monthly"), "sub-1");
        entitlements = premium(Instant.now().plus(30, ChronoUnit.DAYS));
        confirmations.confirmForUser(abroad, bought.paymentId());

        // The card was declined and the store is still trying.
        jdbc.update("UPDATE billing_subscriptions SET current_period_start=now()-interval '30 days',"
                + "current_period_end=now()-interval '3 hours' WHERE user_id=? AND status='ACTIVE'", abroad);
        Instant grace = Instant.now().plus(16, ChronoUnit.DAYS);
        entitlements = premium(Instant.now().minus(3, ChronoUnit.HOURS)).replace("\"expires_date\"",
                "\"grace_period_expires_date\":\"" + grace + "\",\"expires_date\"");
        storeEvents.checkEndingSubscriptions();
        assertTrue(subscriptions.currentSubscription(abroad).orElseThrow().currentPeriodEnd()
                .isAfter(grace.minus(1, ChronoUnit.MINUTES)));

        // Refunds of something else, or from before this subscription, do not end it.
        entitlements = "{}";
        storeSubscriptions = "{" + refunded("premium_yearly", Instant.now()) + ","
                + refunded("premium_monthly", Instant.now().minus(200, ChronoUnit.DAYS)) + "}";
        storeEvents.handle(event("evt-old"));
        assertTrue(subscriptions.currentSubscription(abroad).isPresent());

        // This one's refund does. The store could not be asked at first, so the event comes again.
        storeSubscriptions = "{" + refunded("premium_monthly", Instant.now()) + "}";
        storeStatus = 500;
        String body = "{\"event\":{\"id\":\"evt-refund\",\"type\":\"CANCELLATION\",\"app_user_id\":\"" + abroad + "\"}}";
        var delivery = post("/api/v1/billing/webhooks/revenuecat").header("Authorization", "rc_webhook_test")
                .contentType(MediaType.APPLICATION_JSON).content(body);
        mvc.perform(delivery).andExpect(status().isServiceUnavailable());
        assertTrue(subscriptions.currentSubscription(abroad).isPresent());
        storeStatus = 200;
        mvc.perform(delivery).andExpect(status().isOk());
        assertTrue(subscriptions.currentSubscription(abroad).isEmpty());
    }

    // ------------------------------------------------------------------ fixtures

    private UUID approvedBoost(UUID packId) {
        var boost = boosts.boost(abroad, new BoostInput(feedPost(abroad), "COMMUNITY", false, null, null, packId));
        assertEquals("PENDING_PAYMENT", review.approve(admin, boost.id()).status());
        return boost.id();
    }

    private UUID deposit(UUID campaign, UUID packId, String key) {
        return funding.startDeposit(abroad, campaign, new DepositRequest(null, "REVENUECAT", null, null, key, packId),
                "ios").paymentId();
    }

    private static CampaignInput edited(CampaignView c, Instant start, Instant end, Long budget) {
        return new CampaignInput(null, c.name(), null, c.campaignKind(), c.objective(), c.pricingModel(),
                c.chargeModel(), null, null, null, budget, null, start, end, c.timezone(), c.frequencyCapCount(),
                c.frequencyCapWindowHours(), List.of("FEED_NATIVE"), c.targets().stream().map(t -> new TargetInput(
                        t.dimension(), t.mode(), t.communityId())).toList());
    }

    private static String purchase(String id, Instant at, boolean sandbox) {
        return "{\"" + PRODUCT + "\":[{\"id\":\"" + id + "\",\"purchase_date\":\"" + at
                + "\",\"store\":\"app_store\",\"is_sandbox\":" + sandbox + "}]}";
    }

    private static String refunded(String product, Instant at) {
        return "\"" + product + "\":{\"refunded_at\":\"" + at + "\"}";
    }

    private Map<String, Object> event(String id) {
        return Map.of("event", Map.of("id", id, "type", "EXPIRATION", "app_user_id", abroad.toString()));
    }

    private UUID storePrice(UUID country, String currency, String interval, String product) {
        return billingAdmin.addPriceOption(admin, "SILVER", country, currency, new BigDecimal("4.99"), interval, 1,
                "RECURRING", product);
    }

    private BillingCheckoutService.CheckoutResult subscribe(UUID price, String key) {
        return checkout.checkout(abroad, new CheckoutRequest(null, null, price, "RECURRING", null, null, null,
                "REVENUECAT", null, key, null, "ios"));
    }

    private List<String> offered(UUID user, String platform) {
        return new ArrayList<>(checkout.options(user, null, platform).options().stream()
                .map(o -> o.providerKey()).distinct().toList());
    }

    private BillingCheckoutService.CheckoutResult transferCheckout(UUID user, String platform, String key) {
        return checkout.checkout(user, new CheckoutRequest(null, null, prepaid, "PREPAID", null, null, null,
                "BANK_TRANSFER", "BANK_TRANSFER", key, null, platform));
    }

    private static String cbe(String reference, String amount, String receiver, String account) {
        return "{\"success\":true,\"payer\":\"ABEBE KEBEDE\",\"payerAccount\":\"1****4321\",\"receiver\":\"" + receiver
                + "\",\"receiverAccount\":\"" + account + "\",\"amount\":" + amount + ",\"date\":\"" + Instant.now()
                + "\",\"reference\":\"" + reference + "\"}";
    }

    private static String telebirr(String reference, String amount) {
        String now = java.time.LocalDateTime.now(java.time.ZoneId.of("Africa/Addis_Ababa"))
                .format(java.time.format.DateTimeFormatter.ofPattern("dd-MM-yyyy HH:mm:ss"));
        return "{\"success\":true,\"data\":{\"payerName\":\"Abebe\",\"creditedPartyName\":\"" + RECEIVER
                + "\",\"creditedPartyAccountNo\":\"2519****3344\",\"transactionStatus\":\"Completed\",\"receiptNo\":\""
                + reference + "\",\"paymentDate\":\"" + now + "\",\"settledAmount\":\"" + amount + "\"}}";
    }

    private static String premium(Instant expires) {
        return "{\"premium\":{\"product_identifier\":\"premium_monthly\",\"purchase_date\":\"2026-12-01T10:00:00Z\","
                + "\"expires_date\":\"" + expires + "\"}}";
    }

    private String proofStatus(UUID proofId) {
        return jdbc.queryForObject("SELECT status FROM billing_payment_proofs WHERE id=?", String.class, proofId);
    }

    private String stateOf(UUID campaignId) {
        return jdbc.queryForObject("SELECT status FROM ad_campaigns WHERE id=?", String.class, campaignId);
    }

    private static RequestPostProcessor as(UUID user) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(user, UUID.randomUUID(), "member@example.test", List.of()), null, List.of()));
    }

    private UUID country(String name, String iso2, String iso3) {
        var existing = jdbc.queryForList("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
        if (!existing.isEmpty()) {
            jdbc.update("UPDATE countries SET is_active=true WHERE id=?", existing.get(0));
            return existing.get(0);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES(?,?,?)", name, iso2, iso3);
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
    }

    private UUID member(String subject, UUID current) {
        UUID id = IdentityTestSupport.provision(ctx, ISSUER, subject);
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?", et, current, id);
        communities.join(id, community);
        jdbc.update("INSERT INTO billing_entitlement_grants(feature_id,user_id,source_type,quantity_granted)"
                + " SELECT id,?,'ADMIN_GRANT',20 FROM billing_features WHERE feature_key='AD_CAMPAIGN_CREATE'", id);
        return id;
    }

    private UUID feedPost(UUID author) {
        UUID category = jdbc.queryForList("SELECT id FROM country_categories WHERE country_id=? LIMIT 1", UUID.class, gb)
                .stream().findFirst().orElseGet(() -> jdbc.queryForObject("INSERT INTO country_categories(country_id,"
                        + "name,slug) VALUES(?,'General','pay-general') RETURNING id", UUID.class, gb));
        jdbc.update("INSERT INTO country_category_modules(category_id,module_key) VALUES(?,'FEED')"
                + " ON CONFLICT DO NOTHING", category);
        return jdbc.queryForObject("INSERT INTO feed_posts(country_id,community_id,visibility_scope,author_id,"
                + "category_id,body,status,published_at) VALUES(?,?,'COMMUNITY',?,?,'Boost this','PUBLISHED',now())"
                + " RETURNING id", UUID.class, gb, community, author, category);
    }

    private static String code(Runnable call) {
        return assertThrows(ResponseStatusException.class, call::run).getReason();
    }
}
