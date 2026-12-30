package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.ads.AdsApi;
import com.diasporum.backend.ads.internal.domain.AdModels.AssetView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignRow;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.CommunityGeo;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.EligibleRow;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.Placement;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.Viewer;
import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.identity.IdentityApi;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Delivery and counting. The same SQL eligibility rules decide what is served and
 * what may be counted, so a forged or replayed impression for an ad the viewer could
 * not have been shown is never counted or billed.
 */
@Service
public class AdDeliveryService implements AdsApi {

    /** Counting ceiling per viewer per 24h when the campaign sets no frequency cap. */
    static final int DEFAULT_COUNTED_IMPRESSIONS_PER_DAY = 50;
    /** Platform-enforced default: max impressions per viewer before the ad stops showing. */
    static final int DEFAULT_FREQUENCY_CAP = 4;
    /** Platform-enforced default: frequency cap window in hours. */
    static final int DEFAULT_FREQUENCY_CAP_WINDOW_HOURS = 24;
    /** Minimum minutes between serves of the same creative to one viewer. */
    static final int SERVE_COOLDOWN_MINUTES = 30;
    static final int MAX_SLOTS = 5;
    /** How long a serve token can be redeemed for an impression or click. */
    static final java.time.Duration SERVE_TOKEN_TTL = java.time.Duration.ofMinutes(30);
    private static final DeliveryResult NOT_COUNTED = new DeliveryResult(false, false);
    private static final Set<String> IMAGE_ROLES = Set.of("PRIMARY_IMAGE", "CAROUSEL_IMAGE", "THUMBNAIL");

    private final AdsRepository repository;
    private final AdAccess access;
    private final CommunityApi community;
    private final IdentityApi identity;
    private final AdAssetUrls assetUrls;
    private final BusinessAccountsApi businesses;
    private final AdNetworkFillService networkFill;

    public AdDeliveryService(AdsRepository repository, AdAccess access, CommunityApi community,
            IdentityApi identity, AdAssetUrls assetUrls, BusinessAccountsApi businesses,
            AdNetworkFillService networkFill) {
        this.networkFill = networkFill;
        this.repository = repository;
        this.access = access;
        this.community = community;
        this.identity = identity;
        this.assetUrls = assetUrls;
        this.businesses = businesses;
    }

    // ------------------------------------------------------------------ serving

    /**
     * What one ad request gets: members' ads, plus how many of the remaining requested
     * slots the app may fill from an ad network (0 unless {@link AdNetworkFillService} allows it).
     */
    public record Serve(List<AdSlot> items, int networkSlots) {
    }

    public Serve serve(UUID viewerId, String placementCode, UUID communityId, int limit) {
        Optional<Placement> placement = placement(placementCode);
        Optional<Viewer> viewer = viewer(viewerId, communityId);
        if (placement.isEmpty() || viewer.isEmpty()) return new Serve(List.of(), 0);
        int slots = slots(limit);
        List<AdSlot> items = eligibleAds(placement.get(), viewer.get(), slots);
        return new Serve(items, networkFill.slots(viewer.get(), placement.get().code(), slots, items.size()));
    }

    @Override
    public List<AdSlot> eligibleAds(UUID viewerId, String placementCode, UUID communityId, int limit) {
        Optional<Placement> placement = placement(placementCode);
        Optional<Viewer> viewer = viewer(viewerId, communityId);
        if (placement.isEmpty() || viewer.isEmpty()) return List.of();
        return eligibleAds(placement.get(), viewer.get(), slots(limit));
    }

    private Optional<Placement> placement(String placementCode) {
        return placementCode == null ? Optional.empty()
                : repository.placement(placementCode.trim().toUpperCase(java.util.Locale.ROOT));
    }

    private static int slots(int limit) {
        return Math.max(1, Math.min(MAX_SLOTS, limit));
    }

    private List<AdSlot> eligibleAds(Placement placement, Viewer viewer, int slots) {
        UUID viewerId = viewer.userId();
        List<EligibleRow> rows = repository.eligible(placement, viewer, slots, null, null);
        Map<UUID, List<AssetView>> assets = new HashMap<>(
                repository.assetsFor(rows.stream().map(EligibleRow::creativeId).toList()));
        for (EligibleRow r : rows) {
            assets.put(r.creativeId(), withSourceMedia(r, assets.getOrDefault(r.creativeId(), List.of())));
        }
        // The source is eligible for this viewer (ad_promoted_source_visible), so its media may be served too.
        Map<UUID, String> urls = assetUrls.resolve(assets.values().stream().flatMap(List::stream)
                .map(AssetView::mediaId).toList());
        Map<UUID, String> names = advertiserNames(rows);
        List<AdSlot> result = new ArrayList<>();
        for (EligibleRow r : rows) {
            List<AdAsset> slotAssets = assets.getOrDefault(r.creativeId(), List.of()).stream()
                    .map(a -> new AdAsset(a.mediaId(), a.role(), a.displayOrder(), urls.get(a.mediaId())))
                    .toList();
            UUID token = repository.insertServe(r.campaignId(), r.creativeId(), placement.id(),
                    viewer.community().id(), viewerId, isSelfTraffic(viewerId, r), SERVE_TOKEN_TTL);
            result.add(new AdSlot(token, r.campaignId(), r.creativeId(), placement.code(),
                    viewer.community().id(), r.format(), names.get(r.campaignId()), r.headline(),
                    r.primaryText(), r.description(), r.ctaCode(), r.ctaLabel(), r.ctaUrl(), r.sourceType(),
                    r.sourceId(), slotAssets, r.attributes(), engagementPost(r)));
        }
        return result;
    }

