package com.diasporum.backend.ads;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Sponsored-slot delivery for feed and marketplace surfaces.
 *
 * <p>Callers ask for eligible ads for one placement in the community the viewer is
 * browsing, render them labelled as sponsored, and report impressions and clicks
 * back. Eligibility (schedule, review, budget, targeting, frequency cap, blocks and
 * promoted-content visibility) is decided here; callers never filter ads themselves.
 */
public interface AdsApi {

    /**
     * Ads currently eligible for {@code placementCode} for this viewer browsing
     * {@code communityId} (the viewer's active community when null). Empty when the
     * viewer cannot access the community or the placement is unknown or inactive.
     * At most one creative per campaign; {@code limit} is clamped to 1..5.
     */
    List<AdSlot> eligibleAds(UUID viewerId, String placementCode, UUID communityId, int limit);

    /**
     * Counts an impression only for an unexpired serve token issued to this viewer,
     * at most once per token, when the ad is still eligible and the viewer's cap allows
     * it. The advertiser's own traffic is never counted.
     */
    DeliveryResult recordImpression(UUID viewerId, DeliveryRef ref);

    /**
     * Counts a click for a serve token issued to this viewer, at most once per token.
     * It is billable (CPC) only for the viewer's first click in the current window and
     * only after the same serve's impression was counted; other clicks are recorded as
     * invalid.
     */
    DeliveryResult recordClick(UUID viewerId, DeliveryRef ref);

    /**
     * What the client reports back. Only {@code serveToken} is trusted; the other
     * fields are informational and must match the serve.
     */
    record DeliveryRef(UUID serveToken, UUID campaignId, UUID creativeId, String placementCode,
            UUID communityId) {
    }

    record DeliveryResult(boolean counted, boolean billable) {
    }

    record AdSlot(UUID serveToken, UUID campaignId, UUID creativeId, String placementCode, UUID communityId,
            String format, String advertiserName, String headline, String primaryText,
            String description, String callToActionCode, String callToActionLabel,
            String callToActionUrl, String sourceType, UUID sourceId, List<AdAsset> assets,
            Map<String, Object> attributes, UUID engagementPostId) {
    }

    record AdAsset(UUID mediaId, String role, int displayOrder, String url) {
    }
}
