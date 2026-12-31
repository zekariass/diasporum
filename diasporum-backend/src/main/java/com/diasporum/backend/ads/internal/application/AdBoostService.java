package com.diasporum.backend.ads.internal.application;

import static com.diasporum.backend.ads.internal.application.AdAccess.bad;
import static com.diasporum.backend.ads.internal.application.AdAccess.conflict;
import static com.diasporum.backend.ads.internal.application.AdAccess.notFound;

import com.diasporum.backend.ads.internal.domain.AdModels;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostAudience;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostInput;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostOptions;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeInput;
import com.diasporum.backend.ads.internal.domain.AdModels.FreeBoostView;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardRow;
import com.diasporum.backend.ads.internal.domain.AdModels.SourceInput;
import com.diasporum.backend.ads.internal.domain.AdModels.TargetInput;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.CommunityGeo;
import com.diasporum.backend.billing.BillingApi;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Boosting one of your own posts in one step. The server turns the chosen audience into
 * campaign targeting from the post's community, so the app never has to know country ids.
 */
@Service
public class AdBoostService {

    static final int MAX_DAYS = 30;
    private static final int DEFAULT_VIEWS = 2000;
    private static final int DEFAULT_DAYS = 3;
    private static final int VIEWS_PER_PERSON = 3;

    private final AdsRepository repository;
    private final AdCampaignService campaigns;
    private final AdRateCardService rateCards;
    private final AdsProperties properties;
    private final BillingApi billing;
    private final AdBoostPackService boostPacks;

    public AdBoostService(AdsRepository repository, AdCampaignService campaigns, AdRateCardService rateCards,
            AdsProperties properties, BillingApi billing, AdBoostPackService boostPacks) {
        this.repository = repository;
        this.campaigns = campaigns;
        this.rateCards = rateCards;
        this.properties = properties;
        this.billing = billing;
        this.boostPacks = boostPacks;
    }

    @Transactional
    public BoostOptions options(UUID actor, UUID postId) {
        return options(actor, postId, null);
    }

    /** {@code platform}: IOS, ANDROID or WEB as the client reports it. */
    @Transactional
    public BoostOptions options(UUID actor, UUID postId, String platform) {
        UUID communityId = boostablePost(actor, postId);
        var community = repository.boostCommunity(communityId).orElseThrow(() -> bad("AD_SOURCE_NOT_PROMOTABLE"));
        RateCardRow rate = rateOrNull(actor);
        var pay = rate == null ? null : boostPacks.payWith(actor, rate.currencyCode(), platform);
        // AUTO_FUND (local development) needs no payment, so any budget works.
        String payWith = pay == null ? null : properties.autoFund() ? AdBoostPackService.LOCAL
                : AdBoostPackService.STORE.equals(pay.route()) && pay.packs().isEmpty() ? null : pay.route();
        boolean paid = payWith != null && (properties.autoFund()
                || billing.preview(actor, null, "AD_CAMPAIGN_CREATE", "AD_CAMPAIGN", null, 1).allowed());
        return new BoostOptions(postId, community.name(), List.of(
                new BoostAudience("COMMUNITY", community.name(), 1, community.members()),
                new BoostAudience("ORIGIN", community.origin(), community.originCommunities(),
                        community.originMembers()),
                new BoostAudience("COUNTRY", community.destination(), community.destinationCommunities(),
                        community.destinationMembers())),
                rate == null ? null : rate.rateMinor(), rate == null ? null : rate.currencyCode(), paid,
                free(actor), repository.openBoost(actor, postId).orElse(null), paid ? payWith : null,
                paid && AdBoostPackService.STORE.equals(payWith) ? pay.packs() : List.of());
    }

