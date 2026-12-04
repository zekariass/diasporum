package com.diasporum.backend.billing;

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

    /** Marks successful usage reversed and restores any associated finite grant. */
    void reverseUsage(UUID usageRecordId, UUID actorUserId, String reason);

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
