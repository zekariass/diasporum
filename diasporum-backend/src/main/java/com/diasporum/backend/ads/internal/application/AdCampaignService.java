package com.diasporum.backend.ads.internal.application;

import static com.diasporum.backend.ads.internal.application.AdAccess.bad;
import static com.diasporum.backend.ads.internal.application.AdAccess.conflict;
import static com.diasporum.backend.ads.internal.application.AdAccess.notFound;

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
import com.diasporum.backend.ads.internal.domain.AdModels.SourceInput;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.feed.FeedApi;
import com.diasporum.backend.media.MediaApi;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/** Advertiser-facing campaign and creative management. */
@Service
public class AdCampaignService {

    static final Set<String> KINDS = Set.of("STANDARD", "MARKETPLACE_AD");
    static final Set<String> OBJECTIVES = Set.of("AWARENESS", "TRAFFIC", "ENGAGEMENT", "LEADS", "CONVERSIONS");
    static final Set<String> DIMENSIONS = Set.of("COMMUNITY", "ORIGIN_COUNTRY", "DESTINATION_COUNTRY", "INTEREST");
    static final Set<String> MODES = Set.of("INCLUDE", "EXCLUDE");
    static final Set<String> CREATIVE_TYPES = Set.of("DEDICATED", "PROMOTED_CONTENT");
    static final Set<String> FORMATS = Set.of("NATIVE_CARD", "BANNER", "INTERSTITIAL", "CAROUSEL", "VIDEO");
    static final Set<String> ROLES = Set.of("PRIMARY_IMAGE", "PRIMARY_VIDEO", "THUMBNAIL", "CAROUSEL_IMAGE", "LOGO");
    static final Set<String> DRAFT_LIKE = Set.of("DRAFT", "REJECTED");
    static final Set<String> TERMINAL = Set.of("COMPLETED", "CANCELLED");
    static final int MAX_TARGETS = 200;
    static final int MAX_ASSETS = 10;
    static final int MAX_WINDOW_HOURS = 168;
    static final String MEDIA_PURPOSE = "AD_CREATIVE";

    private final AdsRepository repository;
    private final AdAccess access;
    private final BillingApi billing;
    private final MediaApi media;
    private final FeedApi feed;
    private final ObjectMapper json;
    private final AdsProperties properties;
    private final AdAssetUrls urls;
    private final AdRateCardService rateCards;
    private final AdPlanFunding planFunding;

    public AdCampaignService(AdsRepository repository, AdAccess access, BillingApi billing, MediaApi media,
            FeedApi feed, ObjectMapper json, AdsProperties properties, AdAssetUrls urls,
            AdRateCardService rateCards, AdPlanFunding planFunding) {
        this.repository = repository;
        this.access = access;
        this.billing = billing;
        this.media = media;
        this.feed = feed;
        this.json = json;
        this.properties = properties;
        this.urls = urls;
        this.rateCards = rateCards;
        this.planFunding = planFunding;
    }

    // ------------------------------------------------------------------ reference data

    public List<PlacementView> placements() {
        return repository.placements();
    }

    public List<CallToActionView> callToActions() {
        return repository.callToActions();
    }

    // ------------------------------------------------------------------ campaigns

    public List<CampaignView> list(UUID actor, String status) {
        String s = status == null || status.isBlank() ? null : status.trim().toUpperCase(Locale.ROOT);
        return repository.campaignsOf(actor, access.manageableBusinessIds(actor), s);
    }

    public CampaignView get(UUID actor, UUID id) {
        access.requireOwnCampaign(actor, id, false);
        return urls.withUrls(repository.campaignView(id).orElseThrow(() -> notFound("AD_CAMPAIGN_NOT_FOUND")));
    }

