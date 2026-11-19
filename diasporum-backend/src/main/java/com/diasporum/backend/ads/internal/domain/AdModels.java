package com.diasporum.backend.ads.internal.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Ads module request and view models. Money is in minor units of the campaign currency. */
public final class AdModels {
    private AdModels() {
    }

    public record CampaignInput(UUID businessAccountId, String name, String description,
            String campaignKind, String objective, String pricingModel, String chargeModel,
            Long bidAmountMinor, String currencyCode, Long fixedFeeAmountMinor,
            Long budgetLimitMinor, Long dailyBudgetLimitMinor, Instant startsAt, Instant endsAt,
            String timezone, Integer frequencyCapCount, Integer frequencyCapWindowHours,
            List<String> placements, List<TargetInput> targets) {
    }

    /** {@code id} is the community, country or interest id, per {@code dimension}. */
    public record TargetInput(String dimension, String mode, UUID id) {
    }

    public record CreativeInput(String name, String creativeType, String format, String headline,
            String primaryText, String description, String callToActionCode,
            String callToActionUrl, String languageCode, Map<String, Object> attributes,
            List<AssetInput> assets, SourceInput source) {
    }

    public record AssetInput(UUID mediaId, String role) {
    }

    public record SourceInput(String type, UUID id) {
    }

    public record CampaignView(UUID id, UUID individualUserId, UUID businessAccountId, String name,
            String description, String campaignKind, String objective, String pricingModel,
            String chargeModel, Long bidAmountMinor, String currencyCode, Long fixedFeeAmountMinor,
            Long budgetLimitMinor, Long dailyBudgetLimitMinor, Instant startsAt, Instant endsAt,
            String timezone, Integer frequencyCapCount, Integer frequencyCapWindowHours,
            String status, String rejectionReason, long totalImpressions, long totalClicks,
            long totalSpendMinor, long fundedMinor, long availableMinor, Instant createdAt,
            Instant updatedAt, List<String> placements, List<TargetView> targets,
            List<CreativeView> creatives) {
    }

    public record TargetView(UUID id, String dimension, String mode, UUID communityId,
            UUID countryId, UUID interestId) {
    }

    public record CreativeView(UUID id, UUID campaignId, String name, String creativeType,
            String format, String headline, String primaryText, String description,
            String callToActionCode, String callToActionUrl, String languageCode,
            Map<String, Object> attributes, String status, String rejectionReason,
            List<AssetView> assets, String sourceType, UUID sourceId) {
    }

    /** {@code url} is a short-lived signed download URL; null when the asset cannot be served. */
    public record AssetView(UUID mediaId, String role, int displayOrder, String url) {
    }

    public record MetricRow(LocalDate date, UUID creativeId, String placementCode, UUID communityId,
            long impressions, long clicks, long invalidClicks, long costMinor) {
    }

    public record PlacementView(String code, String name, String surface, String format) {
    }

    public record CallToActionView(String code, String label) {
    }

    public record LedgerEntryView(UUID id, String entryType, long amountMinor, String currencyCode,
            String reference, String reason, Instant createdAt) {
    }

    /** Campaign row fields needed by services (no joins). */
    public record CampaignRow(UUID id, UUID individualUserId, UUID businessAccountId, String status,
            String pricingModel, String chargeModel, Long bidAmountMinor, String currencyCode,
            Long fixedFeeAmountMinor, Long budgetLimitMinor, Instant startsAt, Instant endsAt,
            String timezone, Integer frequencyCapCount, Integer frequencyCapWindowHours,
            long totalImpressions, long totalClicks, long billableUnits, long totalSpendMinor) {
    }

    public record CreativeRow(UUID id, UUID campaignId, String creativeType, String format,
            String status, String headline) {
    }
}
