package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.PriceOption;
import com.diasporum.backend.billing.internal.infrastructure.integration.PaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.integration.PaymentProvider.PaymentConfirmation;
import com.diasporum.backend.billing.internal.infrastructure.integration.PaymentProviderRegistry;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatPaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository.PurposeOrder;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.CountryBillingRepository;
import com.diasporum.backend.payments.PaymentsApi;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/**
 * Settles provider-collected payments from what the provider's API says, never from the client
 * or an unsigned callback: the app's "I'm back from checkout" call, the provider's notify
 * callback and a reconcile job all end in {@link #confirm}, which asks the provider and then
 * marks the payment, the order and what it bought (a subscription term, or a one-time purchase
 * such as an ad deposit). Idempotent and safe to run concurrently
 * (the payment row is locked and only a PENDING payment is settled).
 */
@Service
public class BillingPaymentConfirmationService {
    private static final Logger log = LoggerFactory.getLogger(BillingPaymentConfirmationService.class);
    private static final Pattern UUID_PREFIX = Pattern.compile(
            "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})");
    /**
     * Providers whose pending payments the reconcile job re-checks with the provider: those with
     * unsigned callbacks, and Stripe, whose signed webhook can still be lost or delayed.
     */
    static final String[] PULL_PROVIDERS = {"ARIFPAY", "REVENUECAT", "STRIPE"};

    private final BillingPurchaseRepository purchases;
    private final BillingOneTimeOrderRepository orders;
    private final CountryBillingRepository prices;
    /** Provider configuration is owned by the payments module (DB-A-2). */
    private final PaymentsApi payments;
    private final PaymentProviderRegistry registry;
    private final BillingOrderFulfilment fulfilment;
    private final ObjectMapper mapper;
    private final TransactionTemplate tx;

    public BillingPaymentConfirmationService(BillingPurchaseRepository purchases,
            BillingOneTimeOrderRepository orders, CountryBillingRepository prices, PaymentsApi payments, PaymentProviderRegistry registry,
            BillingOrderFulfilment fulfilment, ObjectMapper mapper, TransactionTemplate tx) {
        this.purchases = purchases;
        this.orders = orders;
        this.prices = prices;
        this.payments = payments;
        this.registry = registry;
        this.fulfilment = fulfilment;
        this.mapper = mapper;
        this.tx = tx;
    }

    /** What the client sees after asking for a confirmation. */
    public record PaymentState(UUID paymentId, String status, UUID subscriptionId) {
    }

