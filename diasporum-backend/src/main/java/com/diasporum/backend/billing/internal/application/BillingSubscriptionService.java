package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.internal.domain.BillingModels.PriceOption;
import com.diasporum.backend.billing.internal.domain.BillingModels.SubscriptionView;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.CountryBillingRepository;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Subscription lifecycle: activation, prepaid renewal, arrangement switching
 * and expiry.
 *
 * <p>This service only decides <em>when a plan applies and until when</em>. It
 * never touches entitlement resolution: the rows it writes are read by the
 * existing provider-neutral resolver, which is why a plan grants identical
 * entitlements however it was paid for.
 *
 * <p>Two invariants shape every transition:
 * <ul>
 *   <li>A prepaid subscription is never auto-converted to recurring. A country
 *       enabling recurring billing changes nothing for existing subscribers;
 *       only a deliberate purchase of a recurring option switches them, and
 *       even then the time they already paid for is carried over.</li>
 *   <li>At most one subscription per owner may be live, enforced by the
 *       pre-existing partial unique indexes. A row taking over from another
 *       supersedes it first, in the same transaction.</li>
 * </ul>
 */
@Service
public class BillingSubscriptionService {

    private final BillingPurchaseRepository purchases;
    private final CountryBillingRepository config;

    public BillingSubscriptionService(BillingPurchaseRepository purchases,
            CountryBillingRepository config) {
        this.purchases = purchases;
        this.config = config;
    }

    public Optional<SubscriptionView> currentSubscription(UUID userId) {
        return purchases.liveSubscription(userId);
    }

    /**
     * The price option that paid for the current term, as it was sold; empty for
     * grants and rows with no order behind them.
     */
    public Optional<PriceOption> purchasedPrice(SubscriptionView subscription) {
        return Optional.ofNullable(subscription.sourceOrderId())
                .flatMap(purchases::order)
                .map(BillingPurchaseRepository.PaidOrder::planPriceId)
                .flatMap(config::purchasedPriceById);
    }

    /**
     * Applies a settled payment to its subscription. Idempotent: replaying a
     * confirmation for an already-paid order changes nothing, which matters
     * because both a provider callback and an admin verifying a payment proof
     * can reach this path.
     *
     * @return the subscription as it stands after the transition
     */
    @Transactional
    public SubscriptionView activateFromPaidOrder(UUID orderId, String providerBillingId) {
        var order = purchases.order(orderId).orElseThrow(
                () -> error(HttpStatus.NOT_FOUND, "BILLING_ORDER_NOT_FOUND"));
        if (!"PAID".equals(order.status())) {
            throw error(HttpStatus.CONFLICT, "BILLING_ORDER_NOT_PAID");
        }
        UUID subscriptionId = order.subscriptionId();
        if (subscriptionId == null) {
            throw error(HttpStatus.CONFLICT, "BILLING_ORDER_HAS_NO_SUBSCRIPTION");
        }
        PriceOption price = order.planPriceId() == null ? null
                : config.purchasedPriceById(order.planPriceId()).orElse(null);
        if (price == null) {
            throw error(HttpStatus.CONFLICT, "BILLING_ORDER_PRICE_UNRESOLVED");
        }
        var subscription = purchases.subscription(subscriptionId).orElseThrow(
                () -> error(HttpStatus.NOT_FOUND, "BILLING_SUBSCRIPTION_NOT_FOUND"));

        Term term = Term.of(price);
        if ("INCOMPLETE".equals(subscription.status())) {
            return activateNewTerm(order.userId(), subscription, term, price, orderId,
                    providerBillingId);
        }
        if (isLive(subscription.status())) {
            return extendExistingTerm(subscription, term, orderId);
        }
        // EXPIRED or CANCELED. Checkout targets a lapsed subscriber's purchase
        // at a fresh row, so this is the late-confirmation case: the row was
        // retired between checkout and payment (an expired hold, or an
        // arrangement switch that landed first). Starting a new term on it is
        // still correct — the customer paid for one.
        return activateNewTerm(order.userId(), subscription, term, price, orderId,
                providerBillingId);
    }

    /**
     * Activates a subscription that is not yet live, superseding whatever was
     * live for the same owner. Unexpired time on the superseded row is carried
     * into the new term: one for one when the plan is the same (an arrangement
     * switch costs the subscriber nothing), converted by value when the plan
     * changes (PAY-P1-2: a cheap year must not turn into a year of a dearer plan).
     */
    private SubscriptionView activateNewTerm(UUID userId, SubscriptionView subscription,
            Term term, PriceOption newPrice, UUID orderId, String providerBillingId) {
        var superseded = purchases.liveSubscription(userId)
                .filter(live -> !live.id().equals(subscription.id()));
        java.time.Instant anchor = null;
        if (superseded.isPresent()) {
            var previous = superseded.get();
            anchor = carriedOverAnchor(userId, previous, subscription, newPrice);
            // Remove the previous row from the one-live-subscription index
            // before the new row enters it.
            purchases.supersede(previous.id());
            purchases.audit(userId, "BILLING_SUBSCRIPTION_SUPERSEDED", "BILLING_SUBSCRIPTION",
                    previous.id(), json("replacedBy", subscription.id().toString(),
                            "previousArrangement", previous.billingArrangement(),
                            "newArrangement", subscription.billingArrangement()));
        }
        purchases.activateTerm(subscription.id(), term.years(), term.months(), anchor,
                orderId, providerBillingId);
        purchases.audit(userId, "BILLING_SUBSCRIPTION_ACTIVATED", "BILLING_SUBSCRIPTION",
                subscription.id(), json("arrangement", subscription.billingArrangement(),
                        "orderId", orderId.toString(), "planKey", subscription.planKey()));
        return reload(subscription.id());
    }

