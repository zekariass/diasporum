package com.diasporum.backend.ads.internal.infrastructure.persistence;

import com.diasporum.backend.ads.internal.domain.AdModels.AssetInput;
import com.diasporum.backend.ads.internal.domain.AdModels.AssetView;
import com.diasporum.backend.ads.internal.domain.AdModels.CallToActionView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignRow;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeRow;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeView;
import com.diasporum.backend.ads.internal.domain.AdModels.LedgerEntryView;
import com.diasporum.backend.ads.internal.domain.AdModels.MetricRow;
import com.diasporum.backend.ads.internal.domain.AdModels.PlacementView;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardRow;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardView;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetView;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/** JDBC persistence for the ads module. Eligibility rules live in SQL (see V48 functions). */
@Repository
public class AdsRepository {

    /** Owner predicate for tables with owner_user_id / business_account_id. Params: user, business. */
    private static final String OWNED_BY = " AND (owner_user_id=? OR business_account_id=?)";

    /**
     * Per promotable source type: the advertiser-owned source's country and community
     * (params: id, user, business). SQL is fixed, never user input. Nulls mean the
     * source is not scoped to that dimension; feed posts carry both because their
     * visibility_scope decides which one applies.
     */
    private static final Map<String, String> OWNED_SOURCE_SQL = Map.ofEntries(
            Map.entry("BUSINESS_PROFILE", "SELECT country_id,NULL::uuid FROM business_listings WHERE id=?" + OWNED_BY),
            Map.entry("EVENT", "SELECT country_id,NULL::uuid FROM events WHERE id=?" + OWNED_BY),
            // A product is sold per market: prefer the shop's primary market, else any enabled one.
            Map.entry("SHOP_PRODUCT", "SELECT COALESCE((SELECT pma.country_id FROM product_market_availability pma"
                    + " WHERE pma.product_id=p.id AND pma.availability_status='ENABLED'"
                    + " AND pma.effective_from<=now() AND (pma.effective_until IS NULL OR pma.effective_until>now())"
                    + " ORDER BY (pma.country_id=s.primary_market_country_id) DESC, pma.created_at LIMIT 1),"
                    + " s.primary_market_country_id),NULL::uuid FROM products p JOIN shops s ON s.id=p.shop_id"
                    + " JOIN marketplace_sellers ms ON ms.id=s.seller_id WHERE p.id=?"
                    + " AND (ms.owner_user_id=? OR ms.business_account_id=?)"),
            // Feed posts belong to a person only; a business campaign can never own one.
            // (Retired marketplace listings are no longer promotable — owner decision Q1.)
            Map.entry("FEED_POST", "SELECT country_id,community_id FROM feed_posts WHERE id=?"
                    + " AND author_id=? AND ?::uuid IS NULL"));

    /** Source types an ad creative may promote (PROMOTED_CONTENT). */
    public static final java.util.Set<String> PROMOTABLE_SOURCE_TYPES = OWNED_SOURCE_SQL.keySet();

    private static final String READY_MEDIA = " JOIN media_objects o ON o.id=m.media_id AND o.status::text='READY'";

    /**
     * Per source type: the source's cover image and logo (params: id per placeholder), used when a
     * promoted creative carries no image or logo of its own. Fixed SQL, never user input.
     */
    private static final Map<String, String> SOURCE_MEDIA_SQL = Map.of(
            "BUSINESS_PROFILE", "SELECT (SELECT m.media_id FROM business_media m" + READY_MEDIA
                    + " WHERE m.business_id=? AND NOT m.is_logo ORDER BY m.is_cover DESC,m.sort_order LIMIT 1),"
                    + "(SELECT m.media_id FROM business_media m" + READY_MEDIA
                    + " WHERE m.business_id=? AND m.is_logo LIMIT 1)",
            "EVENT", "SELECT (SELECT m.media_id FROM event_media m" + READY_MEDIA
                    + " WHERE m.event_id=? ORDER BY m.is_cover DESC,m.sort_order LIMIT 1),NULL::uuid",
            "SHOP_PRODUCT", "SELECT (SELECT m.media_id FROM product_media m" + READY_MEDIA
                    + " WHERE m.product_id=? AND m.media_role='IMAGE' ORDER BY m.display_order LIMIT 1),"
                    + "(SELECT m.media_id FROM products p JOIN shop_media m ON m.shop_id=p.shop_id"
                    + " AND m.media_role='LOGO'" + READY_MEDIA + " WHERE p.id=? LIMIT 1)",
            "FEED_POST", "SELECT (SELECT m.media_id FROM feed_post_media m" + READY_MEDIA
                    + " WHERE m.post_id=? ORDER BY m.sort_order LIMIT 1),NULL::uuid");

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public AdsRepository(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public record Placement(UUID id, String code, String format) {
    }

    public record CommunityGeo(UUID id, UUID originCountryId, UUID destinationCountryId) {
    }

    public record EligibleRow(UUID campaignId, UUID creativeId, String format, String headline,
            String primaryText, String description, String ctaCode, String ctaLabel, String ctaUrl,
            Map<String, Object> attributes, String sourceType, UUID sourceId, UUID individualUserId,
            UUID businessAccountId, UUID feedPostId) {
    }

    /** Viewer context for one eligibility query. */
    public record Viewer(UUID userId, UUID currentCountryId, CommunityGeo community, List<UUID> interests) {
    }

    // ------------------------------------------------------------------ transaction context

    /** Transaction-local actor/source/reason read by the V48 status-history trigger. */
    public void context(UUID actor, String source, String reason) {
        jdbc.queryForObject("SELECT set_config('diasporum.actor_user_id', ?, true)"
                + " || set_config('diasporum.ad_change_source', ?, true)"
                + " || set_config('diasporum.ad_reason', ?, true)", String.class,
                actor == null ? "" : actor.toString(), source, reason == null ? "" : reason);
    }

    // ------------------------------------------------------------------ ad network fill

    /**
     * The ad-network fill switch for a community: its own feature_flags row, else its
     * destination country's, else the global one. No row anywhere means off.
     */
    public boolean networkFillEnabled(String flagKey, CommunityGeo community) {
        Boolean enabled = jdbc.query("SELECT is_enabled FROM feature_flags WHERE flag_key=?"
                        + " AND (community_id=? OR (community_id IS NULL AND (country_id=? OR country_id IS NULL)))"
                        + " ORDER BY CASE WHEN community_id IS NOT NULL THEN 0"
                        + " WHEN country_id IS NOT NULL THEN 1 ELSE 2 END LIMIT 1",
                rs -> rs.next() ? rs.getBoolean(1) : null,
                flagKey, community.id(), community.destinationCountryId());
        return Boolean.TRUE.equals(enabled);
    }

    public record GlobalFlag(boolean enabled, Instant updatedAt) {
    }

    public Optional<GlobalFlag> globalFlag(String flagKey) {
        return jdbc.query("SELECT is_enabled,updated_at FROM feature_flags WHERE flag_key=?"
                        + " AND country_id IS NULL AND community_id IS NULL",
                (rs, i) -> new GlobalFlag(rs.getBoolean(1), rs.getTimestamp(2).toInstant()), flagKey)
                .stream().findFirst();
    }

    public void setGlobalFlag(String flagKey, boolean enabled, UUID actor) {
        jdbc.update("INSERT INTO feature_flags(flag_key,is_enabled,updated_by) VALUES(?,?,?)"
                + " ON CONFLICT(flag_key) WHERE country_id IS NULL AND community_id IS NULL"
                + " DO UPDATE SET is_enabled=EXCLUDED.is_enabled,updated_by=EXCLUDED.updated_by,updated_at=now()",
                flagKey, enabled, actor);
    }

    // ------------------------------------------------------------------ reference data

    public List<PlacementView> placements() {
        return jdbc.query("SELECT code,name,surface,format FROM ad_placement_types WHERE is_active"
                + " ORDER BY display_order,code", (rs, i) -> new PlacementView(rs.getString(1),
                rs.getString(2), rs.getString(3), rs.getString(4)));
    }

    public Optional<Placement> placement(String code) {
        return jdbc.query("SELECT id,code,format FROM ad_placement_types WHERE code=? AND is_active",
                (rs, i) -> new Placement(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3)),
                code).stream().findFirst();
    }