    @Transactional
    public CampaignView create(UUID actor, CampaignInput input) {
        CampaignInput c = normalize(actor, input);
        UUID individual = null;
        if (c.businessAccountId() == null) {
            individual = actor;
        } else if (!access.canManageBusiness(actor, c.businessAccountId())) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.FORBIDDEN, "BUSINESS_ROLE_REQUIRED");
        }
        UUID id = UUID.randomUUID();
        repository.context(actor, "USER", null);
        repository.insertCampaign(id, individual, actor, c);
        repository.replacePlacements(id, placementIds(c.placements()));
        repository.replaceTargets(id, c.targets());
        return get(actor, id);
    }

    @Transactional
    public CampaignView update(UUID actor, UUID id, CampaignInput input) {
        CampaignRow row = access.requireOwnCampaign(actor, id, true);
        if (!DRAFT_LIKE.contains(row.status()) || row.freeBoost()) throw conflict("AD_CAMPAIGN_NOT_EDITABLE");
        CampaignInput c = normalize(actor, input);
        if (!Objects.equals(c.businessAccountId(), row.businessAccountId())) {
            throw bad("AD_ADVERTISER_IMMUTABLE");
        }
        reopenIfRejected(actor, row);
        // Forms send whole minutes, so only a real change of dates counts.
        if (moved(row.startsAt(), c.startsAt()) || moved(row.endsAt(), c.endsAt())) repository.keepSchedule(id);
        if (!Objects.equals(row.budgetLimitMinor(), c.budgetLimitMinor())
                || !Objects.equals(row.chargeModel(), c.chargeModel())) {
            repository.forgetPack(id);
        }
        repository.updateCampaign(id, c);
        repository.replacePlacements(id, placementIds(c.placements()));
        repository.replaceTargets(id, c.targets());
        return get(actor, id);
    }

    @Transactional
    public void delete(UUID actor, UUID id) {
        CampaignRow row = access.requireOwnCampaign(actor, id, true);
        if (!"DRAFT".equals(row.status()) || repository.credits(id) != 0
                || !repository.ledger(id).isEmpty()) {
            throw conflict("AD_CAMPAIGN_NOT_DELETABLE");
        }
        repository.creativeFeedPostIds(id).forEach(feed::deleteSponsoredPost);
        repository.deleteCampaign(id);
    }

    @Transactional
    public CampaignView submit(UUID actor, UUID id) {
        CampaignRow row = access.requireOwnCampaign(actor, id, true);
        if (!DRAFT_LIKE.contains(row.status()) || (row.freeBoost() && row.benefitUsageId() == null)) {
            throw conflict("AD_CAMPAIGN_INVALID_TRANSITION");
        }
        if (!row.endsAt().isAfter(Instant.now())) throw bad("AD_SCHEDULE_ENDED");
        List<String> formats = repository.placementFormats(id);
        if (formats.isEmpty()) throw bad("AD_PLACEMENT_REQUIRED");
        if (!repository.hasGeographicInclude(id)) throw bad("AD_TARGETING_REQUIRED");
        List<CreativeRow> creatives = repository.creativeRows(id).stream()
                .filter(cr -> !"ARCHIVED".equals(cr.status())).toList();
        if (creatives.isEmpty()) throw bad("AD_CREATIVE_REQUIRED");
        if (creatives.stream().anyMatch(cr -> !formats.contains(cr.format()))) {
            throw bad("AD_CREATIVE_FORMAT_NOT_PLACEABLE");
        }
        for (String source : repository.creativeSourceTypes(id)) {
            String[] parts = source.split(":", 2);
            UUID sourceId = UUID.fromString(parts[1]);
            var owned = repository.ownedSource(parts[0], sourceId, row.individualUserId(),
                    row.businessAccountId()).orElseThrow(() -> bad("AD_SOURCE_NOT_OWNED"));
            if (!repository.sourceVisible(parts[0], sourceId, owned.countryId(), owned.communityId())) {
                throw bad("AD_SOURCE_NOT_PROMOTABLE");
            }
        }
        if (!properties.autoFund() && !row.freeBoost()) {
            billing.consume(new BillingApi.ConsumptionCommand(row.individualUserId(), row.businessAccountId(),
                    "AD_CAMPAIGN_CREATE", 1, "AD_CAMPAIGN", id, "ad-campaign-submit:" + id));
        }
        reopenIfRejected(actor, row);
        repository.context(actor, "USER", null);
        repository.setStatus(id, "PENDING_REVIEW");
        repository.moveCreatives(id, "DRAFT", "PENDING_REVIEW");
        repository.moveCreatives(id, "REJECTED", "PENDING_REVIEW");
        if (properties.autoApprove()) {
            autoApprove(actor, id);
        }
        return get(actor, id);
    }

    /**
     * Dev shortcut while the admin console is unfinished: approves the campaign
     * and its pending creatives, then activates. AUTO_FUND additionally posts a
     * DEPOSIT covering the campaign's own fee/budget so no payment is needed to
     * serve; the spend lifecycle (budget exhaust, schedule end) is unchanged.
     */
    private void autoApprove(UUID actor, UUID id) {
        repository.markReviewed(id, actor, null);
        repository.reviewPendingCreatives(id, "APPROVED", actor, null);
        repository.approvedCreativeFeedPostIds(id).forEach(feed::publishSponsoredPost);
        CampaignRow fresh = planFunding.fund(actor, repository.campaign(id, false)
                .orElseThrow(() -> notFound("AD_CAMPAIGN_NOT_FOUND")));
        long amount = ("FLAT".equals(fresh.chargeModel()) ? fresh.fixedFeeAmountMinor() : fresh.budgetLimitMinor())
                - repository.credits(id);
        if (properties.autoFund() && amount > 0) {
            repository.insertLedger(id, "DEPOSIT", amount, fresh.currencyCode(),
                    "AUTO_FUND_DEV", null, actor, "ad-auto-fund:" + id);
        }
        repository.context(actor, "USER", "AUTO_APPROVED");
        access.activateOrAwaitPayment(fresh);
    }

    @Transactional
    public CampaignView withdraw(UUID actor, UUID id) {
        CampaignRow row = access.requireOwnCampaign(actor, id, true);
        if (!"PENDING_REVIEW".equals(row.status())) throw conflict("AD_CAMPAIGN_INVALID_TRANSITION");
        repository.context(actor, "USER", "WITHDRAWN");
        if (row.freeBoost()) {
            // Nothing to edit in a free boost: withdrawing it gives the boost back.
            repository.setStatus(id, "CANCELLED");
            planFunding.release(actor, row);
            return get(actor, id);
        }
        repository.setStatus(id, "DRAFT");
        repository.moveCreatives(id, "PENDING_REVIEW", "DRAFT");
        return get(actor, id);
    }

    @Transactional
    public CampaignView pause(UUID actor, UUID id) {
        CampaignRow row = access.requireOwnCampaign(actor, id, true);
        if (!Set.of("ACTIVE", "BUDGET_EXHAUSTED").contains(row.status())) {
            throw conflict("AD_CAMPAIGN_INVALID_TRANSITION");
        }
        repository.context(actor, "USER", null);
        repository.setStatus(id, "PAUSED");
        return get(actor, id);
    }

    @Transactional
    public CampaignView resume(UUID actor, UUID id) {
        CampaignRow row = access.requireOwnCampaign(actor, id, true);
        if (!"PAUSED".equals(row.status())) throw conflict("AD_CAMPAIGN_INVALID_TRANSITION");
        if (!row.endsAt().isAfter(Instant.now())) throw conflict("AD_SCHEDULE_ENDED");
        repository.context(actor, "USER", null);
        repository.setStatus(id, access.funded(row) ? "ACTIVE" : "BUDGET_EXHAUSTED");
        return get(actor, id);
    }

    @Transactional
    public CampaignView cancel(UUID actor, UUID id) {
        CampaignRow row = access.requireOwnCampaign(actor, id, true);
        if (TERMINAL.contains(row.status())) throw conflict("AD_CAMPAIGN_INVALID_TRANSITION");
        // Unspent prepaid funds stay on the ledger for an admin refund/adjustment.
        repository.context(actor, "USER", "CANCELLED_BY_ADVERTISER");
        repository.setStatus(id, "CANCELLED");
        planFunding.release(actor, row);
        return get(actor, id);
    }

    public List<MetricRow> metrics(UUID actor, UUID id, LocalDate from, LocalDate to) {
        CampaignRow row = access.requireOwnCampaign(actor, id, false);
        // Rows are bucketed in the campaign timezone — default "today" in that
        // zone, not the server's, or tz-ahead campaigns hide their freshest rows.
        ZoneId zone;
        try {
            zone = ZoneId.of(row.timezone());
        } catch (RuntimeException e) {
            zone = ZoneId.of("UTC");
        }
        LocalDate end = to == null ? LocalDate.now(zone) : to;
        LocalDate start = from == null ? end.minusDays(30) : from;
        if (start.isAfter(end) || ChronoUnit.DAYS.between(start, end) > 366) throw bad("AD_METRICS_RANGE_INVALID");
        return repository.metrics(id, start, end);
    }

    public List<LedgerEntryView> ledger(UUID actor, UUID id) {
        access.requireOwnCampaign(actor, id, false);
        return repository.ledger(id);
    }

    // ------------------------------------------------------------------ creatives

    @Transactional
    public CreativeView addCreative(UUID actor, UUID campaignId, CreativeInput input) {
        CampaignRow row = access.requireOwnCampaign(actor, campaignId, true);
        if (TERMINAL.contains(row.status()) || row.freeBoost()) throw conflict("AD_CAMPAIGN_NOT_EDITABLE");
        CreativeInput c = normalizeCreative(actor, row, input, Set.of());
        String status = creativeStatusFor(row);
        reopenIfRejected(actor, row);
        UUID id = UUID.randomUUID();
        repository.insertCreative(id, campaignId, c, status, actor);
        repository.replaceAssets(id, c.assets());
        repository.replaceSource(id, c.source() == null ? null : c.source().type(),
                c.source() == null ? null : c.source().id());
        reconcileBackingPost(actor, null, c, id, "APPROVED".equals(status));
        return creativeView(campaignId, id);
    }

    @Transactional
    public CreativeView updateCreative(UUID actor, UUID creativeId, CreativeInput input) {
        CreativeRow existing = repository.creative(creativeId, true)
                .orElseThrow(() -> notFound("AD_CREATIVE_NOT_FOUND"));
        CampaignRow row = access.requireOwnCampaign(actor, existing.campaignId(), true);
        if (TERMINAL.contains(row.status()) || row.freeBoost() || "ARCHIVED".equals(existing.status())) {
            throw conflict("AD_CREATIVE_NOT_EDITABLE");
        }
        Set<UUID> attached = repository.creatives(row.id()).stream()
                .filter(cv -> cv.id().equals(creativeId)).flatMap(cv -> cv.assets().stream())
                .map(AssetView::mediaId).collect(Collectors.toSet());
        CreativeInput c = normalizeCreative(actor, row, input, attached);
        reopenIfRejected(actor, row);
        // Any edit to a live creative goes back through review before it serves again.
        String status = creativeStatusFor(row);
        repository.updateCreative(creativeId, c, status);
        repository.replaceAssets(creativeId, c.assets());
        repository.replaceSource(creativeId, c.source() == null ? null : c.source().type(),
                c.source() == null ? null : c.source().id());
        reconcileBackingPost(actor, existing, c, creativeId, "APPROVED".equals(status));
        return creativeView(row.id(), creativeId);
    }

    @Transactional
    public void archiveCreative(UUID actor, UUID creativeId) {
        CreativeRow existing = repository.creative(creativeId, true)
                .orElseThrow(() -> notFound("AD_CREATIVE_NOT_FOUND"));
        access.requireOwnCampaign(actor, existing.campaignId(), true);
        if (existing.feedPostId() != null) {
            feed.deleteSponsoredPost(existing.feedPostId());
        }
        repository.setCreativeStatus(creativeId, "ARCHIVED");
    }

    /**
     * Dedicated creatives get a hidden feed post so viewers can like, comment,
     * share and save the ad like a normal post. The post id lands on
     * {@code ad_creatives.feed_post_id} and rides out in delivered slots.
     * Promoted content points at an existing post/listing, so it never needs
     * (or keeps) a backing post.
     */
    private void reconcileBackingPost(UUID actor, CreativeRow existing,
            CreativeInput c, UUID creativeId, boolean approved) {
        UUID postId = existing == null ? null : existing.feedPostId();
        if (!"DEDICATED".equals(c.creativeType())) {
            if (postId != null) {
                feed.deleteSponsoredPost(postId);
                repository.setCreativeFeedPost(creativeId, null);
            }
            return;
        }
        String title = c.primaryText() == null ? null : c.headline();
        String body = c.primaryText() == null ? c.headline() : c.primaryText();
        List<UUID> mediaIds = c.assets().stream()
                .filter(a -> !"LOGO".equals(a.role())).map(AssetInput::mediaId).toList();
        if (postId == null) {
            postId = feed.createSponsoredPost(actor, title, body, c.callToActionUrl(), mediaIds);
            repository.setCreativeFeedPost(creativeId, postId);
        } else {
            feed.updateSponsoredPost(postId, title, body, c.callToActionUrl(), mediaIds);
        }
        if (approved) {
            feed.publishSponsoredPost(postId);
        }
    }

    private CreativeView creativeView(UUID campaignId, UUID creativeId) {
        return repository.creatives(campaignId).stream().filter(c -> c.id().equals(creativeId)).findFirst()
                .map(urls::withUrls).orElseThrow(() -> notFound("AD_CREATIVE_NOT_FOUND"));
    }

    private String creativeStatusFor(CampaignRow row) {
        if (DRAFT_LIKE.contains(row.status())) return "DRAFT";
        return properties.autoApprove() ? "APPROVED" : "PENDING_REVIEW";
    }

    /** Editing a rejected campaign returns it (and its rejected creatives) to DRAFT. */
    private void reopenIfRejected(UUID actor, CampaignRow row) {
        if (!"REJECTED".equals(row.status())) return;
        repository.context(actor, "USER", "EDITED_AFTER_REJECTION");
        repository.setStatus(row.id(), "DRAFT");
        repository.moveCreatives(row.id(), "REJECTED", "DRAFT");
    }

    // ------------------------------------------------------------------ validation

    /**
     * Validates and normalizes the save payload, resolving the platform rate card for
     * the actor's market (docs/ads/rate-card-pricing.md). Client-supplied bid, fee and
     * currency are ignored: the rate snapshot and currency always come from the card,
     * and the fixed fee is the FLAT daily rate times the billable schedule days.
     */
    private static boolean moved(Instant before, Instant after) {
        return Duration.between(before, after).abs().compareTo(Duration.ofMinutes(1)) >= 0;
    }

    private CampaignInput normalize(UUID actor, CampaignInput c) {
        if (c == null) throw bad("AD_CAMPAIGN_REQUIRED");
        String name = text(c.name(), 200, true, "AD_CAMPAIGN_NAME_INVALID");
        String description = text(c.description(), 5000, false, "AD_CAMPAIGN_DESCRIPTION_INVALID");
        String kind = upper(c.campaignKind(), "STANDARD");
        if (!KINDS.contains(kind)) throw bad("AD_CAMPAIGN_KIND_INVALID");
        String objective = upper(c.objective(), "AWARENESS");
        if (!OBJECTIVES.contains(objective)) throw bad("AD_OBJECTIVE_INVALID");
        String pricing = upper(c.pricingModel(), null);
        String charge = upper(c.chargeModel(), "FIXED_FEE".equals(pricing) ? "FLAT" : null);
        Long budget = c.budgetLimitMinor();
        if ("FIXED_FEE".equals(pricing)) {
            if (!"FLAT".equals(charge)) throw bad("AD_PRICING_INVALID");
        } else if ("PREPAID_BUDGET".equals(pricing)) {
            if (!Set.of("CPM", "CPC").contains(charge)) throw bad("AD_PRICING_INVALID");
            if (budget == null || budget <= 0) throw bad("AD_BUDGET_REQUIRED");
        } else {
            throw bad("AD_PRICING_INVALID");
        }
        if (c.dailyBudgetLimitMinor() != null && (c.dailyBudgetLimitMinor() <= 0
                || (budget != null && c.dailyBudgetLimitMinor() > budget))) {
            throw bad("AD_DAILY_BUDGET_INVALID");
        }
        if (c.startsAt() == null || c.endsAt() == null || !c.endsAt().isAfter(c.startsAt())) {
            throw bad("AD_SCHEDULE_INVALID");
        }
        if (!c.endsAt().isAfter(Instant.now())) throw bad("AD_SCHEDULE_ENDED");
        // Rate-card resolution: the advertiser never sets a price or picks a currency.
        Long bid = null;
        Long fee = null;
        Long daily = c.dailyBudgetLimitMinor();
        String currency;
        if ("FIXED_FEE".equals(pricing)) {
            RateCardRow rate = rateCards.resolve(actor, "FLAT");
            currency = rate.currencyCode();
            fee = Math.multiplyExact(rate.rateMinor(), billableDays(c.startsAt(), c.endsAt()));
            // Spend is the one-off fee, so prepaid budget caps are meaningless on FLAT.
            budget = null;
            daily = null;
        } else {
            RateCardRow rate = rateCards.resolve(actor, charge);
            currency = rate.currencyCode();
            bid = rate.rateMinor();
        }
        String timezone = c.timezone() == null || c.timezone().isBlank() ? "UTC" : c.timezone().trim();
        try {
            ZoneId.of(timezone);
        } catch (DateTimeException e) {
            throw bad("AD_TIMEZONE_INVALID");
        }
        if ((c.frequencyCapCount() == null) != (c.frequencyCapWindowHours() == null)
                || (c.frequencyCapCount() != null && (c.frequencyCapCount() <= 0
                || c.frequencyCapWindowHours() <= 0 || c.frequencyCapWindowHours() > MAX_WINDOW_HOURS))) {
            throw bad("AD_FREQUENCY_CAP_INVALID");
        }
        List<String> placements = new ArrayList<>(new LinkedHashSet<>(
                (c.placements() == null ? List.<String>of() : c.placements()).stream()
                        .map(p -> upper(p, null)).filter(Objects::nonNull).toList()));
        List<TargetInput> targets = normalizeTargets(c.targets());
        return new CampaignInput(c.businessAccountId(), name, description, kind, objective, pricing, charge, bid,
                currency, fee, budget, daily, c.startsAt(), c.endsAt(), timezone,
                c.frequencyCapCount(), c.frequencyCapWindowHours(), placements, targets);
    }

    /** Fixed-fee billable days: elapsed 24h periods rounded up, minimum 1. */
    static long billableDays(Instant startsAt, Instant endsAt) {
        long seconds = java.time.Duration.between(startsAt, endsAt).getSeconds();
        return Math.max(1, (seconds + 86399) / 86400);
    }

    private List<TargetInput> normalizeTargets(List<TargetInput> input) {
        List<TargetInput> targets = input == null ? List.of() : input;
        if (targets.size() > MAX_TARGETS) throw bad("AD_TARGETS_TOO_MANY");
        Map<String, TargetInput> unique = new LinkedHashMap<>();
        for (TargetInput t : targets) {
            if (t == null || t.id() == null) throw bad("AD_TARGET_INVALID");
            String dimension = upper(t.dimension(), null);
            String mode = upper(t.mode(), "INCLUDE");
            if (!DIMENSIONS.contains(dimension) || !MODES.contains(mode)) throw bad("AD_TARGET_INVALID");
            if (!repository.targetExists(dimension, t.id())) throw bad("AD_TARGET_NOT_FOUND");
            TargetInput normalized = new TargetInput(dimension, mode, t.id());
            TargetInput previous = unique.putIfAbsent(dimension + ":" + t.id(), normalized);
            if (previous != null && !previous.mode().equals(mode)) throw bad("AD_TARGET_CONFLICT");
        }
        return List.copyOf(unique.values());
    }

    private List<UUID> placementIds(List<String> codes) {
        List<UUID> ids = new ArrayList<>();
        for (String code : codes) {
            ids.add(repository.placement(code).orElseThrow(() -> bad("AD_PLACEMENT_INVALID")).id());
        }
        return ids;
    }

    private CreativeInput normalizeCreative(UUID actor, CampaignRow campaign, CreativeInput c,
            Set<UUID> alreadyAttached) {
        if (c == null) throw bad("AD_CREATIVE_REQUIRED");
        String name = text(c.name(), 200, true, "AD_CREATIVE_NAME_INVALID");
        String type = upper(c.creativeType(), "DEDICATED");
        if (!CREATIVE_TYPES.contains(type)) throw bad("AD_CREATIVE_TYPE_INVALID");
        String format = upper(c.format(), "NATIVE_CARD");
        if (!FORMATS.contains(format)) throw bad("AD_CREATIVE_FORMAT_INVALID");
        if (!DRAFT_LIKE.contains(campaign.status()) && !repository.placementFormats(campaign.id()).contains(format)) {
            throw bad("AD_CREATIVE_FORMAT_NOT_PLACEABLE");
        }
        String headline = text(c.headline(), 300, "DEDICATED".equals(type), "AD_HEADLINE_INVALID");
        String primary = text(c.primaryText(), 2000, false, "AD_PRIMARY_TEXT_INVALID");
        String description = text(c.description(), 2000, false, "AD_DESCRIPTION_INVALID");
        String cta = upper(c.callToActionCode(), null);
        if (cta != null && !repository.ctaActive(cta)) throw bad("AD_CALL_TO_ACTION_INVALID");
        String url = c.callToActionUrl() == null || c.callToActionUrl().isBlank() ? null : c.callToActionUrl().trim();
        if (url != null && (url.length() > 2048 || !url.matches("(?i)^https?://\\S+$"))) {
            throw bad("AD_CALL_TO_ACTION_URL_INVALID");
        }
        if ("DEDICATED".equals(type) && cta != null && url == null) throw bad("AD_CALL_TO_ACTION_URL_REQUIRED");
        String language = c.languageCode() == null || c.languageCode().isBlank() ? null : c.languageCode().trim();
        if (language != null && !language.matches("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*")) {
            throw bad("AD_LANGUAGE_INVALID");
        }
        Map<String, Object> attributes = c.attributes() == null ? Map.of() : c.attributes();
        if (json.writeValueAsString(attributes).length() > 4000) throw bad("AD_ATTRIBUTES_TOO_LARGE");
        List<AssetInput> assets = normalizeAssets(actor, c.assets(), alreadyAttached);
        requireFormatAssets(type, format, assets);
        SourceInput source = null;
        if ("PROMOTED_CONTENT".equals(type)) {
            if (c.source() == null || c.source().id() == null) throw bad("AD_SOURCE_REQUIRED");
            String sourceType = upper(c.source().type(), null);
            if (!AdsRepository.PROMOTABLE_SOURCE_TYPES.contains(sourceType)) throw bad("AD_SOURCE_TYPE_NOT_SUPPORTED");
            repository.ownedSource(sourceType, c.source().id(), campaign.individualUserId(),
                    campaign.businessAccountId()).orElseThrow(() -> bad("AD_SOURCE_NOT_OWNED"));
            source = new SourceInput(sourceType, c.source().id());
        } else if (c.source() != null) {
            throw bad("AD_SOURCE_NOT_ALLOWED");
        }
        return new CreativeInput(name, type, format, headline, primary, description, cta, url, language,
                attributes, assets, source);
    }

    private List<AssetInput> normalizeAssets(UUID actor, List<AssetInput> input, Set<UUID> alreadyAttached) {
        List<AssetInput> assets = input == null ? List.of() : input;
        if (assets.size() > MAX_ASSETS) throw bad("AD_ASSETS_TOO_MANY");
        Set<UUID> seen = new HashSet<>();
        List<AssetInput> result = new ArrayList<>();
        for (AssetInput a : assets) {
            if (a == null || a.mediaId() == null || !seen.add(a.mediaId())) throw bad("AD_ASSET_INVALID");
            String role = upper(a.role(), null);
            if (!ROLES.contains(role)) throw bad("AD_ASSET_ROLE_INVALID");
            if (!alreadyAttached.contains(a.mediaId())
                    && (!media.validateForAttach(a.mediaId(), actor, MEDIA_PURPOSE) || !media.isReady(a.mediaId()))) {
                throw bad("AD_ASSET_NOT_USABLE");
            }
            result.add(new AssetInput(a.mediaId(), role));
        }
        return result;
    }

    private static void requireFormatAssets(String type, String format, List<AssetInput> assets) {
        long carousel = assets.stream().filter(a -> "CAROUSEL_IMAGE".equals(a.role())).count();
        boolean video = assets.stream().anyMatch(a -> "PRIMARY_VIDEO".equals(a.role()));
        boolean image = assets.stream().anyMatch(a -> "PRIMARY_IMAGE".equals(a.role()));
        switch (format) {
            case "VIDEO" -> {
                if (!video) throw bad("AD_VIDEO_ASSET_REQUIRED");
            }
            case "CAROUSEL" -> {
                if (carousel < 2) throw bad("AD_CAROUSEL_ASSETS_REQUIRED");
            }
            case "BANNER", "INTERSTITIAL" -> {
                if ("DEDICATED".equals(type) && !image) throw bad("AD_IMAGE_ASSET_REQUIRED");
            }
            default -> {
            }
        }
    }

    private static String text(String value, int max, boolean required, String code) {
        if (value == null || value.isBlank()) {
            if (required) throw bad(code);
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.length() > max) throw bad(code);
        return trimmed;
    }

    private static String upper(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value.trim().toUpperCase(Locale.ROOT);
    }
}
