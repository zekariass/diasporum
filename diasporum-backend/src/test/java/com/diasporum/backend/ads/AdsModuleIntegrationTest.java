package com.diasporum.backend.ads;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.ads.internal.application.AdCampaignService;
import com.diasporum.backend.ads.internal.application.AdDeliveryService;
import com.diasporum.backend.ads.internal.application.AdReviewService;
import com.diasporum.backend.ads.internal.application.AdsJobs;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeInput;
import com.diasporum.backend.ads.internal.domain.AdModels.SourceInput;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Ads module on real migrated PostgreSQL: review/funding lifecycle, viewer-based
 * targeting, CPM/CPC spend and budget exhaustion, frequency caps, interest opt-in,
 * promoted-content ownership/visibility, and the V48 database guards.
 */
@SpringBootTest(properties = {"diasporum.ads.moderation-mode=MANUAL",
        "diasporum.ads.funding-mode=MANUAL"})
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class AdsModuleIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired AdCampaignService ads;
    @Autowired AdReviewService review;
    @Autowired AdDeliveryService delivery;
    @Autowired AdsJobs jobs;
    @Autowired CommunityService communities;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate tx;
    @Autowired MockMvc mvc;

    private UUID et, er, gb, us;
    private UUID etGb, erGb, etUs;
    private UUID advertiser, admin, stranger, viewerEtGb, viewerErGb, viewerEtUs, viewer2EtGb;

    @BeforeEach
    void setup() {
        // Ledger and status history are append-only by trigger; bypass triggers for fixture reset only.
        tx.executeWithoutResult(s -> {
            jdbc.execute("SET LOCAL session_replication_role = replica");
            for (String table : new String[] {"ad_viewer_counters", "ad_viewer_preferences", "ad_campaign_metrics",
                    "ad_campaign_budget_ledger", "ad_campaign_status_history", "ad_creative_sources",
                    "ad_creative_assets", "ad_creatives", "ad_campaign_targets", "ad_campaign_placements",
                    "ad_campaigns", "vehicle_listings", "user_blocks", "user_interests", "global_user_roles",
                    "billing_usage_records", "billing_entitlement_grants", "community_memberships", "communities"}) {
                jdbc.update("DELETE FROM " + table);
            }
        });
        et = country("Ethiopia", "ET", "ETH");
        er = country("Eritrea", "ER", "ERI");
        gb = country("United Kingdom", "GB", "GBR");
        us = country("United States", "US", "USA");
        etGb = community("Ethiopians in the UK", "ads-et-gb", et, gb);
        erGb = community("Eritreans in the UK", "ads-er-gb", er, gb);
        etUs = community("Ethiopians in the US", "ads-et-us", et, us);
        advertiser = member("ads-advertiser", et, gb, etGb);
        viewerEtGb = member("ads-viewer-et-gb", et, gb, etGb);
        viewer2EtGb = member("ads-viewer2-et-gb", et, gb, etGb);
        viewerErGb = member("ads-viewer-er-gb", er, gb, erGb);
        viewerEtUs = member("ads-viewer-et-us", et, us, etUs);
        stranger = member("ads-stranger", et, gb, etGb);
        admin = IdentityTestSupport.provision(ctx, ISSUER, "ads-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                admin);
        jdbc.update("INSERT INTO billing_entitlement_grants(feature_id,user_id,source_type,quantity_granted)"
                + " SELECT id,?,'ADMIN_GRANT',20 FROM billing_features WHERE feature_key='AD_CAMPAIGN_CREATE'",
                advertiser);
    }

    // ------------------------------------------------------------------ fixtures

    private UUID country(String name, String iso2, String iso3) {
        var existing = jdbc.queryForList("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
        if (!existing.isEmpty()) return existing.get(0);
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES(?,?,?)", name, iso2, iso3);
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
    }

    private UUID community(String name, String slug, UUID origin, UUID destination) {
        return jdbc.queryForObject("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES(?,?,?,?) RETURNING id", UUID.class, name, slug, origin, destination);
    }

    private UUID member(String subject, UUID origin, UUID current, UUID communityId) {
        UUID id = IdentityTestSupport.provision(ctx, ISSUER, subject);
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?", origin, current, id);
        communities.join(id, communityId);
        return id;
    }

    private static TargetInput include(String dimension, UUID id) {
        return new TargetInput(dimension, "INCLUDE", id);
    }

    private static TargetInput exclude(String dimension, UUID id) {
        return new TargetInput(dimension, "EXCLUDE", id);
    }

    private static CampaignInput campaign(String charge, Long bid, long budget, Integer capCount, Integer capHours,
            List<TargetInput> targets) {
        boolean flat = "FLAT".equals(charge);
        return new CampaignInput(null, "Campaign " + UUID.randomUUID(), null, null, null,
                flat ? "FIXED_FEE" : "PREPAID_BUDGET", charge, flat ? null : bid, "GBP", flat ? budget : null,
                flat ? null : budget, null, Instant.now().minus(1, ChronoUnit.HOURS),
                Instant.now().plus(7, ChronoUnit.DAYS), "Europe/London", capCount, capHours,
                List.of("FEED_NATIVE"), targets);
    }

    private static CreativeInput dedicated(String headline) {
        return new CreativeInput("Creative", "DEDICATED", "NATIVE_CARD", headline, "Body copy", null,
                "LEARN_MORE", "https://example.test/landing", "en", Map.of(), List.of(), null);
    }

    /** Create → creative → submit → approve → deposit. Returns the campaign id. */
    private UUID live(CampaignInput input, CreativeInput creative, long deposit) {
        UUID id = ads.create(advertiser, input).id();
        ads.addCreative(advertiser, id, creative);
        assertEquals("PENDING_REVIEW", ads.submit(advertiser, id).status());
        review.approve(admin, id);
        if (deposit > 0) review.deposit(admin, id, deposit, "BANK-REF-1", "dep-" + id);
        return id;
    }

    private List<AdsApi.AdSlot> serve(UUID viewer, UUID communityId) {
        return delivery.eligibleAds(viewer, "FEED_NATIVE", communityId, 5);
    }

    private AdsApi.DeliveryRef ref(UUID campaignId, UUID communityId) {
        UUID creative = ads.get(advertiser, campaignId).creatives().get(0).id();
        return new AdsApi.DeliveryRef(campaignId, creative, "FEED_NATIVE", communityId);
    }

    private String statusOf(UUID campaignId) {
        return jdbc.queryForObject("SELECT status FROM ad_campaigns WHERE id=?", String.class, campaignId);
    }

    private static String code(Runnable call) {
        return assertThrows(ResponseStatusException.class, call::run).getReason();
    }

    private RequestPostProcessor asUser(UUID id) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(id, UUID.randomUUID(), "ads@example.test", List.of()), null, List.of()));
    }

    // ------------------------------------------------------------------ tests

    @Test
    void targetingMatchesTheViewersCommunityNotTheAdvertiser() {
        // "Everyone in the UK except the Eritrean community".
        UUID uk = live(campaign("CPM", 1000L, 100_000, null, null,
                List.of(include("DESTINATION_COUNTRY", gb), exclude("COMMUNITY", erGb))), dedicated("UK offer"), 50_000);
        assertEquals("ACTIVE", statusOf(uk));
        assertEquals(1, serve(viewerEtGb, etGb).size());
        assertTrue(serve(viewerErGb, erGb).isEmpty());
        assertTrue(serve(viewerEtUs, etUs).isEmpty());

        // "All Ethiopians, wherever they live": origin rule, independent of the advertiser's own country.
        UUID diaspora = live(campaign("CPM", 1000L, 100_000, null, null, List.of(include("ORIGIN_COUNTRY", et))),
                dedicated("Diaspora offer"), 50_000);
        assertTrue(serve(viewerEtUs, etUs).stream().anyMatch(s -> s.campaignId().equals(diaspora)));
        assertTrue(serve(viewerErGb, erGb).isEmpty());

        // A community the viewer cannot access yields nothing, even if targeted.
        assertTrue(delivery.eligibleAds(viewerEtUs, "FEED_NATIVE", erGb, 5).isEmpty());
        // Unknown placement yields nothing.
        assertTrue(delivery.eligibleAds(viewerEtGb, "NO_SUCH_PLACEMENT", etGb, 5).isEmpty());
        // Ads are labelled with the advertiser and carry the creative.
        AdsApi.AdSlot slot = serve(viewerEtGb, etGb).stream().filter(s -> s.campaignId().equals(uk)).findFirst()
                .orElseThrow();
        assertEquals("UK offer", slot.headline());
        assertEquals("Learn More", slot.callToActionLabel());
        assertEquals("ads-advertiser", slot.advertiserName());
    }

    @Test
    void submitRequiresAudienceCreativeAndEntitlement() {
        UUID noAudience = ads.create(advertiser, campaign("CPM", 1000L, 10_000, null, null, List.of())).id();
        ads.addCreative(advertiser, noAudience, dedicated("x"));
        assertEquals("AD_TARGETING_REQUIRED", code(() -> ads.submit(advertiser, noAudience)));

        UUID noCreative = ads.create(advertiser, campaign("CPM", 1000L, 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        assertEquals("AD_CREATIVE_REQUIRED", code(() -> ads.submit(advertiser, noCreative)));

        assertEquals("AD_BID_REQUIRED", code(() -> ads.create(advertiser,
                campaign("CPM", null, 10_000, null, null, List.of()))));
        assertEquals("AD_CURRENCY_INVALID", code(() -> ads.create(advertiser, new CampaignInput(null, "x", null,
                null, null, "FIXED_FEE", "FLAT", null, "XXX", 100L, null, null, Instant.now(),
                Instant.now().plus(1, ChronoUnit.DAYS), "UTC", null, null, List.of(), List.of()))));

        jdbc.update("DELETE FROM billing_entitlement_grants");
        UUID unfunded = ads.create(advertiser, campaign("CPM", 1000L, 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        ads.addCreative(advertiser, unfunded, dedicated("x"));
        ResponseStatusException denied = assertThrows(ResponseStatusException.class,
                () -> ads.submit(advertiser, unfunded));
        assertEquals(HttpStatus.FORBIDDEN, denied.getStatusCode());
        assertEquals("DRAFT", statusOf(unfunded));
    }

    @Test
    void cpmSpendAccruesExactlyExhaustsBudgetAndPostsToImmutableLedger() {
        UUID id = ads.create(advertiser, campaign("CPM", 1500L, 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        ads.addCreative(advertiser, id, dedicated("Budgeted"));
        ads.submit(advertiser, id);
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "pending review must not serve");
        assertEquals("PENDING_PAYMENT", review.approve(admin, id).status());
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "unfunded must not serve");
        assertEquals("ACTIVE", review.deposit(admin, id, 3, "BANK-REF-9", "dep-small").status());
        // Replaying the same deposit key adds nothing; reusing it with another amount is refused.
        review.deposit(admin, id, 3, "BANK-REF-9", "dep-small");
        assertEquals(3L, jdbc.queryForObject("SELECT sum(amount_minor) FROM ad_campaign_budget_ledger"
                + " WHERE campaign_id=? AND entry_type='DEPOSIT'", Long.class, id));
        assertEquals("IDEMPOTENCY_KEY_REUSED", code(() -> review.deposit(admin, id, 4, "BANK-REF-9", "dep-small")));

        AdsApi.DeliveryRef ref = ref(id, etGb);
        // £15.00 CPM = 1.5 minor units per impression: spend floor(1*1.5)=1, then floor(2*1.5)=3.
        assertTrue(delivery.recordImpression(viewerEtGb, ref).billable());
        assertEquals(1L, jdbc.queryForObject("SELECT total_spend_minor FROM ad_campaigns WHERE id=?", Long.class, id));
        assertTrue(delivery.recordImpression(viewer2EtGb, ref).counted());
        assertEquals("BUDGET_EXHAUSTED", statusOf(id));
        assertTrue(serve(viewerEtGb, etGb).isEmpty());
        assertFalse(delivery.recordImpression(viewerEtGb, ref).counted());
        assertEquals(3L, jdbc.queryForObject("SELECT sum(delivery_cost_minor) FROM ad_campaign_metrics"
                + " WHERE campaign_id=?", Long.class, id));

        jobs.postSpend();
        jobs.postSpend();
        assertEquals(List.of(-3L), jdbc.queryForList("SELECT amount_minor FROM ad_campaign_budget_ledger"
                + " WHERE campaign_id=? AND entry_type='SPEND'", Long.class, id));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "UPDATE ad_campaign_budget_ledger SET amount_minor=0 WHERE campaign_id=?", id));

        // Top-up reactivates.
        assertEquals("ACTIVE", review.deposit(admin, id, 1000, "BANK-REF-10", "dep-topup").status());
        // Each status change happened in its own transaction, so changed_at orders them.
        assertEquals(List.of("DRAFT", "PENDING_REVIEW", "PENDING_PAYMENT", "ACTIVE", "BUDGET_EXHAUSTED", "ACTIVE"),
                jdbc.queryForList("SELECT new_status FROM ad_campaign_status_history WHERE campaign_id=?"
                        + " ORDER BY changed_at", String.class, id));
        assertEquals("SYSTEM", jdbc.queryForObject("SELECT change_source FROM ad_campaign_status_history"
                + " WHERE campaign_id=? AND new_status='BUDGET_EXHAUSTED'", String.class, id));
        assertEquals(admin, jdbc.queryForObject("SELECT changed_by_user_id FROM ad_campaign_status_history"
                + " WHERE campaign_id=? AND new_status='PENDING_PAYMENT'", UUID.class, id));
    }

    @Test
    void cpcBillsOnlyFirstClickAfterAnImpressionAndFrequencyCapStopsServing() {
        UUID id = live(campaign("CPC", 25L, 10_000, 1, 24, List.of(include("COMMUNITY", etGb))),
                dedicated("Click me"), 1_000);
        AdsApi.DeliveryRef ref = ref(id, etGb);
        // Click with no counted impression: recorded as invalid, not billed.
        AdsApi.DeliveryResult blind = delivery.recordClick(viewer2EtGb, ref);
        assertTrue(blind.counted());
        assertFalse(blind.billable());

        assertEquals(1, serve(viewerEtGb, etGb).size());
        assertTrue(delivery.recordImpression(viewerEtGb, ref).counted());
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "frequency cap 1/24h reached");
        assertFalse(delivery.recordImpression(viewerEtGb, ref).counted());
        assertTrue(delivery.recordClick(viewerEtGb, ref).billable());
        assertFalse(delivery.recordClick(viewerEtGb, ref).billable());

        var totals = jdbc.queryForMap("SELECT billable_units,total_spend_minor,total_clicks,total_impressions"
                + " FROM ad_campaigns WHERE id=?", id);
        assertEquals(1L, ((Number) totals.get("billable_units")).longValue());
        assertEquals(25L, ((Number) totals.get("total_spend_minor")).longValue());
        assertEquals(3L, ((Number) totals.get("total_clicks")).longValue());
        assertEquals(1L, ((Number) totals.get("total_impressions")).longValue());
        assertEquals(2L, jdbc.queryForObject("SELECT sum(invalid_clicks_count) FROM ad_campaign_metrics"
                + " WHERE campaign_id=?", Long.class, id));
    }

    @Test
    void interestTargetingRequiresViewerOptIn() {
        UUID interest = jdbc.queryForObject("INSERT INTO interests(interest_key,display_name) VALUES(?,'Football')"
                + " RETURNING id", UUID.class, "football-" + UUID.randomUUID());
        jdbc.update("INSERT INTO user_interests(user_id,interest_id) VALUES(?,?)", viewerEtGb, interest);
        live(campaign("CPM", 1000L, 10_000, null, null, List.of(include("DESTINATION_COUNTRY", gb),
                include("INTEREST", interest))), dedicated("Match tickets"), 5_000);
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "not opted in");
        delivery.setInterestTargetingOptIn(viewerEtGb, true);
        assertEquals(1, serve(viewerEtGb, etGb).size());
        delivery.setInterestTargetingOptIn(viewer2EtGb, true);
        assertTrue(serve(viewer2EtGb, etGb).isEmpty(), "opted in but no matching interest");
    }

    @Test
    void editingAnApprovedCreativeRequiresReReview() {
        UUID id = live(campaign("CPM", 1000L, 10_000, null, null, List.of(include("COMMUNITY", etGb))),
                dedicated("Original"), 5_000);
        UUID creative = ads.get(advertiser, id).creatives().get(0).id();
        assertEquals("PENDING_REVIEW", ads.updateCreative(advertiser, creative, dedicated("Changed")).status());
        assertTrue(serve(viewerEtGb, etGb).isEmpty());
        assertEquals(1, review.reviewQueue(admin).size());
        review.reviewCreative(admin, creative, true, null);
        assertEquals("Changed", serve(viewerEtGb, etGb).get(0).headline());
    }

    @Test
    void promotedListingMustBeOwnedLiveAndVisibleInTheViewersCountry() {
        UUID own = vehicle(advertiser);
        UUID foreign = vehicle(stranger);
        UUID id = ads.create(advertiser, campaign("CPM", 1000L, 10_000, null, null,
                List.of(include("DESTINATION_COUNTRY", gb)))).id();
        assertEquals("AD_SOURCE_NOT_OWNED", code(() -> ads.addCreative(advertiser, id, promoted(foreign))));
        ads.addCreative(advertiser, id, promoted(own));
        ads.submit(advertiser, id);
        review.approve(admin, id);
        review.deposit(admin, id, 5_000, "BANK-REF-2", "dep-promoted");
        AdsApi.AdSlot slot = serve(viewerEtGb, etGb).get(0);
        assertEquals("VEHICLE_LISTING", slot.sourceType());
        assertEquals(own, slot.sourceId());
        jdbc.update("UPDATE vehicle_listings SET status='PAUSED' WHERE id=?", own);
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "unpublished source stops serving");
    }

    private CreativeInput promoted(UUID vehicleId) {
        return new CreativeInput("Promoted car", "PROMOTED_CONTENT", "NATIVE_CARD", null, null, null, null, null,
                null, Map.of(), List.of(), new SourceInput("VEHICLE_LISTING", vehicleId));
    }

    private UUID vehicle(UUID owner) {
        return jdbc.queryForObject("INSERT INTO vehicle_listings(country_id,owner_user_id,visibility_scope,"
                + "listing_purpose,vehicle_category_id,make_id,model_id,title,description,price_amount,currency_code,"
                + "status,published_at) SELECT ?,?,'COUNTRY','SALE',c.id,m.id,mo.id,'Corolla','Well kept',5000,'GBP',"
                + "'PUBLISHED',now() FROM vehicle_categories c, vehicle_makes m JOIN vehicle_models mo"
                + " ON mo.make_id=m.id WHERE c.category_key='CAR' AND m.make_key='TOYOTA' AND mo.model_key='COROLLA'"
                + " RETURNING id", UUID.class, gb, owner);
    }

    @Test
    void accessForgeryAndBlocksAreEnforced() {
        UUID id = live(campaign("CPM", 1000L, 10_000, null, null, List.of(include("DESTINATION_COUNTRY", gb))),
                dedicated("Guarded"), 5_000);
        assertEquals("AD_CAMPAIGN_NOT_FOUND", code(() -> ads.get(stranger, id)));
        assertEquals("AD_CAMPAIGN_NOT_FOUND", code(() -> ads.pause(stranger, id)));
        assertEquals("PLATFORM_ADMIN_REQUIRED", code(() -> review.reviewQueue(advertiser)));
        // A viewer outside the audience cannot get an impression counted by replaying the ref.
        assertFalse(delivery.recordImpression(viewerEtUs, ref(id, etUs)).counted());
        assertEquals(0L, jdbc.queryForObject("SELECT total_impressions FROM ad_campaigns WHERE id=?", Long.class, id));
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", viewerEtGb, advertiser);
        assertTrue(serve(viewerEtGb, etGb).isEmpty());
        assertEquals(1, serve(viewer2EtGb, etGb).size());
    }

    @Test
    void databaseGuardsStatusFlowAndAdjustments() {
        UUID id = ads.create(advertiser, campaign("CPM", 1000L, 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        assertThrows(DataIntegrityViolationException.class,
                () -> jdbc.update("UPDATE ad_campaigns SET status='ACTIVE' WHERE id=?", id));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "INSERT INTO ad_campaigns(individual_user_id,created_by_user_id,name,campaign_kind,objective,"
                        + "pricing_model,charge_model,currency_code,fixed_fee_amount_minor,starts_at,ends_at,status)"
                        + " VALUES(?,?,'x','STANDARD','AWARENESS','FIXED_FEE','FLAT','GBP',100,now(),"
                        + "now()+interval '1 day','ACTIVE')", advertiser, advertiser));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "INSERT INTO ad_campaign_budget_ledger(campaign_id,entry_type,amount_minor,currency_code,"
                        + "idempotency_key) VALUES(?,'ADJUSTMENT',5,'GBP','adj-no-reason')", id));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "INSERT INTO ad_campaign_budget_ledger(campaign_id,entry_type,amount_minor,currency_code,"
                        + "idempotency_key) VALUES(?,'DEPOSIT',5,'EUR','dep-wrong-currency')", id));
        assertEquals("AD_REASON_REQUIRED", code(() -> review.adjust(admin, id, 5, "short", "adj-1")));
        // Draft without ledger rows can be deleted; history goes with it.
        ads.delete(advertiser, id);
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM ad_campaign_status_history WHERE campaign_id=?",
                Integer.class, id));
    }

    @Test
    void httpRoutesRequireAuthenticationAndAdminRole() throws Exception {
        mvc.perform(get("/api/v1/ads/serve").param("placement", "FEED_NATIVE")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/ads/placements").with(asUser(viewerEtGb))).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].code").exists());
        mvc.perform(get("/api/v1/ads/serve").param("placement", "FEED_NATIVE").with(asUser(viewerEtGb)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items").isArray());
        mvc.perform(get("/api/v1/admin/ads/review-queue").with(asUser(advertiser)))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PLATFORM_ADMIN_REQUIRED"));
        mvc.perform(post("/api/v1/ads/campaigns").with(asUser(advertiser))
                        .contentType("application/json").content("{\"name\":\"x\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("AD_PRICING_INVALID"));
    }
}