    public List<CallToActionView> callToActions() {
        return jdbc.query("SELECT code,display_label FROM ad_call_to_action_types WHERE is_active"
                + " ORDER BY sort_order,code", (rs, i) -> new CallToActionView(rs.getString(1), rs.getString(2)));
    }

    public boolean exists(String sql, Object... args) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(" + sql + ")", Boolean.class, args));
    }

    public boolean currencyActive(String code) {
        return exists("SELECT 1 FROM currencies WHERE currency_code=? AND is_active", code);
    }

    public boolean ctaActive(String code) {
        return exists("SELECT 1 FROM ad_call_to_action_types WHERE code=? AND is_active", code);
    }

    public boolean targetExists(String dimension, UUID id) {
        return switch (dimension) {
            case "COMMUNITY" -> exists("SELECT 1 FROM communities WHERE id=? AND is_active", id);
            case "ORIGIN_COUNTRY", "DESTINATION_COUNTRY" -> exists("SELECT 1 FROM countries WHERE id=?", id);
            case "INTEREST" -> exists("SELECT 1 FROM interests WHERE id=? AND is_active", id);
            default -> false;
        };
    }

    public Optional<CommunityGeo> activeCommunity(UUID communityId) {
        return jdbc.query("SELECT id,origin_country_id,destination_country_id FROM communities"
                        + " WHERE id=? AND is_active",
                (rs, i) -> new CommunityGeo(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class)), communityId).stream().findFirst();
    }

    // ------------------------------------------------------------------ rate cards

    /**
     * The active rate row for one market+model in an active currency. A null
     * {@code countryId} reads the global default row (IS NOT DISTINCT FROM).
     */
    public Optional<RateCardRow> rateCard(UUID countryId, String chargeModel) {
        return jdbc.query("SELECT r.id,r.country_id,r.charge_model,r.rate_minor,r.currency_code"
                        + " FROM ad_rate_cards r JOIN currencies cu ON cu.currency_code=r.currency_code AND cu.is_active"
                        + " WHERE r.country_id IS NOT DISTINCT FROM ? AND r.charge_model=? AND r.is_active",
                (rs, i) -> new RateCardRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getLong(4), rs.getString(5)), countryId, chargeModel)
                .stream().findFirst();
    }

    /** Every rate row for the admin list, global defaults first, then by country and model. */
    public List<RateCardView> rateCards() {
        return jdbc.query("SELECT r.id,r.country_id,c.name,r.charge_model,r.rate_minor,r.currency_code,r.is_active,"
                        + "r.created_at,r.updated_at FROM ad_rate_cards r LEFT JOIN countries c ON c.id=r.country_id"
                        + " ORDER BY r.country_id NULLS FIRST,r.charge_model",
                (rs, i) -> new RateCardView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getString(4), rs.getLong(5), rs.getString(6), rs.getBoolean(7),
                        instant(rs, 8), instant(rs, 9)));
    }

    public Optional<RateCardView> rateCardView(UUID id) {
        return jdbc.query("SELECT r.id,r.country_id,c.name,r.charge_model,r.rate_minor,r.currency_code,r.is_active,"
                        + "r.created_at,r.updated_at FROM ad_rate_cards r LEFT JOIN countries c ON c.id=r.country_id"
                        + " WHERE r.id=?",
                (rs, i) -> new RateCardView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getString(4), rs.getLong(5), rs.getString(6), rs.getBoolean(7),
                        instant(rs, 8), instant(rs, 9)), id).stream().findFirst();
    }

    public UUID insertRateCard(UUID countryId, String chargeModel, long rateMinor, String currencyCode) {
        return jdbc.queryForObject("INSERT INTO ad_rate_cards(country_id,charge_model,rate_minor,currency_code)"
                + " VALUES(?,?,?,?) RETURNING id", UUID.class, countryId, chargeModel, rateMinor, currencyCode);
    }

    public void updateRateCard(UUID id, long rateMinor, boolean active) {
        jdbc.update("UPDATE ad_rate_cards SET rate_minor=?,is_active=? WHERE id=?", rateMinor, active, id);
    }

    public void deleteRateCard(UUID id) {
        jdbc.update("DELETE FROM ad_rate_cards WHERE id=?", id);
    }

    // ------------------------------------------------------------------ campaigns

    public void insertCampaign(UUID id, UUID individualUserId, UUID createdBy, CampaignInput c) {
        jdbc.update("INSERT INTO ad_campaigns(id,individual_user_id,business_account_id,created_by_user_id,"
                        + "name,description,campaign_kind,objective,pricing_model,charge_model,bid_amount_minor,"
                        + "currency_code,fixed_fee_amount_minor,budget_limit_minor,daily_budget_limit_minor,"
                        + "starts_at,ends_at,timezone,frequency_cap_count,frequency_cap_window_hours)"
                        + " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                id, individualUserId, c.businessAccountId(), createdBy, c.name(), c.description(),
                c.campaignKind(), c.objective(), c.pricingModel(), c.chargeModel(), c.bidAmountMinor(),
                c.currencyCode(), c.fixedFeeAmountMinor(), c.budgetLimitMinor(), c.dailyBudgetLimitMinor(),
                ts(c.startsAt()), ts(c.endsAt()), c.timezone(), c.frequencyCapCount(),
                c.frequencyCapWindowHours());
    }

    public void updateCampaign(UUID id, CampaignInput c) {
        jdbc.update("UPDATE ad_campaigns SET name=?,description=?,campaign_kind=?,objective=?,pricing_model=?,"
                        + "charge_model=?,bid_amount_minor=?,currency_code=?,fixed_fee_amount_minor=?,"
                        + "budget_limit_minor=?,daily_budget_limit_minor=?,starts_at=?,ends_at=?,timezone=?,"
                        + "frequency_cap_count=?,frequency_cap_window_hours=? WHERE id=?",
                c.name(), c.description(), c.campaignKind(), c.objective(), c.pricingModel(), c.chargeModel(),
                c.bidAmountMinor(), c.currencyCode(), c.fixedFeeAmountMinor(), c.budgetLimitMinor(),
                c.dailyBudgetLimitMinor(), ts(c.startsAt()), ts(c.endsAt()), c.timezone(),
                c.frequencyCapCount(), c.frequencyCapWindowHours(), id);
    }

    public void deleteCampaign(UUID id) {
        jdbc.update("DELETE FROM ad_campaigns WHERE id=?", id);
    }

    public Optional<CampaignRow> campaign(UUID id, boolean lock) {
        return jdbc.query("SELECT id,individual_user_id,business_account_id,status,pricing_model,charge_model,"
                        + "bid_amount_minor,currency_code,fixed_fee_amount_minor,budget_limit_minor,starts_at,ends_at,"
                        + "timezone,frequency_cap_count,frequency_cap_window_hours,total_impressions,total_clicks,"
                        + "billable_units,total_spend_minor,benefit_feature_key,benefit_usage_id,boost_pack_id FROM ad_campaigns WHERE id=?" + (lock ? " FOR UPDATE" : ""),
                (rs, i) -> new CampaignRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class), rs.getString(4), rs.getString(5), rs.getString(6),
                        rs.getObject(7, Long.class), rs.getString(8), rs.getObject(9, Long.class),
                        rs.getObject(10, Long.class), instant(rs, 11), instant(rs, 12), rs.getString(13),
                        rs.getObject(14, Integer.class), rs.getObject(15, Integer.class), rs.getLong(16),
                        rs.getLong(17), rs.getLong(18), rs.getLong(19), rs.getString(20),
                        rs.getObject(21, UUID.class), rs.getObject(22, UUID.class)), id).stream().findFirst();
    }

    private static final String VIEW_COLS = "c.id,c.individual_user_id,c.business_account_id,c.name,c.description,"
            + "c.campaign_kind,c.objective,c.pricing_model,c.charge_model,c.bid_amount_minor,c.currency_code,"
            + "c.fixed_fee_amount_minor,c.budget_limit_minor,c.daily_budget_limit_minor,c.starts_at,c.ends_at,"
            + "c.timezone,c.frequency_cap_count,c.frequency_cap_window_hours,c.status,c.rejection_reason,"
            + "c.total_impressions,c.total_clicks,c.total_spend_minor,"
            + "(SELECT COALESCE(SUM(l.amount_minor),0) FROM ad_campaign_budget_ledger l"
            + " WHERE l.campaign_id=c.id AND l.entry_type<>'SPEND') AS funded,c.created_at,c.updated_at,c.benefit_feature_key";

    private CampaignView view(ResultSet rs) throws SQLException {
        long funded = rs.getLong("funded");
        long spend = rs.getLong("total_spend_minor");
        return new CampaignView(rs.getObject("id", UUID.class), rs.getObject("individual_user_id", UUID.class),
                rs.getObject("business_account_id", UUID.class), rs.getString("name"), rs.getString("description"),
                rs.getString("campaign_kind"), rs.getString("objective"), rs.getString("pricing_model"),
                rs.getString("charge_model"), rs.getObject("bid_amount_minor", Long.class),
                rs.getString("currency_code"), rs.getObject("fixed_fee_amount_minor", Long.class),
                rs.getObject("budget_limit_minor", Long.class), rs.getObject("daily_budget_limit_minor", Long.class),
                instant(rs, "starts_at"), instant(rs, "ends_at"), rs.getString("timezone"),
                rs.getObject("frequency_cap_count", Integer.class),
                rs.getObject("frequency_cap_window_hours", Integer.class), rs.getString("status"),
                rs.getString("rejection_reason"), rs.getLong("total_impressions"), rs.getLong("total_clicks"),
                spend, funded, Math.max(0, funded - spend), instant(rs, "created_at"), instant(rs, "updated_at"),
                List.of(), List.of(), List.of(), rs.getString("benefit_feature_key"));
    }

    public Optional<CampaignView> campaignView(UUID id) {
        return jdbc.query("SELECT " + VIEW_COLS + " FROM ad_campaigns c WHERE c.id=?",
                (rs, i) -> view(rs), id).stream().findFirst()
                .map(v -> new CampaignView(v.id(), v.individualUserId(), v.businessAccountId(), v.name(),
                        v.description(), v.campaignKind(), v.objective(), v.pricingModel(), v.chargeModel(),
                        v.bidAmountMinor(), v.currencyCode(), v.fixedFeeAmountMinor(), v.budgetLimitMinor(),
                        v.dailyBudgetLimitMinor(), v.startsAt(), v.endsAt(), v.timezone(),
                        v.frequencyCapCount(), v.frequencyCapWindowHours(), v.status(), v.rejectionReason(),
                        v.totalImpressions(), v.totalClicks(), v.totalSpendMinor(), v.fundedMinor(),
                        v.availableMinor(), v.createdAt(), v.updatedAt(), placementCodes(id), targets(id),
                        creatives(id), v.benefitFeatureKey()));
    }

    /** List rows for the advertiser's own campaigns — creatives and targets embedded, placements not. */
    public List<CampaignView> campaignsOf(UUID userId, Collection<UUID> businessIds, String status) {
        List<Object> args = new ArrayList<>();
        StringBuilder sql = new StringBuilder("SELECT " + VIEW_COLS + " FROM ad_campaigns c WHERE (c.individual_user_id=?");
        args.add(userId);
        if (!businessIds.isEmpty()) {
            sql.append(" OR c.business_account_id IN (").append(placeholders(businessIds.size())).append(')');
            args.addAll(businessIds);
        }
        sql.append(')');
        if (status != null) {
            sql.append(" AND c.status=?");
            args.add(status);
        }
        sql.append(" ORDER BY c.created_at DESC,c.id DESC LIMIT 200");
        List<CampaignView> rows = jdbc.query(sql.toString(), (rs, i) -> view(rs), args.toArray());
        Map<UUID, List<CreativeView>> creatives = creativesFor(rows.stream().map(CampaignView::id).toList());
        Map<UUID, List<TargetView>> targets = targetsFor(rows.stream().map(CampaignView::id).toList());
        return rows.stream().map(v -> new CampaignView(v.id(), v.individualUserId(), v.businessAccountId(), v.name(),
                v.description(), v.campaignKind(), v.objective(), v.pricingModel(), v.chargeModel(),
                v.bidAmountMinor(), v.currencyCode(), v.fixedFeeAmountMinor(), v.budgetLimitMinor(),
                v.dailyBudgetLimitMinor(), v.startsAt(), v.endsAt(), v.timezone(),
                v.frequencyCapCount(), v.frequencyCapWindowHours(), v.status(), v.rejectionReason(),
                v.totalImpressions(), v.totalClicks(), v.totalSpendMinor(), v.fundedMinor(),
                v.availableMinor(), v.createdAt(), v.updatedAt(), v.placements(),
                targets.getOrDefault(v.id(), List.of()),
                creatives.getOrDefault(v.id(), List.of()), v.benefitFeatureKey())).toList();
    }

    public List<CampaignView> reviewQueue() {
        return jdbc.query("SELECT " + VIEW_COLS + " FROM ad_campaigns c WHERE c.status='PENDING_REVIEW'"
                + " OR EXISTS(SELECT 1 FROM ad_creatives cr WHERE cr.campaign_id=c.id AND cr.status='PENDING_REVIEW')"
                + " ORDER BY c.created_at,c.id LIMIT 200", (rs, i) -> view(rs));
    }

    public long credits(UUID campaignId) {
        Long v = jdbc.queryForObject("SELECT COALESCE(SUM(amount_minor),0) FROM ad_campaign_budget_ledger"
                + " WHERE campaign_id=? AND entry_type<>'SPEND'", Long.class, campaignId);
        return v == null ? 0 : v;
    }

    public void setStatus(UUID id, String status) {
        jdbc.update("UPDATE ad_campaigns SET status=? WHERE id=?", status, id);
    }

    /** What was paid above the budget is spent too. */
    public void raiseBudgetToCredits(UUID id) {
        jdbc.update("UPDATE ad_campaigns SET budget_limit_minor=? WHERE id=? AND budget_limit_minor<?",
                credits(id), id, credits(id));
    }

    public void markReviewed(UUID id, UUID reviewer, String rejectionReason) {
        jdbc.update("UPDATE ad_campaigns SET reviewed_at=now(),reviewed_by_user_id=?,rejection_reason=? WHERE id=?",
                reviewer, rejectionReason, id);
    }

    public void setTotalSpend(UUID id, long spendMinor) {
        jdbc.update("UPDATE ad_campaigns SET total_spend_minor=? WHERE id=?", spendMinor, id);
    }

    // ------------------------------------------------------------------ plan benefits and boosts

    public void setBenefit(UUID campaignId, String featureKey, UUID usageId) {
        jdbc.update("UPDATE ad_campaigns SET benefit_feature_key=?,benefit_usage_id=? WHERE id=?",
                featureKey, usageId, campaignId);
    }

    /** Starts the schedule now and keeps its length. */
    public void restartSchedule(UUID campaignId) {
        jdbc.update("UPDATE ad_campaigns SET starts_at=now(),ends_at=now()+(ends_at-starts_at) WHERE id=?",
                campaignId);
    }

    /** {@code packId}: the store pack it was made with, if any. */
    public void markBoost(UUID campaignId, UUID packId) {
        jdbc.update("UPDATE ad_campaigns SET is_boost=true,boost_pack_id=? WHERE id=?", packId, campaignId);
    }

    /** The member chose other dates: they are kept instead of restarting on approval or payment. */
    public void keepSchedule(UUID campaignId) {
        jdbc.update("UPDATE ad_campaigns SET is_boost=false WHERE id=?", campaignId);
    }

    /** The budget is no longer the pack's, so the pack no longer pays for all of it. */
    public void forgetPack(UUID campaignId) {
        jdbc.update("UPDATE ad_campaigns SET boost_pack_id=NULL WHERE id=?", campaignId);
    }

    /** A boost promises days of running, so waiting for review or payment does not use them up. */
    public void restartUnseenBoost(UUID campaignId) {
        jdbc.update("UPDATE ad_campaigns SET starts_at=now(),ends_at=now()+(ends_at-starts_at) WHERE id=?"
                + " AND is_boost AND total_impressions=0 AND status IN ('PENDING_REVIEW','PENDING_PAYMENT')",
                campaignId);
    }

    public void lockBoosts(UUID postId) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended('ad-boost:'||?::text,0))", rs -> {
        }, postId);
    }

    /** The author's boost of this post that is waiting or running, if any. */
    public Optional<UUID> openBoost(UUID author, UUID postId) {
        return jdbc.query("SELECT c.id FROM ad_campaigns c JOIN ad_creatives cr ON cr.campaign_id=c.id"
                        + " JOIN ad_creative_sources s ON s.creative_id=cr.id"
                        + " WHERE c.individual_user_id=? AND s.source_type='FEED_POST' AND s.source_id=?"
                        + " AND c.status IN ('PENDING_REVIEW','PENDING_PAYMENT','ACTIVE','PAUSED')"
                        + " AND (c.status='PENDING_REVIEW' OR c.ends_at>now()) ORDER BY c.created_at DESC LIMIT 1",
                (rs, i) -> rs.getObject(1, UUID.class), author, postId).stream().findFirst();
    }

    public record BoostCommunity(String name, String origin, String destination, long originCommunities,
            long originMembers, long destinationCommunities, long destinationMembers, long members) {
    }

    /** The post's community, and how far its origin and its country reach. */
    public Optional<BoostCommunity> boostCommunity(UUID communityId) {
        String reach = " FROM community_memberships m JOIN communities x ON x.id=m.community_id AND x.is_active"
                + " WHERE m.status='ACTIVE' AND ";
        return jdbc.query("SELECT c.name,o.name,d.name,"
                        + "(SELECT count(*) FROM communities x WHERE x.is_active AND x.origin_country_id=c.origin_country_id),"
                        + "(SELECT count(DISTINCT m.user_id)" + reach + "x.origin_country_id=c.origin_country_id),"
                        + "(SELECT count(*) FROM communities x WHERE x.is_active"
                        + " AND x.destination_country_id=c.destination_country_id),"
                        + "(SELECT count(DISTINCT m.user_id)" + reach + "x.destination_country_id=c.destination_country_id),"
                        + "(SELECT count(DISTINCT m.user_id)" + reach + "x.id=c.id)"
                        + " FROM communities c JOIN countries o ON o.id=c.origin_country_id"
                        + " JOIN countries d ON d.id=c.destination_country_id WHERE c.id=? AND c.is_active",
                (rs, i) -> new BoostCommunity(rs.getString(1), rs.getString(2), rs.getString(3), rs.getLong(4),
                        rs.getLong(5), rs.getLong(6), rs.getLong(7), rs.getLong(8)), communityId)
                .stream().findFirst();
    }

    public void replacePlacements(UUID campaignId, Collection<UUID> placementIds) {
        jdbc.update("DELETE FROM ad_campaign_placements WHERE campaign_id=?", campaignId);
        for (UUID p : placementIds) {
            jdbc.update("INSERT INTO ad_campaign_placements(campaign_id,placement_type_id) VALUES(?,?)", campaignId, p);
        }
    }

    public List<String> placementCodes(UUID campaignId) {
        return jdbc.queryForList("SELECT p.code FROM ad_campaign_placements cp JOIN ad_placement_types p"
                + " ON p.id=cp.placement_type_id WHERE cp.campaign_id=? ORDER BY p.display_order,p.code",
                String.class, campaignId);
    }

    public List<String> placementFormats(UUID campaignId) {
        return jdbc.queryForList("SELECT DISTINCT p.format FROM ad_campaign_placements cp JOIN ad_placement_types p"
                + " ON p.id=cp.placement_type_id WHERE cp.campaign_id=? AND p.is_active", String.class, campaignId);
    }

    public void replaceTargets(UUID campaignId, List<TargetInput> targets) {
        jdbc.update("DELETE FROM ad_campaign_targets WHERE campaign_id=?", campaignId);
        for (TargetInput t : targets) {
            UUID community = "COMMUNITY".equals(t.dimension()) ? t.id() : null;
            UUID country = t.dimension().endsWith("_COUNTRY") ? t.id() : null;
            UUID interest = "INTEREST".equals(t.dimension()) ? t.id() : null;
            jdbc.update("INSERT INTO ad_campaign_targets(campaign_id,dimension,target_mode,community_id,country_id,"
                    + "interest_id) VALUES(?,?,?,?,?,?)", campaignId, t.dimension(), t.mode(), community,
                    country, interest);
        }
    }

    public List<TargetView> targets(UUID campaignId) {
        return jdbc.query("SELECT id,dimension,target_mode,community_id,country_id,interest_id FROM ad_campaign_targets"
                        + " WHERE campaign_id=? ORDER BY dimension,target_mode,created_at,id",
                (rs, i) -> new TargetView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getObject(4, UUID.class), rs.getObject(5, UUID.class), rs.getObject(6, UUID.class)),
                campaignId);
    }

    private Map<UUID, List<TargetView>> targetsFor(Collection<UUID> campaignIds) {
        if (campaignIds.isEmpty()) return Map.of();
        Map<UUID, List<TargetView>> result = new LinkedHashMap<>();
        jdbc.query("SELECT id,dimension,target_mode,community_id,country_id,interest_id,campaign_id"
                + " FROM ad_campaign_targets WHERE campaign_id IN (" + placeholders(campaignIds.size()) + ")"
                + " ORDER BY campaign_id,dimension,target_mode,created_at,id", rs -> {
                    result.computeIfAbsent(rs.getObject(7, UUID.class), k -> new ArrayList<>())
                            .add(new TargetView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                                    rs.getObject(4, UUID.class), rs.getObject(5, UUID.class),
                                    rs.getObject(6, UUID.class)));
                }, campaignIds.toArray());
        return result;
    }

    public boolean hasGeographicInclude(UUID campaignId) {
        return exists("SELECT 1 FROM ad_campaign_targets WHERE campaign_id=? AND target_mode='INCLUDE'"
                + " AND dimension IN ('COMMUNITY','ORIGIN_COUNTRY','DESTINATION_COUNTRY')", campaignId);
    }

    // ------------------------------------------------------------------ creatives

    public void insertCreative(UUID id, UUID campaignId, CreativeInput c, String status, UUID createdBy) {
        jdbc.update("INSERT INTO ad_creatives(id,campaign_id,name,creative_type,format,headline,primary_text,"
                        + "description,call_to_action_code,call_to_action_url,language_code,attributes,status,"
                        + "created_by_user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?,?)",
                id, campaignId, c.name(), c.creativeType(), c.format(), c.headline(), c.primaryText(),
                c.description(), c.callToActionCode(), c.callToActionUrl(), c.languageCode(),
                json.writeValueAsString(c.attributes()), status, createdBy);
    }

    public void updateCreative(UUID id, CreativeInput c, String status) {
        jdbc.update("UPDATE ad_creatives SET name=?,creative_type=?,format=?,headline=?,primary_text=?,description=?,"
                        + "call_to_action_code=?,call_to_action_url=?,language_code=?,attributes=?::jsonb,status=?,"
                        + "rejection_reason=NULL,reviewed_at=NULL,reviewed_by_user_id=NULL WHERE id=?",
                c.name(), c.creativeType(), c.format(), c.headline(), c.primaryText(), c.description(),
                c.callToActionCode(), c.callToActionUrl(), c.languageCode(),
                json.writeValueAsString(c.attributes()), status, id);
    }

    public Optional<CreativeRow> creative(UUID id, boolean lock) {
        return jdbc.query("SELECT id,campaign_id,creative_type,format,status,headline,feed_post_id"
                        + " FROM ad_creatives WHERE id=?" + (lock ? " FOR UPDATE" : ""),
                (rs, i) -> new CreativeRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
                        rs.getObject(7, UUID.class)), id)
                .stream().findFirst();
    }

    public List<CreativeRow> creativeRows(UUID campaignId) {
        return jdbc.query("SELECT id,campaign_id,creative_type,format,status,headline,feed_post_id"
                        + " FROM ad_creatives WHERE campaign_id=? ORDER BY created_at,id",
                (rs, i) -> new CreativeRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
                        rs.getObject(7, UUID.class)), campaignId);
    }

    /** Links (or clears) the hidden backing post of a dedicated creative. */
    public void setCreativeFeedPost(UUID creativeId, UUID feedPostId) {
        jdbc.update("UPDATE ad_creatives SET feed_post_id=? WHERE id=?", feedPostId, creativeId);
    }

    /** Backing posts of every creative in the campaign (for deletion). */
    public List<UUID> creativeFeedPostIds(UUID campaignId) {
        return jdbc.queryForList("SELECT feed_post_id FROM ad_creatives"
                + " WHERE campaign_id=? AND feed_post_id IS NOT NULL", UUID.class, campaignId);
    }

    /** Backing posts of the campaign's approved creatives. */
    public List<UUID> approvedCreativeFeedPostIds(UUID campaignId) {
        return jdbc.queryForList("SELECT feed_post_id FROM ad_creatives WHERE campaign_id=?"
                + " AND status='APPROVED' AND feed_post_id IS NOT NULL", UUID.class, campaignId);
    }

    public void setCreativeStatus(UUID id, String status) {
        jdbc.update("UPDATE ad_creatives SET status=? WHERE id=?", status, id);
    }

    public void reviewCreative(UUID id, String status, UUID reviewer, String reason) {
        jdbc.update("UPDATE ad_creatives SET status=?,reviewed_at=now(),reviewed_by_user_id=?,rejection_reason=?"
                + " WHERE id=?", status, reviewer, reason, id);
    }

    /** Moves every creative of the campaign in {@code from} to {@code to}. */
    public void moveCreatives(UUID campaignId, String from, String to) {
        jdbc.update("UPDATE ad_creatives SET status=? WHERE campaign_id=? AND status=?", to, campaignId, from);
    }

    public void reviewPendingCreatives(UUID campaignId, String status, UUID reviewer, String reason) {
        jdbc.update("UPDATE ad_creatives SET status=?,reviewed_at=now(),reviewed_by_user_id=?,rejection_reason=?"
                + " WHERE campaign_id=? AND status='PENDING_REVIEW'", status, reviewer, reason, campaignId);
    }

    public void replaceAssets(UUID creativeId, List<AssetInput> assets) {
        jdbc.update("DELETE FROM ad_creative_assets WHERE creative_id=?", creativeId);
        int order = 0;
        for (AssetInput a : assets) {
            jdbc.update("INSERT INTO ad_creative_assets(creative_id,media_asset_id,asset_role,display_order)"
                    + " VALUES(?,?,?,?)", creativeId, a.mediaId(), a.role(), order++);
        }
    }

    public void replaceSource(UUID creativeId, String type, UUID sourceId) {
        jdbc.update("DELETE FROM ad_creative_sources WHERE creative_id=?", creativeId);
        if (type != null) {
            jdbc.update("INSERT INTO ad_creative_sources(creative_id,source_type,source_id) VALUES(?,?,?)",
                    creativeId, type, sourceId);
        }
    }

    public List<CreativeView> creatives(UUID campaignId) {
        return creativesFor(List.of(campaignId)).getOrDefault(campaignId, List.of());
    }

    /** Creatives for many campaigns in two queries, grouped by campaign — avoids N+1 on list views. */
    public Map<UUID, List<CreativeView>> creativesFor(Collection<UUID> campaignIds) {
        if (campaignIds.isEmpty()) return Map.of();
        String in = placeholders(campaignIds.size());
        Object[] args = campaignIds.toArray();
        Map<UUID, List<AssetView>> assets = new LinkedHashMap<>();
        jdbc.query("SELECT a.creative_id,a.media_asset_id,a.asset_role,a.display_order FROM ad_creative_assets a"
                + " JOIN ad_creatives c ON c.id=a.creative_id WHERE c.campaign_id IN (" + in + ") ORDER BY a.creative_id,"
                + "a.display_order", rs -> {
                    assets.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
                            .add(new AssetView(rs.getObject(2, UUID.class), rs.getString(3), rs.getInt(4), null));
                }, args);
        Map<UUID, List<CreativeView>> result = new LinkedHashMap<>();
        jdbc.query("SELECT c.id,c.campaign_id,c.name,c.creative_type,c.format,c.headline,c.primary_text,"
                + "c.description,c.call_to_action_code,c.call_to_action_url,c.language_code,c.attributes::text,"
                + "c.status,c.rejection_reason,s.source_type,s.source_id FROM ad_creatives c"
                + " LEFT JOIN ad_creative_sources s ON s.creative_id=c.id WHERE c.campaign_id IN (" + in + ")"
                + " ORDER BY c.campaign_id,c.created_at,c.id", rs -> {
                    UUID campaignId = rs.getObject(2, UUID.class);
                    CreativeView view = new CreativeView(rs.getObject(1, UUID.class), campaignId,
                            rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
                            rs.getString(8), rs.getString(9), rs.getString(10), rs.getString(11), map(rs.getString(12)),
                            rs.getString(13), rs.getString(14),
                            assets.getOrDefault(rs.getObject(1, UUID.class), List.of()), rs.getString(15),
                            rs.getObject(16, UUID.class));
                    result.computeIfAbsent(campaignId, k -> new ArrayList<>()).add(view);
                }, args);
        return result;
    }

    public Map<UUID, List<AssetView>> assetsFor(Collection<UUID> creativeIds) {
        if (creativeIds.isEmpty()) return Map.of();
        Map<UUID, List<AssetView>> result = new LinkedHashMap<>();
        jdbc.query("SELECT creative_id,media_asset_id,asset_role,display_order FROM ad_creative_assets"
                + " WHERE creative_id IN (" + placeholders(creativeIds.size()) + ") ORDER BY creative_id,display_order",
                rs -> {
                    result.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
                            .add(new AssetView(rs.getObject(2, UUID.class), rs.getString(3), rs.getInt(4), null));
                }, creativeIds.toArray());
        return result;
    }

    public List<String> creativeSourceTypes(UUID campaignId) {
        return jdbc.queryForList("SELECT s.source_type || ':' || s.source_id FROM ad_creative_sources s"
                + " JOIN ad_creatives c ON c.id=s.creative_id WHERE c.campaign_id=? AND c.status<>'ARCHIVED'",
                String.class, campaignId);
    }

    // ------------------------------------------------------------------ promoted sources

    /** A promoted source owned by the advertiser; fields are null when not scoped to that dimension. */
    public record OwnedSource(UUID countryId, UUID communityId) {
    }

    /** The source when it is owned by the advertiser (user or business account). */
    public Optional<OwnedSource> ownedSource(String type, UUID sourceId, UUID individualUserId,
            UUID businessAccountId) {
        String sql = type == null ? null : OWNED_SOURCE_SQL.get(type);
        if (sql == null) return Optional.empty();
        return jdbc.query(sql, (rs, i) -> new OwnedSource(rs.getObject(1, UUID.class),
                rs.getObject(2, UUID.class)), sourceId,
                individualUserId, businessAccountId).stream().findFirst();
    }

    /** Cover image and logo of a promoted source (either may be null). */
    public record SourceMedia(UUID coverMediaId, UUID logoMediaId) {
    }

    public SourceMedia sourceMedia(String type, UUID sourceId) {
        String sql = type == null ? null : SOURCE_MEDIA_SQL.get(type);
        if (sql == null || sourceId == null) return new SourceMedia(null, null);
        Object[] args = Collections.nCopies((int) sql.chars().filter(ch -> ch == '?').count(), (Object) sourceId)
                .toArray();
        return jdbc.queryForObject(sql, (rs, i) -> new SourceMedia(rs.getObject(1, UUID.class),
                rs.getObject(2, UUID.class)), args);
    }

    public boolean sourceVisible(String type, UUID sourceId, UUID country, UUID community) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT ad_promoted_source_visible(?,?,?,?)",
                Boolean.class, type, sourceId, country, community));
    }

    // ------------------------------------------------------------------ delivery

    public boolean interestOptIn(UUID userId) {
        return exists("SELECT 1 FROM ad_viewer_preferences WHERE user_id=? AND interest_targeting_opt_in", userId);
    }

    public void setInterestOptIn(UUID userId, boolean optIn) {
        jdbc.update("INSERT INTO ad_viewer_preferences(user_id,interest_targeting_opt_in) VALUES(?,?)"
                + " ON CONFLICT(user_id) DO UPDATE SET interest_targeting_opt_in=EXCLUDED.interest_targeting_opt_in,"
                + " updated_at=now()", userId, optIn);
    }

    public List<UUID> viewerInterests(UUID userId) {
        return jdbc.queryForList("SELECT ui.interest_id FROM user_interests ui JOIN interests i ON i.id=ui.interest_id"
                + " AND i.is_active WHERE ui.user_id=?", UUID.class, userId);
    }

    /**
     * Eligible (campaign, creative) pairs for a placement and viewer. With {@code only}
     * set, checks that single pair and ignores the frequency cap (used when counting).
     */
    public List<EligibleRow> eligible(Placement placement, Viewer viewer, int limit, UUID onlyCampaign,
            UUID onlyCreative) {
        boolean single = onlyCampaign != null;
        List<Object> args = new ArrayList<>();
        StringBuilder sql = new StringBuilder("SELECT * FROM (SELECT DISTINCT ON (c.id) c.id AS campaign_id,"
                + "cr.id AS creative_id,cr.format,cr.headline,cr.primary_text,cr.description,cr.call_to_action_code,"
                + "cta.display_label AS cta_label,cr.call_to_action_url,cr.attributes::text AS attributes,"
                + "s.source_type,s.source_id,c.individual_user_id,c.business_account_id,cr.feed_post_id"
                + " FROM ad_campaigns c"
                + " JOIN ad_campaign_placements cp ON cp.campaign_id=c.id AND cp.placement_type_id=?"
                + " JOIN ad_creatives cr ON cr.campaign_id=c.id AND cr.status='APPROVED' AND cr.format=?"
                + " LEFT JOIN ad_creative_sources s ON s.creative_id=cr.id"
                + " LEFT JOIN ad_call_to_action_types cta ON cta.code=cr.call_to_action_code"
                + " WHERE c.status='ACTIVE' AND c.starts_at<=now() AND c.ends_at>now()");
        args.add(placement.id());
        args.add(placement.format());
        if (single) {
            sql.append(" AND c.id=? AND cr.id=?");
            args.add(onlyCampaign);
            args.add(onlyCreative);
        }
        // Funded: FLAT campaigns are only ACTIVE once paid; CPM/CPC must have budget left.
        sql.append(" AND (c.charge_model='FLAT' OR c.total_spend_minor < LEAST(COALESCE(c.budget_limit_minor,"
                + "9223372036854775807),(SELECT COALESCE(SUM(l.amount_minor),0) FROM ad_campaign_budget_ledger l"
                + " WHERE l.campaign_id=c.id AND l.entry_type<>'SPEND')))");
        sql.append(" AND (c.daily_budget_limit_minor IS NULL OR (SELECT COALESCE(SUM(m.delivery_cost_minor),0)"
                + " FROM ad_campaign_metrics m WHERE m.campaign_id=c.id"
                + " AND m.metric_date=(now() AT TIME ZONE c.timezone)::date) < c.daily_budget_limit_minor)");
        sql.append(" AND ad_campaign_targets_viewer(c.id,?,?,?,?::uuid[])");
        args.add(viewer.community().id());
        args.add(viewer.community().originCountryId());
        args.add(viewer.community().destinationCountryId());
        args.add(uuidArray(viewer.interests()));
        if (!single) {
            sql.append(" AND NOT EXISTS(SELECT 1 FROM ad_viewer_counters vc"
                    + " WHERE vc.campaign_id=c.id AND vc.viewer_user_id=? AND vc.bucket_start=" + bucket(
                    "COALESCE(c.frequency_cap_window_hours,24)") + " AND vc.impressions>=COALESCE(c.frequency_cap_count,4))");
            args.add(viewer.userId());
            sql.append(" AND NOT EXISTS(SELECT 1 FROM ad_serves sv"
                    + " WHERE sv.creative_id=cr.id AND sv.viewer_user_id=?"
                    + " AND sv.served_at > now() - interval '30 minutes')");
            args.add(viewer.userId());
        }
        sql.append(" AND (c.individual_user_id IS NULL OR NOT EXISTS(SELECT 1 FROM user_blocks b WHERE"
                + " (b.blocker_user_id=? AND b.blocked_user_id=c.individual_user_id)"
                + " OR (b.blocker_user_id=c.individual_user_id AND b.blocked_user_id=?)))");
        args.add(viewer.userId());
        args.add(viewer.userId());
        sql.append(" AND (s.creative_id IS NULL OR ad_promoted_source_visible(s.source_type,s.source_id,?,?))");
        args.add(viewer.currentCountryId());
        args.add(viewer.community().id());
        sql.append(" ORDER BY c.id,random()) e"
                + " ORDER BY NOT EXISTS(SELECT 1 FROM ad_serves sv2"
                + " WHERE sv2.campaign_id=e.campaign_id AND sv2.viewer_user_id=?) DESC, random() LIMIT ?");
        args.add(viewer.userId());
        args.add(limit);
        return jdbc.query(sql.toString(), (rs, i) -> new EligibleRow(rs.getObject("campaign_id", UUID.class),
                rs.getObject("creative_id", UUID.class), rs.getString("format"), rs.getString("headline"),
                rs.getString("primary_text"), rs.getString("description"), rs.getString("call_to_action_code"),
                rs.getString("cta_label"), rs.getString("call_to_action_url"), map(rs.getString("attributes")),
                rs.getString("source_type"), rs.getObject("source_id", UUID.class),
                rs.getObject("individual_user_id", UUID.class), rs.getObject("business_account_id", UUID.class),
                rs.getObject("feed_post_id", UUID.class)),
                args.toArray());
    }

    /** Fixed-origin time bucket of {@code hoursExpr} hours (the frequency-cap window, default 24h). */
    private static String bucket(String hoursExpr) {
        return "date_bin(make_interval(hours => COALESCE(" + hoursExpr + ",24)), now(),"
                + " TIMESTAMPTZ '2000-01-01 00:00:00+00')";
    }

    /** Increments the viewer's impression counter unless it already reached {@code cap}. */
    public boolean countImpression(UUID campaignId, UUID viewer, Integer windowHours, int cap) {
        return !jdbc.queryForList("INSERT INTO ad_viewer_counters(campaign_id,viewer_user_id,bucket_start,impressions)"
                + " VALUES(?,?," + bucket("?::int") + ",1) ON CONFLICT(campaign_id,viewer_user_id,bucket_start)"
                + " DO UPDATE SET impressions=ad_viewer_counters.impressions+1"
                + " WHERE ad_viewer_counters.impressions<? RETURNING impressions", Integer.class,
                campaignId, viewer, windowHours, cap).isEmpty();
    }

    /** Increments the click counter; returns {clicks, impressions} in the current bucket. */
    public int[] countClick(UUID campaignId, UUID viewer, Integer windowHours) {
        return jdbc.queryForObject("INSERT INTO ad_viewer_counters(campaign_id,viewer_user_id,bucket_start,clicks)"
                        + " VALUES(?,?," + bucket("?::int") + ",1) ON CONFLICT(campaign_id,viewer_user_id,bucket_start)"
                        + " DO UPDATE SET clicks=ad_viewer_counters.clicks+1 RETURNING clicks,impressions",
                (rs, i) -> new int[] {rs.getInt(1), rs.getInt(2)}, campaignId, viewer, windowHours);
    }

    public void applyDelivery(UUID campaignId, int impressions, int clicks, long billableUnits, long totalSpend) {
        jdbc.update("UPDATE ad_campaigns SET total_impressions=total_impressions+?,total_clicks=total_clicks+?,"
                + "billable_units=?,total_spend_minor=? WHERE id=?", impressions, clicks, billableUnits, totalSpend,
                campaignId);
    }

    public void addMetric(UUID campaignId, UUID creativeId, UUID placementId, UUID communityId, String timezone,
            String currency, int impressions, int clicks, int invalidClicks, long costMinor) {
        jdbc.update("INSERT INTO ad_campaign_metrics(campaign_id,creative_id,placement_type_id,community_id,"
                        + "metric_date,impressions_count,clicks_count,invalid_clicks_count,delivery_cost_minor,"
                        + "currency_code) VALUES(?,?,?,?,(now() AT TIME ZONE ?)::date,?,?,?,?,?)"
                        + " ON CONFLICT(campaign_id,creative_id,placement_type_id,community_id,metric_date) DO UPDATE SET"
                        + " impressions_count=ad_campaign_metrics.impressions_count+EXCLUDED.impressions_count,"
                        + " clicks_count=ad_campaign_metrics.clicks_count+EXCLUDED.clicks_count,"
                        + " invalid_clicks_count=ad_campaign_metrics.invalid_clicks_count+EXCLUDED.invalid_clicks_count,"
                        + " delivery_cost_minor=ad_campaign_metrics.delivery_cost_minor+EXCLUDED.delivery_cost_minor",
                campaignId, creativeId, placementId, communityId, timezone, impressions, clicks, invalidClicks,
                costMinor, currency);
    }

    public List<MetricRow> metrics(UUID campaignId, LocalDate from, LocalDate to) {
        return jdbc.query("SELECT m.metric_date,m.creative_id,p.code,m.community_id,m.impressions_count,"
                        + "m.clicks_count,m.invalid_clicks_count,m.delivery_cost_minor,m.conversions_count"
                        + " FROM ad_campaign_metrics m"
                        + " LEFT JOIN ad_placement_types p ON p.id=m.placement_type_id WHERE m.campaign_id=?"
                        + " AND m.metric_date BETWEEN ? AND ? ORDER BY m.metric_date,m.creative_id,p.code",
                (rs, i) -> new MetricRow(rs.getObject(1, LocalDate.class), rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getObject(4, UUID.class), rs.getLong(5), rs.getLong(6), rs.getLong(7),
                        rs.getLong(8), rs.getLong(9)), campaignId, from, to);
    }

    // ------------------------------------------------------------------ conversions

    /**
     * Remembers the viewer's latest valid click on a campaign for 7-day click-through
     * attribution. A viewer who already converted on the campaign is not tracked again.
     */
    public void recordClickForAttribution(UUID campaignId, UUID creativeId, UUID placementId, UUID communityId,
            UUID viewerId) {
        jdbc.update("INSERT INTO ad_click_attributions(campaign_id,viewer_user_id,creative_id,placement_type_id,"
                        + "community_id,clicked_at) SELECT ?,?,?,?,?,now() WHERE NOT EXISTS(SELECT 1 FROM"
                        + " ad_conversion_events WHERE idempotency_key=" + CONVERSION_KEY_SQL + ")"
                        + " ON CONFLICT(campaign_id,viewer_user_id) DO UPDATE SET creative_id=EXCLUDED.creative_id,"
                        + "placement_type_id=EXCLUDED.placement_type_id,community_id=EXCLUDED.community_id,"
                        + "clicked_at=EXCLUDED.clicked_at",
                campaignId, viewerId, creativeId, placementId, communityId, campaignId, campaignId, viewerId);
    }

    /** A click that can still convert: the viewer clicked within the attribution window. */
    public record AttributableClick(UUID campaignId, UUID creativeId, UUID placementId, UUID communityId,
            String timezone, String currencyCode) {
    }

    /**
     * The viewer's most recent click, within {@code windowDays}, on a campaign that {@code match}
     * selects (a fixed SQL predicate over campaign {@code c}, never user input) with
     * {@code matchArgs}. Locks the click row so concurrent signals convert it once.
     */
    public Optional<AttributableClick> latestAttributableClick(UUID viewerId, int windowDays, String match,
            Object... matchArgs) {
        List<Object> args = new ArrayList<>();
        args.add(viewerId);
        args.add(windowDays);
        args.addAll(List.of(matchArgs));
        return jdbc.query("SELECT a.campaign_id,a.creative_id,a.placement_type_id,a.community_id,c.timezone,"
                        + "c.currency_code FROM ad_click_attributions a JOIN ad_campaigns c ON c.id=a.campaign_id"
                        + " WHERE a.viewer_user_id=? AND a.clicked_at>now()-make_interval(days => ?)"
                        + " AND a.clicked_at<=now() AND (" + match + ")"
                        + " ORDER BY a.clicked_at DESC LIMIT 1 FOR UPDATE OF a SKIP LOCKED",
                (rs, i) -> new AttributableClick(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class), rs.getObject(4, UUID.class), rs.getString(5),
                        rs.getString(6).trim()), args.toArray()).stream().findFirst();
    }

    /**
     * Records the conversion once per (campaign, viewer): the key is a SHA-256 of both, so no
     * viewer id is stored. Returns false when this viewer already converted on the campaign.
     */
    public boolean insertConversion(AttributableClick click, UUID viewerId, String conversionType,
            String sourceModule) {
        return jdbc.update("INSERT INTO ad_conversion_events(campaign_id,creative_id,community_id,conversion_type,"
                        + "attribution_method,source_module,attribution_reference_hash,idempotency_key,converted_at)"
                        + " VALUES(?,?,?,?,'LAST_CLICK',?," + CONVERSION_HASH_SQL + "," + CONVERSION_KEY_SQL
                        + ",now()) ON CONFLICT(idempotency_key) DO NOTHING",
                click.campaignId(), click.creativeId(), click.communityId(), conversionType, sourceModule,
                click.campaignId(), viewerId, click.campaignId(), click.campaignId(), viewerId) > 0;
    }

    /** The click converted (or can no longer): forget who made it. */
    public void deleteClickAttribution(UUID campaignId, UUID viewerId) {
        jdbc.update("DELETE FROM ad_click_attributions WHERE campaign_id=? AND viewer_user_id=?", campaignId,
                viewerId);
    }

    /** Adds one conversion to the daily metrics row of the clicked creative, placement and community. */
    public void addConversionMetric(AttributableClick click) {
        jdbc.update("INSERT INTO ad_campaign_metrics(campaign_id,creative_id,placement_type_id,community_id,"
                        + "metric_date,conversions_count,currency_code) VALUES(?,?,?,?,(now() AT TIME ZONE ?)::date,1,?)"
                        + " ON CONFLICT(campaign_id,creative_id,placement_type_id,community_id,metric_date) DO UPDATE SET"
                        + " conversions_count=ad_campaign_metrics.conversions_count+1",
                click.campaignId(), click.creativeId(), click.placementId(), click.communityId(), click.timezone(),
                click.currencyCode());
    }

    /** Clicks past the 7-day window (plus a day of slack) can no longer convert. */
    public int purgeClickAttributions() {
        return jdbc.update("DELETE FROM ad_click_attributions WHERE clicked_at < now() - interval '8 days'");
    }

    /**
     * Conversion rows only exist to count each viewer once. Once a campaign has ended and its
     * last possible click is outside the attribution window, they are deleted; the daily
     * aggregate in ad_campaign_metrics stays.
     */
    public int purgeConversionEvents() {
        return jdbc.update("DELETE FROM ad_conversion_events e USING ad_campaigns c WHERE c.id=e.campaign_id"
                + " AND c.ends_at < now() - interval '8 days'");
    }

    /** SHA-256 of 'campaign:viewer' (params: campaign, viewer). */
    private static final String CONVERSION_HASH_SQL = "sha256(convert_to(?::text||':'||?::text,'UTF8'))";

    /** Idempotency key of a (campaign, viewer) conversion (params: campaign, campaign, viewer). */
    private static final String CONVERSION_KEY_SQL = "'ad-conv:'||?::text||':'||encode(" + CONVERSION_HASH_SQL
            + ",'hex')";

    // ------------------------------------------------------------------ budget ledger

    /** Inserts once per idempotency key; empty when the key was already used. */
    public Optional<UUID> insertLedger(UUID campaignId, String type, long amountMinor, String currency,
            String reference, String reason, UUID createdBy, String idempotencyKey) {
        return jdbc.query("INSERT INTO ad_campaign_budget_ledger(campaign_id,entry_type,amount_minor,currency_code,"
                        + "source_reference,adjustment_reason,created_by_user_id,idempotency_key)"
                        + " VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id",
                (rs, i) -> rs.getObject(1, UUID.class), campaignId, type, amountMinor, currency, reference, reason,
                createdBy, idempotencyKey).stream().findFirst();
    }

    /**
     * A DEPOSIT for a payment settled by billing, linked to its billing order and payment.
     * The key is per billing order, so a replayed settlement never credits twice.
     */
    public Optional<UUID> insertPaidDeposit(UUID campaignId, long amountMinor, String currency, String reference,
            UUID createdBy, UUID billingOrderId, UUID billingPaymentId) {
        return jdbc.query("INSERT INTO ad_campaign_budget_ledger(campaign_id,entry_type,amount_minor,currency_code,"
                        + "billing_order_id,billing_payment_id,source_reference,created_by_user_id,idempotency_key)"
                        + " VALUES(?,'DEPOSIT',?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id",
                (rs, i) -> rs.getObject(1, UUID.class), campaignId, amountMinor, currency, billingOrderId,
                billingPaymentId, reference, createdBy, "ad-billing-order:" + billingOrderId).stream().findFirst();
    }

    /** Takes a refunded deposit back off the ledger, once per billing order; false when it was before. */
    public boolean reverseDeposit(UUID campaignId, long amountMinor, String currency, UUID paidBy,
            UUID billingOrderId, UUID billingPaymentId) {
        return jdbc.update("INSERT INTO ad_campaign_budget_ledger(campaign_id,entry_type,amount_minor,currency_code,"
                        + "created_by_user_id,billing_order_id,billing_payment_id,adjustment_reason,idempotency_key)"
                        + " VALUES(?,'ADJUSTMENT',?,?,?,?,?,'Refunded by the app store',?)"
                        + " ON CONFLICT(idempotency_key) DO NOTHING", campaignId, -amountMinor, currency,
                paidBy, billingOrderId, billingPaymentId, "ad-billing-refund:" + billingOrderId) > 0;
    }

    public record LedgerKeyRow(UUID campaignId, String entryType, long amountMinor) {
    }

    public Optional<LedgerKeyRow> ledgerByKey(String idempotencyKey) {
        return jdbc.query("SELECT campaign_id,entry_type,amount_minor FROM ad_campaign_budget_ledger"
                        + " WHERE idempotency_key=?", (rs, i) -> new LedgerKeyRow(rs.getObject(1, UUID.class),
                        rs.getString(2), rs.getLong(3)), idempotencyKey).stream().findFirst();
    }

    public List<LedgerEntryView> ledger(UUID campaignId) {
        return jdbc.query("SELECT id,entry_type,amount_minor,currency_code,source_reference,adjustment_reason,"
                        + "created_at FROM ad_campaign_budget_ledger WHERE campaign_id=? ORDER BY created_at,id",
                (rs, i) -> new LedgerEntryView(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3),
                        rs.getString(4), rs.getString(5), rs.getString(6), instant(rs, 7)), campaignId);
    }

    public long postedSpend(UUID campaignId) {
        Long v = jdbc.queryForObject("SELECT COALESCE(-SUM(amount_minor),0) FROM ad_campaign_budget_ledger"
                + " WHERE campaign_id=? AND entry_type='SPEND'", Long.class, campaignId);
        return v == null ? 0 : v;
    }

    // ------------------------------------------------------------------ jobs

    public boolean tryJobLock(String name) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT pg_try_advisory_xact_lock(hashtext(?))",
                Boolean.class, name));
    }

    /**
     * Posts the difference between accrued and posted spend as one SPEND entry per
     * campaign. The key embeds the accrued total, so a retry posts nothing twice.
     */
    public int postAccruedSpend() {
        return jdbc.update("INSERT INTO ad_campaign_budget_ledger(campaign_id,entry_type,amount_minor,currency_code,"
                + "source_reference,idempotency_key)"
                + " SELECT c.id,'SPEND',-(c.total_spend_minor-p.posted),c.currency_code,'accrual',"
                + "'ad-spend:'||c.id||':'||c.total_spend_minor FROM ad_campaigns c"
                + " CROSS JOIN LATERAL (SELECT COALESCE(-SUM(l.amount_minor),0) AS posted FROM ad_campaign_budget_ledger l"
                + " WHERE l.campaign_id=c.id AND l.entry_type='SPEND') p WHERE c.total_spend_minor>p.posted"
                + " ON CONFLICT(idempotency_key) DO NOTHING");
    }

    /**
     * An unpaid boost waits a week longer: its days only start once it is paid, and a transfer may
     * still be with an admin.
     */
    public List<UUID> endedCampaigns(String status) {
        return jdbc.queryForList("SELECT id FROM ad_campaigns WHERE status=? AND ends_at<=now()"
                + " AND NOT (status='PENDING_PAYMENT' AND is_boost AND ends_at>now()-interval '7 days')"
                + " ORDER BY ends_at LIMIT 500 FOR UPDATE SKIP LOCKED", UUID.class, status);
    }

    public int purgeCounters() {
        return jdbc.update("DELETE FROM ad_viewer_counters WHERE bucket_start < now() - interval '8 days'");
    }

    // ------------------------------------------------------------------ serve tokens

    /** A served slot, locked for counting. */
    public record ServeRow(UUID id, UUID campaignId, UUID creativeId, String placementCode,
            UUID communityId, boolean selfTraffic, boolean expired, boolean impressionCounted,
            boolean clickCounted) {
    }

    /** Records one served slot and returns its token. */
    public UUID insertServe(UUID campaignId, UUID creativeId, UUID placementId, UUID communityId,
            UUID viewerId, boolean selfTraffic, java.time.Duration ttl) {
        return jdbc.queryForObject("INSERT INTO ad_serves(campaign_id,creative_id,placement_type_id,"
                        + "community_id,viewer_user_id,self_traffic,expires_at)"
                        + " VALUES(?,?,?,?,?,?,now() + make_interval(secs => ?)) RETURNING id",
                UUID.class, campaignId, creativeId, placementId, communityId, viewerId, selfTraffic,
                (double) ttl.toSeconds());
    }

    /** Locks the serve issued to this viewer, or empty when the token is unknown or someone else's. */
    public Optional<ServeRow> lockServe(UUID token, UUID viewerId) {
        return jdbc.query("SELECT s.id,s.campaign_id,s.creative_id,p.code,s.community_id,s.self_traffic,"
                        + "s.expires_at <= now() AS expired,s.impression_counted_at IS NOT NULL,"
                        + "s.click_counted_at IS NOT NULL FROM ad_serves s"
                        + " JOIN ad_placement_types p ON p.id=s.placement_type_id"
                        + " WHERE s.id=? AND s.viewer_user_id=? FOR UPDATE OF s",
                (rs, i) -> new ServeRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class), rs.getString(4), rs.getObject(5, UUID.class),
                        rs.getBoolean(6), rs.getBoolean(7), rs.getBoolean(8), rs.getBoolean(9)),
                token, viewerId).stream().findFirst();
    }

    public void markServeImpression(UUID serveId) {
        jdbc.update("UPDATE ad_serves SET impression_counted_at=now() WHERE id=?", serveId);
    }

    public void markServeClick(UUID serveId) {
        jdbc.update("UPDATE ad_serves SET click_counted_at=now() WHERE id=?", serveId);
    }

    public int purgeServes() {
        return jdbc.update("DELETE FROM ad_serves WHERE expires_at < now() - interval '1 day'");
    }

    // ------------------------------------------------------------------ helpers

    private Map<String, Object> map(String value) {
        if (value == null) return Map.of();
        return Collections.unmodifiableMap(json.readValue(value, new TypeReference<LinkedHashMap<String, Object>>() { }));
    }

    private static String uuidArray(List<UUID> ids) {
        return ids == null || ids.isEmpty() ? "{}"
                : ids.stream().map(UUID::toString).collect(Collectors.joining(",", "{", "}"));
    }

    private static Timestamp ts(Instant value) {
        return value == null ? null : Timestamp.from(value);
    }

    private static Instant instant(ResultSet rs, int column) throws SQLException {
        Timestamp t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }

    private static String placeholders(int n) {
        return String.join(",", Collections.nCopies(n, "?"));
    }
}
