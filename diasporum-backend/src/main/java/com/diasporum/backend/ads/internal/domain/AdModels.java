package com.diasporum.backend.ads.internal.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Ads module request and view models. Money is in minor units of the campaign currency. */
public final class AdModels {
    public static final String FREE_BOOST = "POST_BOOST_FREE";

    private AdModels() {
    }

    /**
     * Campaign save payload. {@code bidAmountMinor}, {@code currencyCode} and
     * {@code fixedFeeAmountMinor} are never read from the client: the server resolves
     * them from the advertiser's rate card (docs/ads/rate-card-pricing.md) and the
     * normalized record carries the snapshot values into persistence.
     */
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
            List<CreativeView> creatives, String benefitFeatureKey) {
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

    /**
     * One daily metrics row. {@code conversions} are click-through conversions attributed to
     * this creative/placement/community on the day they happened (campaign timezone); see
     * {@code AdConversionService} for the definition. Never says who converted.
     */
    public record MetricRow(LocalDate date, UUID creativeId, String placementCode, UUID communityId,
            long impressions, long clicks, long invalidClicks, long costMinor, long conversions) {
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
            long totalImpressions, long totalClicks, long billableUnits, long totalSpendMinor,
            String benefitFeatureKey, UUID benefitUsageId, UUID boostPackId) {

        /** A plan benefit pays for all of it, so what was granted cannot be changed afterwards. */
        public boolean freeBoost() {
            return FREE_BOOST.equals(benefitFeatureKey);
        }
    }

    public record CreativeRow(UUID id, UUID campaignId, String creativeType, String format,
            String status, String headline, UUID feedPostId) {
    }

    // ------------------------------------------------------------------ boosts

    /** {@code audience} is COMMUNITY, ORIGIN or COUNTRY, seen from the post's own community. */
    public record BoostInput(UUID postId, String audience, boolean free, Long budgetMinor, Integer days,
            UUID packId) {

        public BoostInput(UUID postId, String audience, boolean free, Long budgetMinor, Integer days) {
            this(postId, audience, free, budgetMinor, days, null);
        }
    }

    /** Views and days sold as one App Store / Google Play product, which carries the price. */
    public record BoostPackView(UUID id, int views, int days, String storeProductId, boolean active) {
    }

    public record BoostPackInput(int views, int days, String storeProductId, boolean active) {
    }

    /** {@code communities} counts the active communities the audience covers. */
    public record BoostAudience(String key, String name, long communities, long members) {
    }

    /** A member's free boosts; {@code remaining} is null when unlimited. */
    public record FreeBoostView(boolean included, Long remaining, Long limit, int views, int days) {
    }

    /** {@code payWith}: STORE (choose one of {@code packs}), LOCAL (choose a budget) or null. */
    public record BoostOptions(UUID postId, String communityName, List<BoostAudience> audiences,
            Long rateMinor, String currencyCode, boolean paidAvailable, FreeBoostView free,
            UUID runningCampaignId, String payWith, List<BoostPackView> packs) {
    }

    // ------------------------------------------------------------------ self-serve funding

    /**
     * How the advertiser can fund a campaign in the app. {@code fundable} is false with a
     * machine {@code reason} when they cannot (campaign state, already funded, no payment
     * method for the currency in their billing country). A FLAT campaign must be paid in full
     * ({@code minAmountMinor == maxAmountMinor}); a prepaid budget accepts any amount up to
     * what the budget limit still needs. {@code payWith} STORE means buying one of
     * {@code packs} through the app store instead of paying an amount.
     */
    public record FundingView(UUID campaignId, String status, String chargeModel, String currencyCode,
            long fundedMinor, long amountDueMinor, long minAmountMinor, long maxAmountMinor, boolean fundable,
            String reason, List<FundingMethodView> methods, String payWith, List<BoostPackView> packs) {
    }

    public record FundingMethodView(String providerKey, String displayName, List<String> methods,
            boolean requiresManualVerification) {
    }

    /** Advertiser deposit request; the price is never client-supplied, only the amount to add. */
    public record DepositRequest(Long amountMinor, String providerKey, String method, String payerPhone,
            String idempotencyKey, UUID packId) {

        public DepositRequest(Long amountMinor, String providerKey, String method, String payerPhone,
                String idempotencyKey) {
            this(amountMinor, providerKey, method, payerPhone, idempotencyKey, null);
        }
    }

    /**
     * What the app must do next to complete a deposit: open {@code details.paymentUrl}
     * (REQUIRES_ACTION), follow transfer {@code instructions} and submit a proof (PENDING), or
     * nothing (SUCCEEDED). {@code paymentId} drives the billing confirm/proof endpoints.
     */
    public record DepositCheckoutView(UUID depositId, UUID paymentId, UUID campaignId, long amountMinor,
            String currencyCode, String providerKey, String status, String instructions,
            Map<String, Object> details) {
    }

    /**
     * One of the caller's in-app deposits. {@code status}: PAID (on the ledger),
     * AWAITING_PAYMENT, AWAITING_VERIFICATION (transfer proof under review), PROOF_REJECTED
     * (resubmit), or FAILED.
     */
    public record DepositView(UUID depositId, UUID paymentId, UUID campaignId, String campaignName,
            long amountMinor, String currencyCode, String providerKey, boolean requiresManualVerification,
            String status, String rejectionReason, Instant createdAt, Instant paidAt) {
    }

    // ------------------------------------------------------------------ rate cards

    /** One rate-card row as resolved for a charge model (no joins). */
    public record RateCardRow(UUID id, UUID countryId, String chargeModel, long rateMinor,
            String currencyCode) {
    }

    /** Admin list/detail row; {@code countryName} is null for the global default. */
    public record RateCardView(UUID id, UUID countryId, String countryName, String chargeModel,
            long rateMinor, String currencyCode, boolean active, Instant createdAt, Instant updatedAt) {
    }

    /** Admin create payload; null {@code countryId} writes the global default row. */
    public record RateCardInput(UUID countryId, String chargeModel, Long rateMinor, String currencyCode) {
    }

    /** Admin update payload; the country+charge-model identity of a row is immutable. */
    public record RateCardUpdate(Long rateMinor, Boolean active) {
    }

    /** One charge model in the advertiser's pricing offer. */
    public record PricingRateView(String chargeModel, long rateMinor, String currencyCode) {
    }

    /**
     * What the advertiser's market charges, resolved for their country of residence
     * with the global default filling gaps per charge model. Models without a rate
     * are absent — the editor hides the corresponding pricing options.
     */
    public record PricingOfferView(UUID countryId, String countryName, List<PricingRateView> rates) {
    }
}
