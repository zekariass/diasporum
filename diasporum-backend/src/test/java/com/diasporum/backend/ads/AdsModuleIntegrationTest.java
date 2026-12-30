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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.ads.internal.application.AdCampaignService;
import com.diasporum.backend.ads.internal.application.AdDeliveryService;
import com.diasporum.backend.ads.internal.application.AdNetworkFillService;
import com.diasporum.backend.ads.internal.application.AdRateCardService;
import com.diasporum.backend.ads.internal.application.AdReviewService;
import com.diasporum.backend.ads.internal.application.AdsJobs;
import com.diasporum.backend.ads.internal.domain.AdModels.AssetInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeInput;
import com.diasporum.backend.ads.internal.domain.AdModels.SourceInput;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.feed.internal.application.FeedService;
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
    @Autowired AdNetworkFillService networkFill;
    @Autowired AdRateCardService rateCards;
    @Autowired AdsJobs jobs;
    @Autowired CommunityService communities;
    @Autowired FeedService feed;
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
                    "ad_campaigns", "feed_post_media", "feed_post_comments", "feed_post_reactions",
                    "feed_post_tags", "feed_post_communities", "feed_post_community_stats",
                    "post_saves", "post_shares", "feed_posts",
                    "vehicle_listings", "user_blocks", "user_interests", "global_user_roles",
                    "billing_usage_records", "billing_entitlement_grants", "community_memberships", "communities"}) {
                jdbc.update("DELETE FROM " + table);
            }
            // Country-specific rate rows are test fixtures; the seeded global defaults stay.
            jdbc.update("DELETE FROM ad_rate_cards WHERE country_id IS NOT NULL");
            jdbc.update("DELETE FROM feature_flags WHERE flag_key='ADS_NETWORK_FILL'");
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

    /** Pricing inputs are server-resolved from the rate card; the client sends none. */
    private static CampaignInput campaign(String charge, long budget, Integer capCount, Integer capHours,
            List<TargetInput> targets) {
        boolean flat = "FLAT".equals(charge);
        return new CampaignInput(null, "Campaign " + UUID.randomUUID(), null, null, null,
                flat ? "FIXED_FEE" : "PREPAID_BUDGET", charge, null, null, null,
                flat ? null : budget, null, Instant.now().minus(1, ChronoUnit.HOURS),
                Instant.now().plus(7, ChronoUnit.DAYS), "Europe/London", capCount, capHours,
                List.of("FEED_NATIVE"), targets);
    }

    private void rate(UUID country, String chargeModel, long rateMinor, String currency) {
        jdbc.update("INSERT INTO ad_rate_cards(country_id,charge_model,rate_minor,currency_code) VALUES(?,?,?,?)",
                country, chargeModel, rateMinor, currency);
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

    /** Lets the 30-minute cooldown pass first, so callers test eligibility only. */
    private List<AdsApi.AdSlot> serve(UUID viewer, UUID communityId) {
        jdbc.update("UPDATE ad_serves SET served_at=served_at - interval '31 minutes'");
        return delivery.eligibleAds(viewer, "FEED_NATIVE", communityId, 5);
    }

    /** Serves the feed to {@code viewer} and returns the reference for that campaign's slot. */
    private AdsApi.DeliveryRef served(UUID viewer, UUID communityId, UUID campaignId) {
        AdsApi.AdSlot slot = serve(viewer, communityId).stream()
                .filter(s -> s.campaignId().equals(campaignId)).findFirst()
                .orElseThrow(() -> new AssertionError("campaign not served to viewer"));
        assertNotNull(slot.serveToken());
        return new AdsApi.DeliveryRef(slot.serveToken(), slot.campaignId(), slot.creativeId(),
                slot.placementCode(), slot.communityId());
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
        UUID uk = live(campaign("CPM", 100_000, null, null,
                List.of(include("DESTINATION_COUNTRY", gb), exclude("COMMUNITY", erGb))), dedicated("UK offer"), 50_000);
        assertEquals("ACTIVE", statusOf(uk));
        assertEquals(1, serve(viewerEtGb, etGb).size());
        assertTrue(serve(viewerErGb, erGb).isEmpty());
        assertTrue(serve(viewerEtUs, etUs).isEmpty());

        // "All Ethiopians, wherever they live": origin rule, independent of the advertiser's own country.
        UUID diaspora = live(campaign("CPM", 100_000, null, null, List.of(include("ORIGIN_COUNTRY", et))),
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
    void theSameAdWaitsHalfAnHourBeforeReachingAViewerAgain() {
        live(campaign("CPM", 100_000, null, null, List.of(include("COMMUNITY", etGb))),
                dedicated("Once in a while"), 50_000);
        assertEquals(1, delivery.eligibleAds(viewerEtGb, "FEED_NATIVE", etGb, 5).size());
        assertTrue(delivery.eligibleAds(viewerEtGb, "FEED_NATIVE", etGb, 5).isEmpty());
        assertEquals(1, delivery.eligibleAds(viewer2EtGb, "FEED_NATIVE", etGb, 5).size(),
                "the wait is per viewer");
        jdbc.update("UPDATE ad_serves SET served_at=now() - interval '31 minutes'");
        assertEquals(1, delivery.eligibleAds(viewerEtGb, "FEED_NATIVE", etGb, 5).size());
    }

    @Test
    void theAdvertisersCampaignListCarriesEachCampaignsTargets() {
        UUID one = ads.create(advertiser, campaign("CPM", 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        UUID none = ads.create(advertiser, campaign("CPM", 10_000, null, null, List.of())).id();

        var listed = ads.list(advertiser, null);
        var withTarget = listed.stream().filter(c -> c.id().equals(one)).findFirst().orElseThrow();
        assertEquals(etGb, withTarget.targets().getFirst().communityId());
        assertEquals(1, withTarget.targets().size());
        assertEquals(0, listed.stream().filter(c -> c.id().equals(none)).findFirst().orElseThrow()
                .targets().size());
    }

    @Test
    void submitRequiresAudienceCreativeAndEntitlement() {
        UUID noAudience = ads.create(advertiser, campaign("CPM", 10_000, null, null, List.of())).id();
        ads.addCreative(advertiser, noAudience, dedicated("x"));
        assertEquals("AD_TARGETING_REQUIRED", code(() -> ads.submit(advertiser, noAudience)));

        UUID noCreative = ads.create(advertiser, campaign("CPM", 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        assertEquals("AD_CREATIVE_REQUIRED", code(() -> ads.submit(advertiser, noCreative)));

        // Prepaid requires a positive total budget; fixed fee never takes a charge model.
        assertEquals("AD_BUDGET_REQUIRED", code(() -> ads.create(advertiser,
                campaign("CPM", 0, null, null, List.of()))));
        assertEquals("AD_PRICING_INVALID", code(() -> ads.create(advertiser, new CampaignInput(null, "x", null,
                null, null, "FIXED_FEE", "CPM", null, null, null, null, null, Instant.now(),
                Instant.now().plus(1, ChronoUnit.DAYS), "UTC", null, null, List.of(), List.of()))));

        jdbc.update("DELETE FROM billing_entitlement_grants");
        UUID unfunded = ads.create(advertiser, campaign("CPM", 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        ads.addCreative(advertiser, unfunded, dedicated("x"));
        ResponseStatusException denied = assertThrows(ResponseStatusException.class,
                () -> ads.submit(advertiser, unfunded));
        assertEquals(HttpStatus.FORBIDDEN, denied.getStatusCode());
        assertEquals("DRAFT", statusOf(unfunded));
    }

    @Test
    void cpmSpendAccruesExactlyExhaustsBudgetAndPostsToImmutableLedger() {
        // £15.00 CPM pinned for the advertiser's market: 1.5 minor units per impression.
        rate(gb, "CPM", 1500, "GBP");
        UUID id = ads.create(advertiser, campaign("CPM", 10_000, null, null,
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

        AdsApi.DeliveryRef ref = served(viewerEtGb, etGb, id);
        AdsApi.DeliveryRef ref2 = served(viewer2EtGb, etGb, id);
        AdsApi.DeliveryRef later = served(viewerEtGb, etGb, id);
        // £15.00 CPM = 1.5 minor units per impression: spend floor(1*1.5)=1, then floor(2*1.5)=3.
        assertTrue(delivery.recordImpression(viewerEtGb, ref).billable());
        assertEquals(1L, jdbc.queryForObject("SELECT total_spend_minor FROM ad_campaigns WHERE id=?", Long.class, id));
        // A token counts once, and only for the viewer it was issued to.
        assertFalse(delivery.recordImpression(viewerEtGb, ref).counted());
        assertFalse(delivery.recordImpression(viewer2EtGb, ref).counted());
        assertTrue(delivery.recordImpression(viewer2EtGb, ref2).counted());
        assertEquals("BUDGET_EXHAUSTED", statusOf(id));
        assertTrue(serve(viewerEtGb, etGb).isEmpty());
        assertFalse(delivery.recordImpression(viewerEtGb, later).counted());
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
        // £0.25 per billable click pinned for the advertiser's market.
        rate(gb, "CPC", 25, "GBP");
        UUID id = live(campaign("CPC", 10_000, 1, 24, List.of(include("COMMUNITY", etGb))),
                dedicated("Click me"), 1_000);
        // Click with no counted impression on that serve: recorded as invalid, not billed.
        AdsApi.DeliveryResult blind = delivery.recordClick(viewer2EtGb, served(viewer2EtGb, etGb, id));
        assertTrue(blind.counted());
        assertFalse(blind.billable());

        AdsApi.DeliveryRef ref = served(viewerEtGb, etGb, id);
        assertTrue(delivery.recordImpression(viewerEtGb, ref).counted());
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "frequency cap 1/24h reached");
        assertFalse(delivery.recordImpression(viewerEtGb, ref).counted());
        assertTrue(delivery.recordClick(viewerEtGb, ref).billable());
        assertFalse(delivery.recordClick(viewerEtGb, ref).counted());   // one click per serve

        var totals = jdbc.queryForMap("SELECT billable_units,total_spend_minor,total_clicks,total_impressions"
                + " FROM ad_campaigns WHERE id=?", id);
        assertEquals(1L, ((Number) totals.get("billable_units")).longValue());
        assertEquals(25L, ((Number) totals.get("total_spend_minor")).longValue());
        assertEquals(2L, ((Number) totals.get("total_clicks")).longValue());
        assertEquals(1L, ((Number) totals.get("total_impressions")).longValue());
        assertEquals(1L, jdbc.queryForObject("SELECT sum(invalid_clicks_count) FROM ad_campaign_metrics"
                + " WHERE campaign_id=?", Long.class, id));
    }

    @Test
    void interestTargetingRequiresViewerOptIn() {
        UUID interest = jdbc.queryForObject("INSERT INTO interests(interest_key,display_name) VALUES(?,'Football')"
                + " RETURNING id", UUID.class, "football-" + UUID.randomUUID());
        jdbc.update("INSERT INTO user_interests(user_id,interest_id) VALUES(?,?)", viewerEtGb, interest);
        live(campaign("CPM", 10_000, null, null, List.of(include("DESTINATION_COUNTRY", gb),
                include("INTEREST", interest))), dedicated("Match tickets"), 5_000);
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "not opted in");
        delivery.setInterestTargetingOptIn(viewerEtGb, true);
        assertEquals(1, serve(viewerEtGb, etGb).size());
        delivery.setInterestTargetingOptIn(viewer2EtGb, true);
        assertTrue(serve(viewer2EtGb, etGb).isEmpty(), "opted in but no matching interest");
    }

    @Test
    void dedicatedCreativeMaterializesAnEngagementBackingPost() {
        UUID photo = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,"
                        + "mime_type,status,size_bytes) VALUES(?,?,'test','ads/hero','AD_CREATIVE',"
                        + "'image/png','READY',10)", photo, advertiser);
        UUID id = live(campaign("CPM", 10_000, null, null, List.of(include("COMMUNITY", etGb))),
                new CreativeInput("Creative", "DEDICATED", "NATIVE_CARD", "Injera promo", "Body copy",
                        null, "LEARN_MORE", "https://example.test/landing", "en", Map.of(),
                        List.of(new AssetInput(photo, "PRIMARY_IMAGE")), null), 5_000);
        UUID creative = ads.get(advertiser, id).creatives().get(0).id();
        UUID postId = jdbc.queryForObject("SELECT feed_post_id FROM ad_creatives WHERE id=?",
                UUID.class, creative);
        assertNotNull(postId, "a dedicated creative gets a hidden backing post");

        var post = jdbc.queryForMap("SELECT status::text s,is_sponsored,title,body,link_url,"
                + "visibility_scope::text scope FROM feed_posts WHERE id=?", postId);
        assertEquals("PUBLISHED", post.get("s"));
        assertEquals(true, post.get("is_sponsored"));
        assertEquals("Injera promo", post.get("title"));
        assertEquals("Body copy", post.get("body"));
        assertEquals("https://example.test/landing", post.get("link_url"));
        assertEquals(List.of(photo), jdbc.queryForList(
                "SELECT media_id FROM feed_post_media WHERE post_id=?", UUID.class, postId));

        // The backing post never surfaces in organic listings.
        assertTrue(feed.communityFeed(viewerEtGb, etGb, "LATEST", null, null, 20).items().stream()
                .noneMatch(i -> postId.equals(i.sourceId())));
        assertTrue(feed.authorFeed(viewerEtGb, advertiser, null, 20).items().stream()
                .noneMatch(i -> postId.equals(i.sourceId())));

        // The served slot carries it and viewers engage through the normal feed APIs.
        assertEquals(postId, serve(viewerEtGb, etGb).get(0).engagementPostId());
        feed.react(viewerEtGb, postId, "LIKE");
        feed.save(viewerEtGb, postId);
        feed.share(viewerEtGb, postId, "SYSTEM_SHARE");
        feed.comment(viewerEtGb, postId, null, "Nice offer");
        var counts = jdbc.queryForMap("SELECT reaction_count,comment_count,share_count"
                + " FROM feed_posts WHERE id=?", postId);
        assertEquals(1, ((Number) counts.get("reaction_count")).intValue());
        assertEquals(1, ((Number) counts.get("comment_count")).intValue());
        assertEquals(1, ((Number) counts.get("share_count")).intValue());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM post_saves WHERE post_id=?",
                Integer.class, postId));

        // Edits sync the post; archiving deletes it while the creative keeps the link.
        assertEquals("PENDING_REVIEW",
                ads.updateCreative(advertiser, creative, dedicated("Injera promo v2")).status());
        assertEquals("Injera promo v2", jdbc.queryForObject(
                "SELECT title FROM feed_posts WHERE id=?", String.class, postId));
        // Unreviewed edits are not public: no bait-and-switch on saved or shared ads.
        assertEquals("DRAFT", jdbc.queryForObject(
                "SELECT status::text FROM feed_posts WHERE id=?", String.class, postId));
        org.junit.jupiter.api.Assertions.assertThrows(ResponseStatusException.class,
                () -> feed.getPost(viewerEtGb, postId));
        ads.archiveCreative(advertiser, creative);
        assertEquals("DELETED", jdbc.queryForObject(
                "SELECT status::text FROM feed_posts WHERE id=?", String.class, postId));
        assertTrue(serve(viewerEtGb, etGb).isEmpty());
    }

    @Test
    void editingAnApprovedCreativeRequiresReReview() {
        UUID id = live(campaign("CPM", 10_000, null, null, List.of(include("COMMUNITY", etGb))),
                dedicated("Original"), 5_000);
        UUID creative = ads.get(advertiser, id).creatives().get(0).id();
        assertEquals("PENDING_REVIEW", ads.updateCreative(advertiser, creative, dedicated("Changed")).status());
        assertTrue(serve(viewerEtGb, etGb).isEmpty());
        assertEquals(1, review.reviewQueue(admin).size());
        review.reviewCreative(admin, creative, true, null);
        assertEquals("Changed", serve(viewerEtGb, etGb).get(0).headline());
    }

    @Test
    void retiredMarketplaceListingsCannotBePromoted() {
        UUID id = ads.create(advertiser, campaign("CPM", 10_000, null, null,
                List.of(include("DESTINATION_COUNTRY", gb)))).id();
        for (String retired : List.of("PROPERTY_LISTING", "VEHICLE_LISTING", "JOB_LISTING", "SERVICE_LISTING",
                "SPARE_BAG_SENDER_REQUEST", "SPARE_BAG_TRAVELLER_JOURNEY")) {
            assertEquals("AD_SOURCE_TYPE_NOT_SUPPORTED", code(() -> ads.addCreative(advertiser, id,
                    new CreativeInput("Promoted", "PROMOTED_CONTENT", "NATIVE_CARD", null, null, null, null, null,
                            null, Map.of(), List.of(), new SourceInput(retired, UUID.randomUUID())))), retired);
        }
    }

    @Test
    void accessForgeryAndBlocksAreEnforced() {
        UUID id = live(campaign("CPM", 10_000, null, null, List.of(include("DESTINATION_COUNTRY", gb))),
                dedicated("Guarded"), 5_000);
        assertEquals("AD_CAMPAIGN_NOT_FOUND", code(() -> ads.get(stranger, id)));
        assertEquals("AD_CAMPAIGN_NOT_FOUND", code(() -> ads.pause(stranger, id)));
        assertEquals("PLATFORM_ADMIN_REQUIRED", code(() -> review.reviewQueue(advertiser)));
        // A viewer outside the audience cannot count an impression with someone else's token,
        // a forged token, a reference without a token, or an expired token.
        AdsApi.DeliveryRef stolen = served(viewerEtGb, etGb, id);
        assertFalse(delivery.recordImpression(viewerEtUs, stolen).counted());
        assertFalse(delivery.recordImpression(viewerEtGb, new AdsApi.DeliveryRef(UUID.randomUUID(),
                stolen.campaignId(), stolen.creativeId(), stolen.placementCode(), stolen.communityId())).counted());
        assertFalse(delivery.recordImpression(viewerEtGb, new AdsApi.DeliveryRef(null,
                stolen.campaignId(), stolen.creativeId(), stolen.placementCode(), stolen.communityId())).counted());
        jdbc.update("UPDATE ad_serves SET served_at=now() - interval '2 hours',"
                + " expires_at=now() - interval '1 hour' WHERE id=?", stolen.serveToken());
        assertFalse(delivery.recordImpression(viewerEtGb, stolen).counted());
        assertEquals(0L, jdbc.queryForObject("SELECT total_impressions FROM ad_campaigns WHERE id=?", Long.class, id));
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", viewerEtGb, advertiser);
        assertTrue(serve(viewerEtGb, etGb).isEmpty());
        assertEquals(1, serve(viewer2EtGb, etGb).size());
    }

    @Test
    void databaseGuardsStatusFlowAndAdjustments() {
        // GBP campaign so the ledger currency-mismatch cases isolate the intended constraint.
        rate(gb, "CPM", 1000, "GBP");
        UUID id = ads.create(advertiser, campaign("CPM", 10_000, null, null,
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

    // ------------------------------------------------------------------ rate-card pricing

    /** FIXED_FEE input for a custom schedule; everything else mirrors the fixture. */
    private static CampaignInput fixedCampaign(Instant startsAt, Instant endsAt) {
        return new CampaignInput(null, "Fixed " + UUID.randomUUID(), null, null, null, "FIXED_FEE", "FLAT",
                null, null, null, null, null, startsAt, endsAt, "Europe/London", null, null,
                List.of("FEED_NATIVE"), List.of());
    }

    @Test
    void fixedFeeIsTheFlatRateTimesBillableDaysAndSnapshotsAtSave() {
        rate(gb, "FLAT", 1000, "GBP");
        Instant start = Instant.now().plus(1, ChronoUnit.HOURS);
        // Exactly 7×24h → 7 billable days; one extra hour rounds up to 8.
        UUID seven = ads.create(advertiser, fixedCampaign(start, start.plus(7, ChronoUnit.DAYS))).id();
        var view = ads.get(advertiser, seven);
        assertEquals(7000L, view.fixedFeeAmountMinor());
        assertEquals("GBP", view.currencyCode());
        assertNull(view.budgetLimitMinor(), "prepaid budget caps are meaningless on FLAT");
        assertNull(view.bidAmountMinor());

        UUID eight = ads.create(advertiser,
                fixedCampaign(start, start.plus(7, ChronoUnit.DAYS).plus(1, ChronoUnit.HOURS))).id();
        assertEquals(8000L, ads.get(advertiser, eight).fixedFeeAmountMinor());

        // A later rate change does not reprice the saved draft — but re-saving re-resolves it.
        jdbc.update("UPDATE ad_rate_cards SET rate_minor=2000 WHERE country_id=? AND charge_model='FLAT'", gb);
        assertEquals(7000L, ads.get(advertiser, seven).fixedFeeAmountMinor());
        var resaved = ads.update(advertiser, seven, fixedCampaign(start, start.plus(7, ChronoUnit.DAYS)));
        assertEquals(14000L, resaved.fixedFeeAmountMinor());
    }

    @Test
    void rateResolutionFallsBackToTheGlobalDefaultAndTheCountryRowWins() {
        // No GB row: the seeded global default (USD 500 CPM) prices the campaign.
        UUID fallback = ads.create(advertiser, campaign("CPM", 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        var fallbackView = ads.get(advertiser, fallback);
        assertEquals("USD", fallbackView.currencyCode());
        assertEquals(500L, fallbackView.bidAmountMinor());

        // A country row wins over the default; the existing draft keeps its snapshot.
        rate(gb, "CPM", 1500, "GBP");
        UUID local = ads.create(advertiser, campaign("CPM", 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        var localView = ads.get(advertiser, local);
        assertEquals("GBP", localView.currencyCode());
        assertEquals(1500L, localView.bidAmountMinor());
        assertEquals("USD", ads.get(advertiser, fallback).currencyCode());
    }

    @Test
    void unavailableRateAndMissingProfileCountryBlockCreation() {
        jdbc.update("DELETE FROM ad_rate_cards");
        try {
            assertEquals("AD_RATE_UNAVAILABLE", code(() -> ads.create(advertiser,
                    campaign("CPM", 10_000, null, null, List.of()))));

            rate(gb, "CPM", 1000, "GBP");
            jdbc.update("UPDATE profiles SET current_country_id=NULL WHERE id=?", advertiser);
            assertEquals("AD_PRICING_COUNTRY_REQUIRED", code(() -> ads.create(advertiser,
                    campaign("CPM", 10_000, null, null, List.of()))));
        } finally {
            jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", gb, advertiser);
            jdbc.update("INSERT INTO ad_rate_cards(country_id,charge_model,rate_minor,currency_code) VALUES"
                    + " (NULL,'FLAT',1000,'USD'),(NULL,'CPM',500,'USD'),(NULL,'CPC',50,'USD')"
                    + " ON CONFLICT DO NOTHING");
        }
    }

    @Test
    void rateCardAdminCrudIsValidatedAndAudited() {
        var input = new com.diasporum.backend.ads.internal.domain.AdModels.RateCardInput(gb, "CPM", 1500L, "GBP");
        var created = rateCards.create(admin, input);
        assertEquals("GBP", created.currencyCode());
        assertEquals("United Kingdom", created.countryName());
        // One row per market+model; the market's rows share one currency.
        assertEquals("AD_RATE_DUPLICATE", code(() -> rateCards.create(admin, input)));
        assertEquals("AD_RATE_CURRENCY_MISMATCH", code(() -> rateCards.create(admin,
                new com.diasporum.backend.ads.internal.domain.AdModels.RateCardInput(gb, "CPC", 25L, "USD"))));
        assertEquals("AD_RATE_MODEL_INVALID", code(() -> rateCards.create(admin,
                new com.diasporum.backend.ads.internal.domain.AdModels.RateCardInput(gb, "CPA", 25L, "GBP"))));
        assertEquals("PLATFORM_ADMIN_REQUIRED", code(() -> rateCards.create(advertiser, input)));

        var updated = rateCards.update(admin, created.id(),
                new com.diasporum.backend.ads.internal.domain.AdModels.RateCardUpdate(1600L, null));
        assertEquals(1600L, updated.rateMinor());
        assertTrue(updated.active());
        var deactivated = rateCards.update(admin, created.id(),
                new com.diasporum.backend.ads.internal.domain.AdModels.RateCardUpdate(null, false));
        assertFalse(deactivated.active());
        // Inactive rows are invisible to resolution: the global default prices new campaigns.
        UUID id = ads.create(advertiser, campaign("CPM", 10_000, null, null,
                List.of(include("COMMUNITY", etGb)))).id();
        assertEquals("USD", ads.get(advertiser, id).currencyCode());

        rateCards.delete(admin, created.id());
        assertEquals("AD_RATE_CARD_NOT_FOUND", code(() -> rateCards.delete(admin, created.id())));
        // Scoped to this card — other tests exercise the HTTP route and audit their own rows.
        assertEquals(4, jdbc.queryForObject(
                "SELECT count(*) FROM audit_logs WHERE action_key LIKE 'AD_RATE_CARD%' AND target_id=?",
                Integer.class, created.id()));
    }

    @Test
    void pricingOfferAndRateCardHttpRoutes() throws Exception {
        rate(gb, "CPM", 1500, "GBP");
        // The advertiser's offer: the GB row wins for CPM; global defaults fill FLAT and CPC.
        mvc.perform(get("/api/v1/ads/pricing").with(asUser(advertiser))).andExpect(status().isOk())
                .andExpect(jsonPath("$.countryName").value("United Kingdom"))
                .andExpect(jsonPath("$.rates.length()").value(3))
                .andExpect(jsonPath("$.rates[?(@.chargeModel=='CPM')].rateMinor").value(org.hamcrest.Matchers
                        .contains(1500)))
                .andExpect(jsonPath("$.rates[?(@.chargeModel=='CPM')].currencyCode").value(org.hamcrest.Matchers
                        .contains("GBP")))
                .andExpect(jsonPath("$.rates[?(@.chargeModel=='FLAT')].currencyCode").value(org.hamcrest.Matchers
                        .contains("USD")));

        mvc.perform(get("/api/v1/admin/ads/rate-cards").with(asUser(admin))).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(4));
        mvc.perform(get("/api/v1/admin/ads/rate-cards").with(asUser(advertiser)))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/ads/rate-cards").with(asUser(admin))
                        .contentType("application/json")
                        .content("{\"countryId\":\"" + gb + "\",\"chargeModel\":\"CPC\",\"rateMinor\":25,"
                                + "\"currencyCode\":\"GBP\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.chargeModel").value("CPC"));
    }

    // ------------------------------------------------------------------ ad network fill

    private int networkSlots(UUID viewer, UUID communityId, String placement, int limit) {
        jdbc.update("UPDATE ad_serves SET served_at=served_at - interval '31 minutes'");
        return delivery.serve(viewer, placement, communityId, limit).networkSlots();
    }

    @Test
    void networkAdsFillOnlyWhatMembersAdsLeaveAndOnlyOnceSwitchedOn() {
        assertEquals(0, networkSlots(viewerEtGb, etGb, "FEED_NATIVE", 3), "off by default");
        assertFalse(networkFill.setting(admin).enabled());
        int audited = fillAudits();

        assertTrue(networkFill.set(admin, true).enabled());
        assertEquals(3, networkSlots(viewerEtGb, etGb, "FEED_NATIVE", 3), "no members' ads: all slots");

        live(campaign("CPM", 100_000, null, null, List.of(include("COMMUNITY", etGb))),
                dedicated("Members first"), 50_000);
        AdDeliveryService.Serve serve = delivery.serve(viewerEtGb, "FEED_NATIVE", etGb, 3);
        assertEquals(1, serve.items().size());
        assertEquals(2, serve.networkSlots(), "the member's ad keeps its slot");
        assertEquals(0, networkSlots(viewerEtGb, etGb, "FEED_NATIVE", 1), "nothing left over");

        assertEquals(0, networkSlots(viewerEtGb, etGb, "MARKETPLACE_NATIVE", 3), "feed only");
        assertEquals(0, networkSlots(viewerEtUs, erGb, "FEED_NATIVE", 3), "not for a community the viewer can't see");

        networkFill.set(admin, false);
        assertEquals(0, networkSlots(viewerEtGb, etGb, "FEED_NATIVE", 3), "off again for everyone");
        assertEquals(audited + 2, fillAudits(), "each change is audited");
    }

    private int fillAudits() {
        return jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action_key='ADS_NETWORK_FILL_UPDATED'",
                Integer.class);
    }

    @Test
    void networkAdsSkipSubscribersAndHonourCountryAndCommunitySwitches() {
        networkFill.set(admin, true);
        UUID premium = member("ads-premium-viewer", et, gb, etGb);
        jdbc.update("DELETE FROM billing_subscriptions WHERE user_id=?", premium);
        assertEquals(3, networkSlots(premium, etGb, "FEED_NATIVE", 3));
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,user_id,status,current_period_start,current_period_end)"
                + " SELECT id,?,'ACTIVE',now(),now() + interval '30 days' FROM billing_plans WHERE plan_key='SILVER'",
                premium);
        assertEquals(0, networkSlots(premium, etGb, "FEED_NATIVE", 3), "subscribers never see network ads");

        // A country row overrides the global one, and a community row overrides both.
        jdbc.update("INSERT INTO feature_flags(flag_key,country_id,is_enabled) VALUES('ADS_NETWORK_FILL',?,false)", gb);
        assertEquals(0, networkSlots(viewerEtGb, etGb, "FEED_NATIVE", 3));
        assertEquals(3, networkSlots(viewerEtUs, etUs, "FEED_NATIVE", 3));
        jdbc.update("INSERT INTO feature_flags(flag_key,community_id,is_enabled) VALUES('ADS_NETWORK_FILL',?,true)", etGb);
        assertEquals(3, networkSlots(viewerEtGb, etGb, "FEED_NATIVE", 3));
        assertEquals(0, networkSlots(viewerErGb, erGb, "FEED_NATIVE", 3));
    }

    @Test
    void theServeEndpointAddsNetworkFillOnlyWhenThereIsAny() throws Exception {
        mvc.perform(get("/api/v1/ads/serve").param("placement", "FEED_NATIVE").param("communityId", etGb.toString())
                        .param("limit", "3").with(asUser(viewerEtGb)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isArray())
                .andExpect(jsonPath("$.networkFill").doesNotExist());

        mvc.perform(put("/api/v1/admin/ads/network-fill").contentType("application/json")
                        .content("{\"enabled\":true}").with(asUser(stranger)))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/v1/admin/ads/network-fill").contentType("application/json")
                        .content("{\"enabled\":true}").with(asUser(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(true));
        mvc.perform(get("/api/v1/admin/ads/network-fill").with(asUser(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(true));

        mvc.perform(get("/api/v1/ads/serve").param("placement", "FEED_NATIVE").param("communityId", etGb.toString())
                        .param("limit", "3").with(asUser(viewerEtGb)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.networkFill.provider").value("ADMOB"))
                .andExpect(jsonPath("$.networkFill.slots").value(3));
    }
}