    // ------------------------------------------------------------------ counting

    @Override
    @Transactional
    public DeliveryResult recordImpression(UUID viewerId, DeliveryRef ref) {
        return record(viewerId, ref, false);
    }

    @Override
    @Transactional
    public DeliveryResult recordClick(UUID viewerId, DeliveryRef ref) {
        return record(viewerId, ref, true);
    }

    private DeliveryResult record(UUID viewerId, DeliveryRef ref, boolean click) {
        if (viewerId == null || ref == null || ref.serveToken() == null) return NOT_COUNTED;
        // The serve row, not the client, says what was shown to whom. Locking it makes
        // concurrent replays of one token count at most once.
        Optional<AdsRepository.ServeRow> found = repository.lockServe(ref.serveToken(), viewerId);
        if (found.isEmpty()) return NOT_COUNTED;
        AdsRepository.ServeRow serve = found.get();
        if (serve.expired() || serve.selfTraffic()) return NOT_COUNTED;
        if (click ? serve.clickCounted() : serve.impressionCounted()) return NOT_COUNTED;
        if (!matches(ref, serve)) return NOT_COUNTED;
        Optional<Placement> placement = repository.placement(serve.placementCode());
        Optional<Viewer> viewer = viewer(viewerId, serve.communityId());
        if (placement.isEmpty() || viewer.isEmpty()) return NOT_COUNTED;
        // Eligibility is checked before taking the campaign lock, so requests that will not
        // count cannot hold up delivery for everyone else.
        if (repository.eligible(placement.get(), viewer.get(), 1, serve.campaignId(),
                serve.creativeId()).isEmpty()) {
            return NOT_COUNTED;
        }
        // Lock so concurrent deliveries for one campaign serialise their spend arithmetic.
        Optional<CampaignRow> locked = repository.campaign(serve.campaignId(), true);
        if (locked.isEmpty()) return NOT_COUNTED;
        CampaignRow c = locked.get();
        int impressions = 0;
        int clicks = 0;
        int invalidClicks = 0;
        boolean billable;
        if (click) {
            int[] counter = repository.countClick(c.id(), viewerId, c.frequencyCapWindowHours());
            clicks = 1;
            billable = serve.impressionCounted() && counter[0] == 1 && counter[1] > 0;
            if (!billable) invalidClicks = 1;
            repository.markServeClick(serve.id());
            if (billable) {
                // Only valid clicks can lead to a click-through conversion (AdConversionService).
                repository.recordClickForAttribution(c.id(), serve.creativeId(), placement.get().id(),
                        viewer.get().community().id(), viewerId);
            }
        } else {
            int cap = c.frequencyCapCount() == null ? DEFAULT_COUNTED_IMPRESSIONS_PER_DAY : c.frequencyCapCount();
            if (!repository.countImpression(c.id(), viewerId, c.frequencyCapWindowHours(), cap)) {
                return NOT_COUNTED;
            }
            impressions = 1;
            billable = true;
            repository.markServeImpression(serve.id());
        }
        boolean unit = billable && (("CPM".equals(c.chargeModel()) && !click)
                || ("CPC".equals(c.chargeModel()) && click));
        long units = c.billableUnits() + (unit ? 1 : 0);
        long spend = spendFor(c, units);
        long cost = spend - c.totalSpendMinor();
        repository.applyDelivery(c.id(), impressions, clicks, units, spend);
        repository.addMetric(c.id(), serve.creativeId(), placement.get().id(), viewer.get().community().id(),
                c.timezone(), c.currencyCode(), impressions, clicks, invalidClicks, cost);
        if (!"FLAT".equals(c.chargeModel())) {
            CampaignRow after = repository.campaign(c.id(), false).orElseThrow();
            if (access.available(after) == 0) {
                repository.context(null, "SYSTEM", "BUDGET_EXHAUSTED");
                repository.setStatus(c.id(), "BUDGET_EXHAUSTED");
            }
        }
        return new DeliveryResult(true, unit);
    }

