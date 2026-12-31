package com.diasporum.backend.billing.internal.infrastructure.integration;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import com.diasporum.backend.billing.internal.domain.BillingModels.SubscriptionView;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * RevenueCat payment provider — wraps Apple IAP and Google Play subscriptions and one-time
 * purchases (boosts) through the RevenueCat SDK. Purchases happen on-device; the backend receives webhook events for
 * lifecycle changes and can poll the subscriber API for confirmation.
 *
 * <p>The {@code initiate()} method does not start a server-side checkout because the native
 * store handles payment collection. Instead it returns a {@code REQUIRES_ACTION} signal with
 * {@code nativePurchase: true}, telling the mobile app to call the RevenueCat SDK.
 */
@Component
public class RevenueCatPaymentProvider implements PaymentProvider {

    public static final String PROVIDER_KEY = RevenueCatClient.PROVIDER_KEY;
    public static final String ENTITLEMENT_ID = "premium";
    /** Marks a payment id as the store transaction that settled a one-time purchase. */
    static final String TRANSACTION_PREFIX = "txn:";

    private static final Set<String> SUCCEEDED_EVENTS = Set.of(
            "INITIAL_PURCHASE", "RENEWAL", "PRODUCT_CHANGE", "UNCANCELLATION",
            "NON_RENEWING_PURCHASE");
    private static final Set<String> CANCELED_EVENTS = Set.of(
            "CANCELLATION", "SUBSCRIPTION_PAUSED");
    private static final Set<String> PENDING_EVENTS = Set.of(
            "BILLING_ISSUE", "SUBSCRIPTION_EXTENDED", "TRANSFER");

    public static boolean isTransaction(String providerPaymentId) {
        return providerPaymentId != null && providerPaymentId.startsWith(TRANSACTION_PREFIX);
    }

    private final RevenueCatClient client;

    public RevenueCatPaymentProvider(RevenueCatClient client) {
        this.client = client;
    }

    @Override
    public String providerKey() {
        return PROVIDER_KEY;
    }

    @Override
    public boolean available(Map<String, Object> providerConfig) {
        return client.configured();
    }

    @Override
    public PaymentInitiation initiate(CheckoutCommand command) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("nativePurchase", true);
        details.put("providerKey", PROVIDER_KEY);
        // Unique per payment: a member who cancelled in the store must be able to try again.
        details.put(PROVIDER_PAYMENT_ID, command.userId() + ":" + command.paymentId());
        return new PaymentInitiation(PROVIDER_KEY, "REQUIRES_ACTION",
                "Complete the purchase through your device's app store.", details);
    }

    @Override
    public PaymentConfirmation confirm(WebhookContext event) {
        Map<String, Object> payload = event.payload();
        @SuppressWarnings("unchecked")
        Map<String, Object> evt = payload.get("event") instanceof Map<?, ?> m
                ? (Map<String, Object>) m : payload;

        String type = str(evt, "type");
        String eventId = str(evt, "id");
        String productId = str(evt, "product_id");
        String appUserId = str(evt, "app_user_id");
        BigDecimal price = decimal(evt, "price_in_purchased_currency");
        String currency = str(evt, "currency");
        String store = str(evt, "store");

        String providerPaymentId = eventId != null ? eventId
                : (appUserId != null ? appUserId + ":" + productId : null);

        String status;
        String failureCode = null;
        String failureMessage = null;

        if (type != null && SUCCEEDED_EVENTS.contains(type.toUpperCase())) {
            status = "SUCCEEDED";
        } else if (type != null && CANCELED_EVENTS.contains(type.toUpperCase())) {
            status = "CANCELED";
            failureCode = "CANCELLED_BY_CUSTOMER";
            failureMessage = type;
        } else if ("EXPIRATION".equalsIgnoreCase(type)) {
            status = "FAILED";
            failureCode = "EXPIRED";
            failureMessage = "Subscription expired";
        } else {
            status = "PENDING";
        }

        return new PaymentConfirmation(PROVIDER_KEY, providerPaymentId, status,
                price, currency, failureCode, failureMessage);
    }

    @Override
    public Optional<PaymentConfirmation> retrieve(BillingPaymentView payment,
            Map<String, Object> providerConfig) {
        String appUserId = payment.providerPaymentId();
        if (appUserId == null || appUserId.isBlank()) return Optional.empty();
        // The providerPaymentId might be "eventId" from webhook or "userId:productId"
        // Try to look up by the user's ID part
        String userId = appUserId.contains(":") ? appUserId.substring(0, appUserId.indexOf(':'))
                : appUserId;

        boolean active = client.hasActiveEntitlement(userId, ENTITLEMENT_ID);
        if (active) {
            return Optional.of(new PaymentConfirmation(PROVIDER_KEY, appUserId, "SUCCEEDED",
                    payment.amount(), payment.currencyCode(), null, null));
        }
        return Optional.of(new PaymentConfirmation(PROVIDER_KEY, appUserId, "FAILED",
                null, null, "EXPIRED", "No active premium entitlement"));
    }

    /**
     * A one-time purchase settles on a store transaction for its product that has not paid for
     * anything yet, so one purchase buys one thing and a purchase the app lost track of is
     * honoured by the next attempt. The amount is the store's own, so none is reported.
     */
    @Override
    public Optional<PaymentConfirmation> retrieveOneTime(BillingPaymentView payment,
            OneTimePurchase purchase, Map<String, Object> providerConfig) {
        if (purchase.userId() == null || purchase.storeProductId() == null) return Optional.empty();
        return client.getSubscriber(purchase.userId().toString())
                .flatMap(r -> r.subscriber().oneTimePurchases()
                        .getOrDefault(purchase.storeProductId(), List.of()).stream()
                        .map(t -> TRANSACTION_PREFIX + t.id())
                        .filter(id -> !purchase.alreadyUsed().test(id)).findFirst())
                .map(id -> new PaymentConfirmation(PROVIDER_KEY, id, "SUCCEEDED", null, null, null, null));
    }

    @Override
    public RefundResult refund(BillingPaymentView payment, BigDecimal amount) {
        return new RefundResult(false, null, "UNSUPPORTED",
                "Refunds are processed through the app store.");
    }

    @Override
    public void cancelRecurring(SubscriptionView subscription) {
        // RevenueCat manages cancellations through the stores; no server action needed.
    }

    private static String str(Map<String, Object> map, String key) {
        Object v = map.get(key);
        return v != null ? String.valueOf(v) : null;
    }

    private static BigDecimal decimal(Map<String, Object> map, String key) {
        Object v = map.get(key);
        if (v == null) return null;
        try {
            return new BigDecimal(String.valueOf(v));
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
