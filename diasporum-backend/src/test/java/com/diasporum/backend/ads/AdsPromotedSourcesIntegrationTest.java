package com.diasporum.backend.ads;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.ads.internal.application.AdBoostService;
import com.diasporum.backend.ads.internal.application.AdCampaignService;
import com.diasporum.backend.ads.internal.application.AdDeliveryService;
import com.diasporum.backend.ads.internal.application.AdReviewService;
import com.diasporum.backend.ads.internal.domain.AdModels.AssetInput;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeView;
import com.diasporum.backend.ads.internal.domain.AdModels.SourceInput;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.media.internal.infrastructure.integration.storage.StorageClient;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Promoted content beyond listings (V49): events, shop products, service providers and
 * spare-bag posts — ownership, per-type live/country visibility, the source cover/logo
 * fallback for creatives without images, and signed asset URLs on advertiser views.
 * V50 adds boosted feed posts: country/community-scoped visibility + post images.
 */
@SpringBootTest(properties = {"diasporum.ads.moderation-mode=MANUAL",
        "diasporum.ads.funding-mode=MANUAL"})
@Testcontainers
class AdsPromotedSourcesIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @TestConfiguration
    static class FakeStorage {
        @Bean
        @Primary
        StorageClient storageClient() {
            return new StorageClient() {
                public String presignPut(String key, String contentType, java.time.Duration ttl) {
                    return "https://r2.test/put/" + key;
                }

                public String presignGet(String key, java.time.Duration ttl) {
                    return "https://r2.test/get/" + key;
                }

                public java.util.Optional<StorageClient.ObjectMeta> head(String key) {
                    return java.util.Optional.of(new StorageClient.ObjectMeta(1024, "image/png"));
                }

                public java.util.Optional<byte[]> get(String key) {
                    return java.util.Optional.empty();
                }

                public void put(String key, byte[] data, String contentType) {
                }

                public void delete(String key) {
                }
            };
        }
    }

    @Autowired AdCampaignService ads;
    @Autowired AdReviewService review;
    @Autowired AdBoostService boosts;
    @Autowired com.diasporum.backend.feed.FeedApi feed;
    @Autowired com.diasporum.backend.billing.BillingApi billing;
    @Autowired AdDeliveryService delivery;
    @Autowired CommunityService communities;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate tx;

    private UUID et, gb, us, ng, etGb, etUs, ngGb;
    private UUID advertiser, admin, stranger, viewerEtGb, viewerEtUs, viewerNgGb;

    @BeforeEach
    void setup() {
        tx.executeWithoutResult(s -> {
            jdbc.execute("SET LOCAL session_replication_role = replica");
            for (String table : new String[] {"ad_viewer_counters", "ad_campaign_metrics",
                    "ad_campaign_budget_ledger", "ad_campaign_status_history", "ad_creative_sources",
                    "ad_creative_assets", "ad_creatives", "ad_campaign_targets", "ad_campaign_placements",
                    "ad_campaigns", "feed_post_media", "feed_posts", "event_media", "events",
                    "product_market_availability", "product_media",
                    "products", "shop_media", "shops", "marketplace_sellers", "service_provider_media",
                    "service_providers", "spare_bag_sender_request_media", "spare_bag_sender_requests",
                    "spare_bag_traveller_journeys", "spare_bag_traveller_profiles", "media_objects",
                    "global_user_roles", "billing_usage_records", "billing_subscriptions", "billing_entitlement_grants",
                    "community_memberships", "communities"}) {
                jdbc.update("DELETE FROM " + table);
            }
        });
        et = country("Ethiopia", "ET", "ETH");
        gb = country("United Kingdom", "GB", "GBR");
        us = country("United States", "US", "USA");
        ng = country("Nigeria", "NG", "NGA");
        etGb = community("Ethiopians in the UK", "src-et-gb", et, gb);
        etUs = community("Ethiopians in the US", "src-et-us", et, us);
        ngGb = community("Nigerians in the UK", "src-ng-gb", ng, gb);
        advertiser = member("src-advertiser", et, gb, etGb);
        stranger = member("src-stranger", et, gb, etGb);
        viewerEtGb = member("src-viewer-et-gb", et, gb, etGb);
        viewerEtUs = member("src-viewer-et-us", et, us, etUs);
        viewerNgGb = member("src-viewer-ng-gb", ng, gb, ngGb);
        admin = IdentityTestSupport.provision(ctx, ISSUER, "src-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                admin);
        jdbc.update("INSERT INTO billing_entitlement_grants(feature_id,user_id,source_type,quantity_granted)"
                + " SELECT id,?,'ADMIN_GRANT',20 FROM billing_features WHERE feature_key='AD_CAMPAIGN_CREATE'",
                advertiser);
    }

    // ------------------------------------------------------------------ tests

    @Test
    void eventMustBeOwnedLiveAndCountryVisibleAndBorrowsItsCoverImage() {
        UUID own = event(advertiser, "COUNTRY", null);
        UUID cover = media(advertiser, "EVENT", "events/cover");
        jdbc.update("INSERT INTO event_media(event_id,media_id,sort_order,is_cover) VALUES(?,?,0,true)", own, cover);
        UUID foreign = event(stranger, "COUNTRY", null);

        UUID rejected = ads.create(advertiser, campaign()).id();
        assertEquals("AD_SOURCE_NOT_OWNED", code(() -> ads.addCreative(advertiser, rejected,
                promoted("EVENT", foreign))));

        live(promoted("EVENT", own));
        AdsApi.AdSlot slot = only(serve(viewerEtGb, etGb));
        assertEquals("EVENT", slot.sourceType());
        assertEquals(own, slot.sourceId());
        AdsApi.AdAsset image = slot.assets().stream().filter(a -> "PRIMARY_IMAGE".equals(a.role()))
                .findFirst().orElseThrow();
        assertEquals(cover, image.mediaId());
        assertEquals("https://r2.test/get/events/cover", image.url());
        assertTrue(serve(viewerEtUs, etUs).isEmpty(), "a GB event is not shown to viewers living in the US");

        jdbc.update("UPDATE events SET cancelled_at=now() WHERE id=?", own);
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "cancelled events stop serving");
    }

    @Test
    void communityOnlyEventIsNotPromotable() {
        UUID communityEvent = event(advertiser, "COMMUNITY", etGb);
        UUID id = ads.create(advertiser, campaign()).id();
        ads.addCreative(advertiser, id, promoted("EVENT", communityEvent));
        assertEquals("AD_SOURCE_NOT_PROMOTABLE", code(() -> ads.submit(advertiser, id)));
    }

    @Test
    void shopProductServesOnlyWhereItIsOnSaleWithProductImageAndShopLogo() {
        UUID shop = shop(advertiser);
        UUID product = product(shop);
        UUID image = media(advertiser, "SHOP", "products/photo");
        UUID logo = media(advertiser, "SHOP", "shops/logo");
        jdbc.update("INSERT INTO product_media(product_id,media_id,media_role,display_order) VALUES(?,?,'IMAGE',0)",
                product, image);
        jdbc.update("INSERT INTO shop_media(shop_id,media_id,media_role,display_order) VALUES(?,?,'LOGO',0)",
                shop, logo);

        live(promoted("SHOP_PRODUCT", product));
        AdsApi.AdSlot slot = only(serve(viewerEtGb, etGb));
        assertEquals("SHOP_PRODUCT", slot.sourceType());
        Map<String, String> urls = slot.assets().stream()
                .collect(Collectors.toMap(AdsApi.AdAsset::role, AdsApi.AdAsset::url));
        assertEquals("https://r2.test/get/products/photo", urls.get("PRIMARY_IMAGE"));
        assertEquals("https://r2.test/get/shops/logo", urls.get("LOGO"));

        assertTrue(serve(viewerEtUs, etUs).isEmpty(), "not on sale in the US");
        jdbc.update("INSERT INTO marketplace_country_settings(country_id) VALUES(?) ON CONFLICT DO NOTHING", us);
        jdbc.update("INSERT INTO product_market_availability(product_id,country_id) VALUES(?,?)", product, us);
        assertEquals(1, serve(viewerEtUs, etUs).size());

        jdbc.update("UPDATE shops SET status='PAUSED' WHERE id=?", shop);
        assertTrue(serve(viewerEtGb, etGb).isEmpty(), "a paused shop's products stop serving");
    }

    @Test
    void feedPostBoostReachesItsTargetsAndBorrowsPostImage() {
        UUID communityPost = feedPost(advertiser, "COMMUNITY", etGb);
        UUID photo = media(advertiser, "FEED_IMAGE", "posts/photo");
        jdbc.update("INSERT INTO feed_post_media(post_id,media_id,sort_order) VALUES(?,?,0)",
                communityPost, photo);
        UUID countryPost = feedPost(advertiser, "COUNTRY", etGb);

        // Both target the whole UK, so the Nigerian community is included.
        live(gbCampaign(), promoted("FEED_POST", communityPost));
        live(gbCampaign(), promoted("FEED_POST", countryPost));
        assertEquals(Set.of(communityPost, countryPost), sourceIds(serve(viewerEtGb, etGb)));
        // The advertiser picked the audience, so a community post travels too.
        assertEquals(Set.of(communityPost, countryPost), sourceIds(serve(viewerNgGb, ngGb)));
        assertTrue(serve(viewerEtUs, etUs).isEmpty(), "nobody outside the targeted country");

        AdsApi.AdSlot slot = serve(viewerEtGb, etGb).stream()
                .filter(s -> communityPost.equals(s.sourceId())).findFirst().orElseThrow();
        assertEquals("FEED_POST", slot.sourceType());
        assertEquals("https://r2.test/get/posts/photo", slot.assets().stream()
                .filter(a -> "PRIMARY_IMAGE".equals(a.role())).findFirst().orElseThrow().url());

        jdbc.update("UPDATE feed_posts SET deleted_at=now() WHERE id=?", communityPost);
        assertEquals(Set.of(countryPost), sourceIds(serve(viewerEtGb, etGb)),
                "deleted posts stop serving");
    }

    @Test
    void feedPostMustBeAuthoredByTheAdvertiserAndPublished() {
        assertEquals("AD_SOURCE_NOT_OWNED", code(() -> ads.addCreative(advertiser,
                ads.create(advertiser, campaign()).id(), promoted("FEED_POST",
                        feedPost(stranger, "COMMUNITY", etGb)))));

        UUID draft = feedPost(advertiser, "COMMUNITY", etGb);
        jdbc.update("UPDATE feed_posts SET status='DRAFT' WHERE id=?", draft);
        UUID id = ads.create(advertiser, campaign()).id();
        ads.addCreative(advertiser, id, promoted("FEED_POST", draft));
        assertEquals("AD_SOURCE_NOT_PROMOTABLE", code(() -> ads.submit(advertiser, id)));
    }

    @Test
    void unsupportedSourceTypesAreRejected() {
        UUID id = ads.create(advertiser, campaign()).id();
        assertEquals("AD_SOURCE_TYPE_NOT_SUPPORTED",
                code(() -> ads.addCreative(advertiser, id, promoted("BLOG_POST", UUID.randomUUID()))));
    }

    @Test
    void advertiserAndReviewViewsCarrySignedAssetUrls() {
        UUID image = media(advertiser, "AD_CREATIVE", "ads/hero");
        UUID id = ads.create(advertiser, campaign()).id();
        CreativeView created = ads.addCreative(advertiser, id, new CreativeInput("Hero", "DEDICATED", "NATIVE_CARD",
                "Headline", "Body", null, "LEARN_MORE", "https://example.test", "en", Map.of(),
                List.of(new AssetInput(image, "PRIMARY_IMAGE")), null));
        assertEquals("https://r2.test/get/ads/hero", created.assets().get(0).url());
        assertEquals("https://r2.test/get/ads/hero",
                ads.get(advertiser, id).creatives().get(0).assets().get(0).url());
        ads.submit(advertiser, id);
        assertNotNull(review.campaign(admin, id).creatives().get(0).assets().get(0).url());
    }

    // ------------------------------------------------------------------ boosts

    @Test
    void freeBoostRunsForItsFullLengthWithoutPaymentAndOpensThePostToItsAudience() {
        UUID post = feedPost(advertiser, "COMMUNITY", etGb);
        assertEquals("PREMIUM_REQUIRED", code(() -> boosts.boost(advertiser, free(post, "ORIGIN"))));
        premium(advertiser);

        var options = boosts.options(advertiser, post);
        assertEquals(List.of("COMMUNITY", "ORIGIN", "COUNTRY"),
                options.audiences().stream().map(a -> a.key()).toList());
        assertEquals(List.of(1L, 2L, 2L), options.audiences().stream().map(a -> a.communities()).toList());
        assertTrue(options.free().included());
        assertEquals(1L, options.free().remaining());

        var campaign = boosts.boost(advertiser, free(post, "ORIGIN"));
        assertEquals("PENDING_REVIEW", campaign.status());
        assertEquals(0L, boosts.options(advertiser, post).free().remaining());
        assertEquals(campaign.id(), boosts.options(advertiser, post).runningCampaignId());
        assertEquals("AD_BOOST_ALREADY_OPEN", code(() -> boosts.boost(advertiser, free(post, "ORIGIN"))));
        assertFalse(feed.canView(viewerEtUs, post), "not opened before it is approved");

        // A slow review must not eat into the promised days.
        jdbc.update("UPDATE ad_campaigns SET starts_at=now()-interval '5 days',ends_at=now()-interval '2 days'"
                + " WHERE id=?", campaign.id());
        var live = review.approve(admin, campaign.id());
        assertEquals("ACTIVE", live.status());
        assertEquals(live.budgetLimitMinor(), live.fundedMinor());
        long hours = ChronoUnit.HOURS.between(Instant.now(), live.endsAt());
        assertTrue(hours >= 71 && hours <= 72, "three days from approval, was " + hours + "h");

        assertEquals(Set.of(post), sourceIds(serve(viewerEtUs, etUs)));
        assertTrue(serve(viewerNgGb, ngGb).isEmpty());
        assertTrue(feed.canView(viewerEtUs, post), "people shown the boost can open the post");
        assertFalse(feed.canView(viewerNgGb, post), "others still cannot");

        UUID other = feedPost(advertiser, "COMMUNITY", etGb);
        assertEquals("ENTITLEMENT_QUOTA_EXCEEDED", code(() -> boosts.boost(advertiser, free(other, "COMMUNITY"))));
        assertTrue(ads.list(advertiser, null).size() == 1, "a refused boost leaves nothing behind");
        assertEquals("AD_CAMPAIGN_NOT_EDITABLE", code(() -> ads.addCreative(advertiser, campaign.id(),
                promoted("FEED_POST", other))));
    }

    @Test
    void aFreeBoostThatNeverRanIsGivenBack() {
        premium(advertiser);
        UUID post = feedPost(advertiser, "COMMUNITY", etGb);

        UUID rejected = boosts.boost(advertiser, free(post, "COMMUNITY")).id();
        review.reject(admin, rejected, "Photo shows a price list");
        assertEquals(1L, boosts.options(advertiser, post).free().remaining());
        assertEquals("AD_CAMPAIGN_INVALID_TRANSITION", code(() -> ads.submit(advertiser, rejected)));

        UUID withdrawn = boosts.boost(advertiser, free(post, "COMMUNITY")).id();
        assertEquals("CANCELLED", ads.withdraw(advertiser, withdrawn).status());
        assertEquals(1L, boosts.options(advertiser, post).free().remaining());

        UUID approved = boosts.boost(advertiser, free(post, "COMMUNITY")).id();
        review.approve(admin, approved);
        assertEquals(0, ads.cancel(advertiser, approved).fundedMinor(), "no refundable money is left behind");
        assertEquals(1L, boosts.options(advertiser, post).free().remaining());

        UUID shown = boosts.boost(advertiser, free(post, "COMMUNITY")).id();
        review.approve(admin, shown);
        jdbc.update("UPDATE ad_campaigns SET total_impressions=1 WHERE id=?", shown);
        ads.cancel(advertiser, shown);
        assertEquals(0L, boosts.options(advertiser, post).free().remaining(), "a boost people saw is used");
    }

    @Test
    void paidBoostIsAimedByAudienceAndWaitsForPayment() {
        UUID post = feedPost(advertiser, "COMMUNITY", etGb);
        assertTrue(boosts.options(advertiser, post).paidAvailable());
        assertEquals("AD_BUDGET_REQUIRED",
                code(() -> boosts.boost(advertiser, new BoostInput(post, "COUNTRY", false, null, 7))));
        assertEquals("AD_SCHEDULE_INVALID",
                code(() -> boosts.boost(advertiser, new BoostInput(post, "COUNTRY", false, 1000L, 90))));
        assertEquals("AD_SOURCE_NOT_OWNED",
                code(() -> boosts.boost(stranger, new BoostInput(post, "COUNTRY", false, 1000L, 7))));

        var campaign = boosts.boost(advertiser, new BoostInput(post, "COUNTRY", false, 1000L, 7));
        assertEquals("DESTINATION_COUNTRY", campaign.targets().get(0).dimension());
        assertEquals(gb, campaign.targets().get(0).countryId());
        assertEquals("PENDING_PAYMENT", review.approve(admin, campaign.id()).status());
        review.deposit(admin, campaign.id(), 1000, "BANK-REF", "dep-" + campaign.id());
        assertEquals(Set.of(post), sourceIds(serve(viewerNgGb, ngGb)));
        assertFalse(boosts.options(viewerEtGb, feedPost(viewerEtGb, "COMMUNITY", etGb)).paidAvailable());
    }

    @Test
    void businessAdCreditPaysForViewsAndReturnsWhenUnused() {
        UUID business = UUID.randomUUID();
        jdbc.update("INSERT INTO business_accounts(id,created_by_user_id,account_name) VALUES(?,?,'Habesha Foods')",
                business, advertiser);
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,accepted_at)"
                + " VALUES(?,?,'OWNER',now()) ON CONFLICT DO NOTHING", business, advertiser);
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,business_account_id,status,current_period_start,"
                + "current_period_end) SELECT id,?,'ACTIVE',now(),now()+interval '30 days' FROM billing_plans"
                + " WHERE plan_key='BUSINESS_SILVER'", business);
        UUID image = media(advertiser, "AD_CREATIVE", "ads/shop");
        var input = campaign();
        var businessCampaign = new CampaignInput(business, input.name(), null, null, null, "PREPAID_BUDGET", "CPM",
                null, null, null, 100_000_000L, null, input.startsAt(), input.endsAt(), "UTC", null, null,
                input.placements(), input.targets());
        UUID id = ads.create(advertiser, businessCampaign).id();
        ads.addCreative(advertiser, id, new CreativeInput("Hero", "DEDICATED", "NATIVE_CARD", "Fresh injera", null,
                null, null, null, null, Map.of(), List.of(new AssetInput(image, "PRIMARY_IMAGE")), null));
        ads.submit(advertiser, id);

        var live = review.approve(admin, id);
        assertEquals("ACTIVE", live.status());
        assertEquals(5000 * live.bidAmountMinor() / 1000, live.fundedMinor(), "5,000 views at the rate card price");
        assertFalse(billing.preview(null, business, "BUSINESS_AD_CREDIT", "AD_CAMPAIGN", id, 1).allowed());

        assertEquals(0, ads.cancel(advertiser, id).fundedMinor());
        assertTrue(billing.preview(null, business, "BUSINESS_AD_CREDIT", "AD_CAMPAIGN", id, 5000).allowed());
    }

    private static BoostInput free(UUID post, String audience) {
        return new BoostInput(post, audience, true, null, null);
    }

    private void premium(UUID user) {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,user_id,status,current_period_start,"
                + "current_period_end) SELECT id,?,'ACTIVE',now(),now()+interval '30 days' FROM billing_plans"
                + " WHERE plan_key='SILVER'", user);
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

    private UUID media(UUID owner, String purpose, String key) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,mime_type,status,"
                + "size_bytes) VALUES(?,?,'test',?,?,'image/png','READY',10)", id, owner, key, purpose);
        return id;
    }

    private UUID feedPost(UUID author, String scope, UUID communityId) {
        // ON CONFLICT DO NOTHING returns no row on reuse, so read it as a list.
        UUID category = jdbc.queryForList("INSERT INTO country_categories(country_id,name,slug)"
                + " VALUES(?,?,?) ON CONFLICT DO NOTHING RETURNING id", UUID.class, gb, "General",
                "src-general-" + gb).stream().findFirst().orElseGet(() -> jdbc.queryForObject(
                "SELECT id FROM country_categories WHERE country_id=? LIMIT 1", UUID.class, gb));
        // Posts require a category that is active for the FEED module.
        jdbc.update("INSERT INTO country_category_modules(category_id,module_key) VALUES(?,'FEED')"
                + " ON CONFLICT DO NOTHING", category);
        return jdbc.queryForObject("INSERT INTO feed_posts(country_id,community_id,visibility_scope,"
                + "author_id,category_id,body,status,published_at) VALUES(?,?,?::visibility_scope,?,?,"
                + "'Boost this post','PUBLISHED',now()) RETURNING id", UUID.class,
                gb, communityId, scope, author, category);
    }

    private UUID event(UUID owner, String scope, UUID communityId) {
        return jdbc.queryForObject("INSERT INTO events(country_id,community_id,visibility_scope,organizer_id,"
                + "event_category_id,title,description,event_mode,starts_at,timezone,location_name,status,"
                + "owner_user_id,published_at) SELECT ?,?,?::visibility_scope,?,c.id,'Coffee ceremony','Join us',"
                + "'IN_PERSON',now()+interval '3 days','Europe/London','Community hall','PUBLISHED',?,now()"
                + " FROM event_categories c WHERE c.category_key='OTHER' AND c.country_id IS NULL RETURNING id",
                UUID.class, gb, communityId, scope, owner, owner);
    }

    private UUID shop(UUID owner) {
        jdbc.update("INSERT INTO marketplace_country_settings(country_id) VALUES(?) ON CONFLICT DO NOTHING", gb);
        UUID seller = jdbc.queryForObject("INSERT INTO marketplace_sellers(seller_type,owner_user_id,legal_country_id,"
                + "legal_name,display_name,status) VALUES('INDIVIDUAL',?,?,'Abel','Abel','ACTIVE') RETURNING id",
                UUID.class, owner, gb);
        return jdbc.queryForObject("INSERT INTO shops(seller_id,primary_market_country_id,name,slug,status,"
                + "published_at) VALUES(?,?,'Habesha Goods',?,'ACTIVE',now()) RETURNING id", UUID.class, seller, gb,
                "habesha-" + UUID.randomUUID().toString().substring(0, 8));
    }

    private UUID product(UUID shop) {
        UUID category = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", category,
                "ads-" + category.toString().substring(0, 8));
        UUID product = jdbc.queryForObject("INSERT INTO products(shop_id,category_id,name,slug,status,published_at)"
                + " VALUES(?,?,'Coffee pot','coffee-pot','PUBLISHED',now()) RETURNING id", UUID.class, shop, category);
        jdbc.update("INSERT INTO product_market_availability(product_id,country_id) VALUES(?,?)", product, gb);
        return product;
    }

    /** Targets everyone of Ethiopian origin, so country visibility is what decides serving. */
    private CampaignInput campaign() {
        return campaign(new TargetInput("ORIGIN_COUNTRY", "INCLUDE", et));
    }

    /** Targets the whole UK — used when the viewer's community must vary. */
    private CampaignInput gbCampaign() {
        return campaign(new TargetInput("DESTINATION_COUNTRY", "INCLUDE", gb));
    }

    private CampaignInput campaign(TargetInput target) {
        return new CampaignInput(null, "Campaign " + UUID.randomUUID(), null, null, null, "PREPAID_BUDGET", "CPM",
                1000L, "GBP", null, 100_000L, null, Instant.now().minus(1, ChronoUnit.HOURS),
                Instant.now().plus(7, ChronoUnit.DAYS), "Europe/London", null, null, List.of("FEED_NATIVE"),
                List.of(target));
    }

    private static CreativeInput promoted(String type, UUID sourceId) {
        return new CreativeInput("Promoted", "PROMOTED_CONTENT", "NATIVE_CARD", null, null, null, null, null, null,
                Map.of(), List.of(), new SourceInput(type, sourceId));
    }

    private UUID live(CreativeInput creative) {
        return live(campaign(), creative);
    }

    private UUID live(CampaignInput input, CreativeInput creative) {
        UUID id = ads.create(advertiser, input).id();
        ads.addCreative(advertiser, id, creative);
        assertEquals("PENDING_REVIEW", ads.submit(advertiser, id).status());
        review.approve(admin, id);
        review.deposit(admin, id, 50_000, "BANK-REF", "dep-" + id);
        return id;
    }

    /** Lets the 30-minute cooldown pass first, so callers test eligibility only. */
    private List<AdsApi.AdSlot> serve(UUID viewer, UUID communityId) {
        jdbc.update("UPDATE ad_serves SET served_at=served_at - interval '31 minutes'");
        return delivery.eligibleAds(viewer, "FEED_NATIVE", communityId, 5);
    }

    private static AdsApi.AdSlot only(List<AdsApi.AdSlot> slots) {
        assertEquals(1, slots.size());
        return slots.get(0);
    }

    private static Set<String> sourceTypes(List<AdsApi.AdSlot> slots) {
        return slots.stream().map(AdsApi.AdSlot::sourceType).collect(Collectors.toSet());
    }

    private static Set<UUID> sourceIds(List<AdsApi.AdSlot> slots) {
        return slots.stream().map(AdsApi.AdSlot::sourceId).collect(Collectors.toSet());
    }

    private static String code(Runnable call) {
        return assertThrows(ResponseStatusException.class, call::run).getReason();
    }
}
