package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.ads.internal.domain.AdModels.AssetView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeView;
import com.diasporum.backend.media.MediaApi;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Signed download URLs for ad assets. Callers own the authorization decision
 * (advertiser/admin on their campaign, or a viewer the ad is eligible for).
 */
@Component
public class AdAssetUrls {

    private final MediaApi media;

    public AdAssetUrls(MediaApi media) {
        this.media = media;
    }

    /**
     * URLs for the given assets. One unusable asset (not READY, deleted, storage
     * disabled) is left out instead of blanking every other image in the batch.
     */
    public Map<UUID, String> resolve(Collection<UUID> mediaIds) {
        List<UUID> ids = mediaIds.stream().filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) return Map.of();
        try {
            return media.authorizedDownloadUrls(ids);
        } catch (RuntimeException batchFailed) {
            Map<UUID, String> result = new HashMap<>();
            for (UUID id : new LinkedHashSet<>(ids)) {
                try {
                    String url = media.authorizedDownloadUrl(id);
                    if (url != null) result.put(id, url);
                } catch (RuntimeException ignored) {
                    // rendered without this asset
                }
            }
            return result;
        }
    }

    public CampaignView withUrls(CampaignView v) {
        if (v.creatives() == null || v.creatives().isEmpty()) return v;
        Map<UUID, String> urls = resolve(v.creatives().stream()
                .flatMap(c -> c.assets().stream()).map(AssetView::mediaId).toList());
        return new CampaignView(v.id(), v.individualUserId(), v.businessAccountId(), v.name(),
                v.description(), v.campaignKind(), v.objective(), v.pricingModel(), v.chargeModel(),
                v.bidAmountMinor(), v.currencyCode(), v.fixedFeeAmountMinor(), v.budgetLimitMinor(),
                v.dailyBudgetLimitMinor(), v.startsAt(), v.endsAt(), v.timezone(), v.frequencyCapCount(),
                v.frequencyCapWindowHours(), v.status(), v.rejectionReason(), v.totalImpressions(),
                v.totalClicks(), v.totalSpendMinor(), v.fundedMinor(), v.availableMinor(), v.createdAt(),
                v.updatedAt(), v.placements(), v.targets(),
                v.creatives().stream().map(c -> withUrls(c, urls)).toList(), v.benefitFeatureKey());
    }

    public CreativeView withUrls(CreativeView c) {
        return withUrls(c, resolve(c.assets().stream().map(AssetView::mediaId).toList()));
    }

    private static CreativeView withUrls(CreativeView c, Map<UUID, String> urls) {
        return new CreativeView(c.id(), c.campaignId(), c.name(), c.creativeType(), c.format(), c.headline(),
                c.primaryText(), c.description(), c.callToActionCode(), c.callToActionUrl(), c.languageCode(),
                c.attributes(), c.status(), c.rejectionReason(),
                c.assets().stream().map(a -> new AssetView(a.mediaId(), a.role(), a.displayOrder(),
                        urls.get(a.mediaId()))).toList(),
                c.sourceType(), c.sourceId());
    }
}