    /** The app is back from the hosted checkout: confirm the caller's own payment. */
    public PaymentState confirmForUser(UUID userId, UUID paymentId) {
        BillingPaymentView payment = purchases.payment(paymentId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "BILLING_PAYMENT_NOT_FOUND"));
        boolean owned = payment.orderId() != null && purchases.order(payment.orderId())
                .map(o -> userId.equals(o.userId())).orElse(false);
        if (!owned) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "BILLING_PAYMENT_NOT_FOUND");
        }
        return confirm(paymentId);
    }

    /**
     * Asks the payment's provider for its state and settles it. A provider outage leaves the
     * payment PENDING (the reconcile job retries).
     */
    public PaymentState confirm(UUID paymentId) {
        return tx.execute(status -> {
            BillingPaymentView payment = purchases.paymentForUpdate(paymentId).orElseThrow(
                    () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "BILLING_PAYMENT_NOT_FOUND"));
            if (!"PENDING".equals(payment.status())) {
                return state(payment);
            }
            Optional<PaymentProvider> provider = registry.find(payment.providerKey());
            if (provider.isEmpty()) {
                return state(payment);
            }
            Optional<PaymentConfirmation> answer;
            try {
                answer = ask(provider.get(), payment);
            } catch (ResponseStatusException e) {
                log.warn("Could not confirm payment {} with {}: {}", paymentId, payment.providerKey(),
                        e.getReason());
                return state(payment);
            }
            if (answer.isEmpty()) {
                return state(payment);
            }
            settle(payment, answer.get());
            return state(purchases.payment(paymentId).orElseThrow());
        });
    }

    private Optional<PaymentConfirmation> ask(PaymentProvider provider, BillingPaymentView payment) {
        Map<String, Object> config = providerConfig(payment.providerKey());
        PurposeOrder order = payment.orderId() == null ? null : orders.order(payment.orderId()).orElse(null);
        if (order == null || "SUBSCRIPTION".equals(order.purpose())) {
            return provider.retrieveSubscription(payment, storeProductOf(payment), config);
        }
        return provider.retrieveOneTime(payment, new PaymentProvider.OneTimePurchase(order.userId(),
                order.storeProductId(),
                id -> purchases.paymentByProviderPaymentId(payment.providerKey(), id).isPresent(),
                at -> orders.attemptOfStorePurchase(order.userId(), payment.providerKey(), order.storeProductId(), at)
                        .filter(payment.id()::equals).isPresent()), config);
    }

    /** The store product the bought price names, or null. */
    private String storeProductOf(BillingPaymentView payment) {
        return Optional.ofNullable(payment.orderId()).flatMap(purchases::order)
                .map(BillingPurchaseRepository.PaidOrder::planPriceId).flatMap(prices::purchasedPriceById)
                .map(PriceOption::storeProductId).orElse(null);
    }

    private void settle(BillingPaymentView payment, PaymentConfirmation answer) {
        switch (answer.status()) {
            case "SUCCEEDED" -> {
                boolean amountDiffers = answer.amount() != null && answer.amount().compareTo(payment.amount()) != 0;
                boolean currencyDiffers = answer.currencyCode() != null
                        && !answer.currencyCode().equalsIgnoreCase(payment.currencyCode());
                if (amountDiffers || currencyDiffers) {
                    // Money moved but not the amount we asked for: never activate on it; staff decide.
                    log.error("Payment {} collected {} {} but {} {} was due; left PENDING for review",
                            payment.id(), answer.amount(), answer.currencyCode(), payment.amount(),
                            payment.currencyCode());
                    purchases.audit(null, "BILLING_PAYMENT_AMOUNT_MISMATCH", "BILLING_PAYMENT", payment.id(),
                            BillingSubscriptionService.json("collected",
                                    answer.amount() == null ? "unknown" : answer.amount().toPlainString(),
                                    "collectedCurrency", String.valueOf(answer.currencyCode()),
                                    "due", payment.amount().toPlainString(),
                                    "dueCurrency", payment.currencyCode()));
                    return;
                }
                // Only a store transaction replaces the id the payment was started with.
                String settledBy = RevenueCatPaymentProvider.isTransaction(answer.providerPaymentId())
                        ? answer.providerPaymentId() : null;
                if (purchases.markPaymentSucceeded(payment.id(), settledBy) == 0) {
                    return;
                }
                if (answer.storePurchase() != null) {
                    purchases.recordStorePurchase(payment.id(), answer.storePurchase().transactionId(),
                            answer.storePurchase().purchasedAt());
                }
                if (payment.orderId() != null) {
                    purchases.markOrderPaid(payment.orderId());
                    // A subscription term, or a one-time purchase (e.g. an ad deposit).
                    fulfilment.fulfil(payment.orderId(), payment.id());
                }
                if (RevenueCatPaymentProvider.PROVIDER_KEY.equals(payment.providerKey()) && settledBy == null) {
                    purchases.closeOtherSubscriptionAttempts(payment.id(), payment.providerKey());
                }
                purchases.audit(null, "BILLING_PAYMENT_CONFIRMED", "BILLING_PAYMENT", payment.id(),
                        BillingSubscriptionService.json("providerKey", payment.providerKey(),
                                "providerTransactionId", answer.providerPaymentId()));
            }
            case "FAILED", "CANCELED" -> {
                purchases.markPaymentFailed(payment.id(),
                        answer.failureCode() == null ? "PROVIDER_FAILED" : answer.failureCode(),
                        answer.failureMessage());
                purchases.audit(null, "BILLING_PAYMENT_FAILED", "BILLING_PAYMENT", payment.id(),
                        BillingSubscriptionService.json("providerKey", payment.providerKey(),
                                "failureCode", answer.failureCode()));
            }
            default -> {
                // Still open on the provider's side.
            }
        }
    }

    /**
     * A provider callback. Its body is only used to find the payment (session id, or the payment
     * id the nonce starts with); the outcome comes from {@link #confirm}.
     */
    public void onProviderCallback(String providerKey, Map<String, Object> payload) {
        Object data = payload.get("data") instanceof Map<?, ?> m ? m : payload;
        Map<?, ?> fields = (Map<?, ?>) data;
        String sessionId = firstString(fields, "sessionId", "SessionId", "uuid");
        String nonce = firstString(fields, "nonce");
        Optional<UUID> paymentId = sessionId == null ? Optional.empty()
                : purchases.paymentByProviderPaymentId(providerKey, sessionId);
        if (paymentId.isEmpty() && nonce != null) {
            Matcher m = UUID_PREFIX.matcher(nonce);
            if (m.find()) {
                UUID candidate = UUID.fromString(m.group(1));
                paymentId = purchases.payment(candidate).filter(p -> providerKey.equals(p.providerKey()))
                        .map(BillingPaymentView::id);
            }
        }
        String eventId = (sessionId != null ? sessionId : String.valueOf(nonce)) + ":"
                + Integer.toHexString(String.valueOf(payload).hashCode());
        if (!purchases.recordWebhookEvent(providerKey, eventId, "notify", toJson(payload))) {
            return; // already processed
        }
        if (paymentId.isEmpty()) {
            purchases.markWebhookEvent(providerKey, eventId, "IGNORED", "No matching payment");
            return;
        }
        PaymentState state = confirm(paymentId.get());
        purchases.markWebhookEvent(providerKey, eventId, "PENDING".equals(state.status()) ? "RECEIVED"
                : "PROCESSED", null);
    }

    /** Catches payments whose customer never came back to the app and whose callback was lost. */
    @Scheduled(fixedDelayString = "${diasporum.billing.provider-reconcile-interval:PT5M}",
            initialDelayString = "${diasporum.billing.provider-reconcile-interval:PT5M}")
    public int reconcilePending() {
        int settled = 0;
        for (String providerKey : PULL_PROVIDERS) {
            for (UUID paymentId : purchases.pendingPaymentsToReconcile(providerKey, 100)) {
                try {
                    if (!"PENDING".equals(confirm(paymentId).status())) {
                        settled++;
                    }
                } catch (RuntimeException e) {
                    log.warn("Reconciling payment {} failed: {}", paymentId, e.toString());
                }
            }
        }
        return settled;
    }

    private PaymentState state(BillingPaymentView payment) {
        return new PaymentState(payment.id(), payment.status(), payment.subscriptionId());
    }

    private Map<String, Object> providerConfig(String providerKey) {
        String json = payments.providerConfig(providerKey).orElse(null);
        if (json == null || json.isBlank()) {
            return Map.of();
        }
        try {
            return mapper.readValue(json, new TypeReference<Map<String, Object>>() { });
        } catch (JacksonException e) {
            return Map.of();
        }
    }

    private String toJson(Map<String, Object> payload) {
        try {
            return mapper.writeValueAsString(payload);
        } catch (JacksonException e) {
            return "{}";
        }
    }

    private static String firstString(Map<?, ?> fields, String... names) {
        for (String name : names) {
            Object v = fields.get(name);
            if (v != null && !v.toString().isBlank()) {
                return v.toString().trim();
            }
        }
        return null;
    }
}