    /** Optional client-reported fields, when present, must agree with the serve. */
    private static boolean matches(DeliveryRef ref, AdsRepository.ServeRow serve) {
        return (ref.campaignId() == null || ref.campaignId().equals(serve.campaignId()))
                && (ref.creativeId() == null || ref.creativeId().equals(serve.creativeId()))
                && (ref.communityId() == null || ref.communityId().equals(serve.communityId()))
                && (ref.placementCode() == null
                        || ref.placementCode().trim().equalsIgnoreCase(serve.placementCode()));
    }

    /** The advertiser, or a member of the advertising business, viewing their own ad. */
    private boolean isSelfTraffic(UUID viewerId, EligibleRow r) {
        if (viewerId.equals(r.individualUserId())) return true;
        return r.businessAccountId() != null && businesses.isActiveMember(viewerId, r.businessAccountId());
    }

    /** Accrued spend for cumulative billable units; floor keeps the total exact over time. */
    static long spendFor(CampaignRow c, long units) {
        return switch (c.chargeModel()) {
            case "CPM" -> Math.multiplyExact(units, c.bidAmountMinor()) / 1000;
            case "CPC" -> Math.multiplyExact(units, c.bidAmountMinor());
            default -> c.totalSpendMinor();
        };
    }

    // ------------------------------------------------------------------ preferences

    public boolean interestTargetingOptIn(UUID userId) {
        return repository.interestOptIn(userId);
    }

    @Transactional
    public boolean setInterestTargetingOptIn(UUID userId, boolean optIn) {
        repository.setInterestOptIn(userId, optIn);
        return optIn;
    }

    // ------------------------------------------------------------------ helpers

    /**
     * The viewer's browsing context: the requested (or active) community, which the
     * viewer must be able to access, plus their country and opted-in interests.
     */
    private Optional<Viewer> viewer(UUID viewerId, UUID communityId) {
        if (viewerId == null) return Optional.empty();
        UUID cid = communityId != null ? communityId : community.activeCommunityId(viewerId).orElse(null);
        if (cid == null || !community.canAccess(viewerId, cid)) return Optional.empty();
        Optional<CommunityGeo> geo = repository.activeCommunity(cid);
        if (geo.isEmpty()) return Optional.empty();
        UUID country = identity.profileSummary(viewerId).map(IdentityApi.ProfileSummary::currentCountryId)
                .orElse(null);
        List<UUID> interests = repository.interestOptIn(viewerId) ? repository.viewerInterests(viewerId) : List.of();
        return Optional.of(new Viewer(viewerId, country, geo.get(), interests));
    }

    private Map<UUID, String> advertiserNames(List<EligibleRow> rows) {
        Map<UUID, UUID> userByCampaign = rows.stream().filter(r -> r.individualUserId() != null)
                .collect(Collectors.toMap(EligibleRow::campaignId, EligibleRow::individualUserId, (a, b) -> a));
        Map<UUID, String> userNames = identity.profileSummaries(userByCampaign.values()).stream()
                .collect(Collectors.toMap(IdentityApi.ProfileSummary::id,
                        p -> p.displayName() == null ? p.username() : p.displayName(), (a, b) -> a));
        return rows.stream().collect(Collectors.toMap(EligibleRow::campaignId, r -> {
            if (r.businessAccountId() != null) {
                return businesses.accountSummary(r.businessAccountId())
                        .map(BusinessAccountsApi.BusinessAccountSummary::accountName).orElse("Sponsored");
            }
            return Optional.ofNullable(userNames.get(r.individualUserId())).orElse("Sponsored");
        }, (a, b) -> a));
    }

    /**
     * The post id the viewer's like/comment/share/save actions attach to: the
     * dedicated creative's hidden backing post, else the boosted feed post.
     */
    private UUID engagementPost(EligibleRow r) {
        if (r.feedPostId() != null) return r.feedPostId();
        return "FEED_POST".equals(r.sourceType()) ? r.sourceId() : null;
    }

    /**
     * Promoted content without its own image or logo borrows the source's cover image
     * and logo, so a promoted listing never renders as a text-only card when it has photos.
     */
    private List<AssetView> withSourceMedia(EligibleRow r, List<AssetView> own) {
        if (r.sourceType() == null) return own;
        boolean hasImage = own.stream().anyMatch(a -> IMAGE_ROLES.contains(a.role()));
        boolean hasLogo = own.stream().anyMatch(a -> "LOGO".equals(a.role()));
        if (hasImage && hasLogo) return own;
        AdsRepository.SourceMedia source = repository.sourceMedia(r.sourceType(), r.sourceId());
        List<AssetView> result = new ArrayList<>(own);
        int next = own.stream().mapToInt(AssetView::displayOrder).max().orElse(-1) + 1;
        if (!hasImage && source.coverMediaId() != null) {
            result.add(new AssetView(source.coverMediaId(), "PRIMARY_IMAGE", next++, null));
        }
        if (!hasLogo && source.logoMediaId() != null) {
            result.add(new AssetView(source.logoMediaId(), "LOGO", next, null));
        }
        return result;
    }
}