    /**
     * Where the new term starts counting from. Same plan: the old period end. Different
     * plan: now plus the remaining time scaled by the ratio of the two plans' daily prices
     * (an upgrade gets proportionally less time, a downgrade more). When the old price
     * cannot be compared (missing, free, other currency) nothing is carried over and the
     * case is audited so support can credit the customer.
     */
    private java.time.Instant carriedOverAnchor(UUID userId, SubscriptionView previous,
            SubscriptionView next, PriceOption newPrice) {
        java.time.Instant now = java.time.Instant.now();
        java.time.Instant end = previous.currentPeriodEnd();
        if (end == null || !end.isAfter(now)) {
            return null;
        }
        if (previous.planId().equals(next.planId())) {
            return end;
        }
        PriceOption oldPrice = previous.sourceOrderId() == null ? null
                : purchases.order(previous.sourceOrderId())
                        .map(BillingPurchaseRepository.PaidOrder::planPriceId)
                        .flatMap(config::purchasedPriceById).orElse(null);
        java.math.BigDecimal oldPerDay = perDay(oldPrice);
        java.math.BigDecimal newPerDay = perDay(newPrice);
        if (oldPerDay == null || newPerDay == null
                || !oldPrice.currencyCode().equals(newPrice.currencyCode())) {
            purchases.audit(userId, "BILLING_PLAN_SWITCH_VALUE_NOT_CONVERTED", "BILLING_SUBSCRIPTION",
                    previous.id(), json("remainingUntil", end.toString(), "replacedBy", next.id().toString()));
            return null;
        }
        long remaining = java.time.Duration.between(now, end).getSeconds();
        long converted = java.math.BigDecimal.valueOf(remaining).multiply(oldPerDay)
                .divide(newPerDay, 0, java.math.RoundingMode.DOWN).longValue();
        purchases.audit(userId, "BILLING_PLAN_SWITCH_VALUE_CONVERTED", "BILLING_SUBSCRIPTION",
                previous.id(), json("remainingSeconds", Long.toString(remaining),
                        "convertedSeconds", Long.toString(converted), "replacedBy", next.id().toString()));
        return now.plusSeconds(converted);
    }

    /** Price per day of a measurable paid term, or null when it cannot be compared. */
    private static java.math.BigDecimal perDay(PriceOption price) {
        if (price == null || price.amount() == null || price.amount().signum() <= 0) {
            return null;
        }
        Term t;
        try {
            t = Term.of(price);
        } catch (RuntimeException e) {
            return null;
        }
        int days = t.years() * 365 + t.months() * 30;
        return days <= 0 ? null
                : price.amount().divide(java.math.BigDecimal.valueOf(days), 10, java.math.RoundingMode.HALF_UP);
    }

    /** A renewal of the same prepaid subscription: one row, many terms. */
    private SubscriptionView extendExistingTerm(SubscriptionView subscription, Term term,
            UUID orderId) {
        if (!subscription.prepaid()) {
            // A live recurring subscription is renewed by its provider, not by
            // an order the platform settles.
            throw error(HttpStatus.CONFLICT, "BILLING_SUBSCRIPTION_NOT_PREPAID");
        }
        purchases.extendTerm(subscription.id(), term.years(), term.months(), orderId);
        purchases.audit(subscription.userId(), "BILLING_SUBSCRIPTION_RENEWED",
                "BILLING_SUBSCRIPTION", subscription.id(),
                json("orderId", orderId.toString(), "planKey", subscription.planKey()));
        return reload(subscription.id());
    }

    /**
     * Marks elapsed prepaid terms EXPIRED. Recurring subscriptions are left
     * alone: their provider drives PAST_DUE and cancellation through webhooks.
     */
    @Transactional
    public int expireElapsedPrepaidTerms() {
        return purchases.expireElapsedPrepaidTerms();
    }

    private SubscriptionView reload(UUID subscriptionId) {
        return purchases.subscription(subscriptionId).orElseThrow(
                () -> error(HttpStatus.NOT_FOUND, "BILLING_SUBSCRIPTION_NOT_FOUND"));
    }

    static boolean isLive(String status) {
        return "TRIALING".equals(status) || "ACTIVE".equals(status)
                || "PAST_DUE".equals(status) || "PAUSED".equals(status);
    }

    /**
     * A purchased term expressed as whole years and months, the units
     * {@code billing_interval} supports. A prepaid option must have a length;
     * {@code NONE} describes a free or one-off price and cannot be a term.
     */
    record Term(int years, int months) {

        static Term of(PriceOption price) {
            int count = price.intervalCount();
            return switch (price.billingInterval()) {
                case "YEAR" -> new Term(count, 0);
                case "MONTH" -> new Term(0, count);
                default -> throw error(HttpStatus.CONFLICT, "BILLING_TERM_NOT_MEASURABLE");
            };
        }
    }

    static String json(String... keyValues) {
        var builder = new StringBuilder("{");
        for (int i = 0; i + 1 < keyValues.length; i += 2) {
            if (i > 0) {
                builder.append(',');
            }
            builder.append('"').append(keyValues[i]).append("\":\"")
                    .append(keyValues[i + 1] == null ? "" : keyValues[i + 1]
                            .replace("\\", "\\\\").replace("\"", "\\\""))
                    .append('"');
        }
        return builder.append('}').toString();
    }

    static ResponseStatusException error(HttpStatus status, String reason) {
        return new ResponseStatusException(status, reason);
    }
}