    @Transactional
    public CampaignView boost(UUID actor, BoostInput input) {
        if (input == null || input.postId() == null) throw bad("AD_SOURCE_REQUIRED");
        UUID communityId = boostablePost(actor, input.postId());
        repository.lockBoosts(input.postId());
        if (repository.openBoost(actor, input.postId()).isPresent()) throw conflict("AD_BOOST_ALREADY_OPEN");
        TargetInput target = target(input.audience(), repository.activeCommunity(communityId)
                .orElseThrow(() -> bad("AD_SOURCE_NOT_PROMOTABLE")));
        long budget;
        int days;
        if (input.free()) {
            FreeBoostView free = free(actor);
            if (!free.included()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "PREMIUM_REQUIRED");
            RateCardRow rate = rateCards.resolve(actor, "CPM");
            budget = Math.max(1, Math.ceilDiv(free.views() * rate.rateMinor(), 1000));
            days = free.days();
        } else if (input.packId() != null) {
            BoostPackView pack = boostPacks.require(input.packId());
            budget = AdBoostPackService.worthMinor(pack, rateCards.resolve(actor, "CPM").rateMinor());
            days = pack.days();
        } else {
            if (input.budgetMinor() == null) throw bad("AD_BUDGET_REQUIRED");
            budget = input.budgetMinor();
            days = input.days() == null ? 0 : input.days();
        }
        if (days < 1 || days > MAX_DAYS) throw bad("AD_SCHEDULE_INVALID");
        Instant now = Instant.now();
        CampaignView campaign = campaigns.create(actor, new CampaignInput(null, "Boosted post", null, "STANDARD",
                "AWARENESS", "PREPAID_BUDGET", "CPM", null, null, null, budget, null, now,
                now.plus(Duration.ofDays(days)), "UTC", VIEWS_PER_PERSON, 24, List.of("FEED_NATIVE"),
                List.of(target)));
        repository.markBoost(campaign.id(), input.free() ? null : input.packId());
        campaigns.addCreative(actor, campaign.id(), new CreativeInput("Boosted post", "PROMOTED_CONTENT",
                "NATIVE_CARD", null, null, null, null, null, null, Map.of(), List.of(),
                new SourceInput("FEED_POST", input.postId())));
        if (input.free()) {
            var usage = billing.consume(new BillingApi.ConsumptionCommand(actor, null, AdModels.FREE_BOOST, 1,
                    "AD_CAMPAIGN", campaign.id(), "free-boost:" + campaign.id()));
            repository.setBenefit(campaign.id(), AdModels.FREE_BOOST, usage.usageRecordId());
        }
        return campaigns.submit(actor, campaign.id());
    }

    private FreeBoostView free(UUID actor) {
        var access = billing.personalAccess(actor, AdModels.FREE_BOOST);
        var left = billing.preview(actor, null, AdModels.FREE_BOOST, "AD_CAMPAIGN", null, 1);
        Long remaining = !access.included() ? Long.valueOf(0)
                : left.availableCredits() != null ? left.availableCredits() : left.remainingFreeQuota();
        return new FreeBoostView(access.included(), remaining, access.limit(),
                access.setting("views", DEFAULT_VIEWS),
                Math.min(MAX_DAYS, access.setting("days", DEFAULT_DAYS)));
    }

    /** The community of a published post the caller wrote. */
    private UUID boostablePost(UUID actor, UUID postId) {
        var owned = repository.ownedSource("FEED_POST", postId, actor, null)
                .orElseThrow(() -> notFound("AD_SOURCE_NOT_OWNED"));
        if (!repository.sourceVisible("FEED_POST", postId, owned.countryId(), owned.communityId())) {
            throw bad("AD_SOURCE_NOT_PROMOTABLE");
        }
        return owned.communityId();
    }

    private static TargetInput target(String audience, CommunityGeo community) {
        return switch (audience == null ? "" : audience) {
            case "COMMUNITY" -> new TargetInput("COMMUNITY", "INCLUDE", community.id());
            case "ORIGIN" -> new TargetInput("ORIGIN_COUNTRY", "INCLUDE", community.originCountryId());
            case "COUNTRY" -> new TargetInput("DESTINATION_COUNTRY", "INCLUDE", community.destinationCountryId());
            default -> throw bad("AD_TARGET_INVALID");
        };
    }

    private RateCardRow rateOrNull(UUID actor) {
        try {
            return rateCards.resolve(actor, "CPM");
        } catch (ResponseStatusException e) {
            return null;
        }
    }
}
