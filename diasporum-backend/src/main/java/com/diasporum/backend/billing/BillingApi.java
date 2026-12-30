package com.diasporum.backend.billing;

import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Public provider-neutral entitlement and idempotent usage operations. */
public interface BillingApi {

    /** Consumes one configured feature unit or throws an entitlement/quota error. */
    void consumePersonalFeature(UUID userId, String featureKey, String idempotencyKey);

    /**
     * Atomically consumes one personal-plan quota unit. Missing, disabled or
     * incompletely configured entitlements fail closed. Repeating an operation
     * with the same idempotency key returns its original success without
     * consuming another unit.
     */
    EntitlementDecision consumePersonalQuota(UUID userId, String featureKey,
            String targetType, UUID targetId, String idempotencyKey);

    /**
     * Atomically consumes one configured entitlement. Repeating the same
     * idempotency key is safe. NOT_CONFIGURED lets a feature follow its
     * approved rollout behavior without inventing a grant or payment flow.
     */
    ConsumptionResult consume(UUID userId, UUID businessAccountId,
            String featureKey, String targetType, UUID targetId,
            String idempotencyKey);

    /**
     * Feature-generic entitlement consumption with explicit quantities.
     * Grants take precedence over subscription allowances and a replayed
     * idempotency key returns the original usage record. Denials raise
     * ResponseStatusException instead of returning a result.
     * Exactly one of {@code userId} and {@code businessAccountId} is required.
     */
    QuotaConsumption consume(ConsumptionCommand command);

    /** Non-mutating, server-side decision for confirmation and insufficient-credit UX. */
    ActionEligibility previewPersonalFeature(UUID userId, String featureKey,
            String targetType, UUID targetId);

    /**
     * Non-mutating counterpart of {@link #consume(ConsumptionCommand)} for a
     * personal ({@code userId}) or business ({@code businessAccountId})
     * account — exactly one is required. Reports whether {@code quantity}
     * units could be consumed now, and the remaining credit-grant balance or
     * plan quota. Never consumes, and never throws for a missing or disabled
     * configuration (that is a denial with ENTITLEMENT_NOT_CONFIGURED).
     */
    ActionEligibility preview(UUID userId, UUID businessAccountId, String featureKey,
            String targetType, UUID targetId, long quantity);

    /**
     * True when the user currently holds a paid personal subscription in good
     * standing: status ACTIVE or TRIALING, on a non-free PERSONAL plan, and not
     * past its current period end. PAST_DUE, PAUSED, CANCELED, EXPIRED and
     * INCOMPLETE subscriptions are not premium. Credit grants never count.
     */
    boolean hasActivePremium(UUID userId);

    /**
     * Whether the user's current plan includes a feature, with its limit and settings. A paid
     * plan counts only while in good standing (see {@link #hasActivePremium}); otherwise the
     * FREE plan answers. Never consumes and never throws: unknown features are not included.
     */
    FeatureAccess personalAccess(UUID userId, String featureKey);

    /** {@link #personalAccess} for a business account; without a paid plan BUSINESS_FREE answers. */
    FeatureAccess businessAccess(UUID businessAccountId, String featureKey);

    /** Of these users, the ones whose Premium badge others may see (included in the plan, not hidden). */
    Set<UUID> premiumBadgeHolders(Collection<UUID> userIds);

    /** Marks successful usage reversed and restores any associated finite grant. */
    void reverseUsage(UUID usageRecordId, UUID actorUserId, String reason);

    /** @param limit null means no limit; meaningless while not {@code included} */
    record FeatureAccess(boolean included, Long limit, Map<String, Object> config) {

        public static final FeatureAccess NONE = new FeatureAccess(false, null, Map.of());

        public int setting(String name, int fallback) {
            return config.get(name) instanceof Number n && n.intValue() > 0 ? n.intValue() : fallback;
        }
    }

    record ActionEligibility(boolean allowed, boolean chargeRequired,
            boolean consumptionRequired, long quantity, Long remainingFreeQuota,
            Long availableCredits, String source, String reason) {

        public static ActionEligibility denied(String reason) {
            return new ActionEligibility(false, false, false, 1,
                    null, null, "NONE", reason);
        }
    }

    record ConsumptionCommand(UUID userId, UUID businessAccountId,
            String featureKey, long quantity, String targetType, UUID targetId,
            String idempotencyKey) {
    }

    record QuotaConsumption(UUID usageRecordId, boolean alreadyConsumed) {
    }

    record EntitlementDecision(boolean allowed, String reason,
            long remaining) {
    }

    enum ConsumptionResult {
        CONSUMED,
        ALREADY_CONSUMED,
        NOT_CONFIGURED,
        ENTITLEMENT_REQUIRED
    }
}
