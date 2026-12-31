package com.diasporum.backend.billing;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * One-time purchases for other modules (today: ad budget deposits), paid through the same
 * country-aware rails as the Premium subscription checkout. The caller's billing country is
 * the current country on their profile; the providers offered are the ones enabled for that
 * country that support one-time payments in the purchase currency (hosted checkout such as
 * ArifPay, or a manual transfer). On an app platform where the country does not use its own
 * methods, the app store is offered instead: it sells products, so the purchase names a
 * {@code storeProductId} and the amount is what it is worth to the buyer, not the store price.
 *
 * <p>Payments are settled only by the server: the provider's API (hosted checkout, RevenueCat),
 * or a manual transfer found by the automatic check or verified by an admin. When a purchase settles, billing publishes
 * {@link OneTimePurchasePaidEvent} synchronously inside the settling transaction, exactly once
 * per order, so the owning module can fulfil it atomically with the payment.
 *
 * <p>The client completes payment with the existing billing endpoints:
 * {@code POST /api/v1/me/billing/payments/{paymentId}/confirm} after a hosted checkout and
 * {@code POST /api/v1/me/billing/payments/{paymentId}/proofs} for a manual transfer.
 */
public interface BillingPurchasesApi {

    /** Ad campaign budget deposit; {@code referenceId} is the campaign id. */
    String PURPOSE_AD_DEPOSIT = "AD_DEPOSIT";

    /**
     * Payment options for a one-time purchase in {@code currencyCode} in the caller's billing
     * country. Empty when the country has no billing, the currency is not supported there, or
     * no enabled provider can take a one-time payment in it. Never throws for configuration.
     * {@code platform} is IOS, ANDROID or WEB as the client reports it; null offers every
     * method except the app store.
     */
    List<PaymentOption> oneTimePaymentOptions(UUID userId, String currencyCode, String platform);

    /**
     * Creates (or, for a replayed idempotency key, re-hands) the order and payment and starts
     * collection with the chosen provider. A replayed key with different purchase details is
     * refused with {@code IDEMPOTENCY_KEY_REUSED}.
     */
    Checkout startOneTimePurchase(PurchaseCommand command);

    /** The caller's one-time purchases for a purpose, newest first. */
    List<PurchaseView> oneTimePurchases(UUID userId, String purpose, int limit);

    /** {@code store}: an app-store purchase of a product instead of a payment of an amount. */
    record PaymentOption(String providerKey, String displayName, List<String> methods,
            boolean requiresManualVerification, boolean store) {
    }

    /**
     * {@code amount} is in major units with at most two decimals (the billing schema's
     * precision); {@code description} is shown on the provider's checkout page.
     * {@code storeProductId} is given for, and only for, an app-store purchase.
     */
    record PurchaseCommand(UUID userId, String purpose, UUID referenceId, BigDecimal amount,
            String currencyCode, String description, String providerKey, String method,
            String payerPhone, String idempotencyKey, String platform, String storeProductId) {
    }

    /**
     * What the client must do next. {@code status}: PENDING (manual transfer: follow
     * {@code instructions} and submit a proof), REQUIRES_ACTION (open
     * {@code details.paymentUrl}), or SUCCEEDED (already paid).
     */
    record Checkout(UUID orderId, UUID paymentId, String providerKey, String status,
            String instructions, Map<String, Object> details) {
    }

    /**
     * {@code proofStatus} is the latest manual-transfer proof's status (PENDING, VERIFIED,
     * REJECTED) or null when none was submitted.
     */
    record PurchaseView(UUID orderId, UUID paymentId, String purpose, UUID referenceId,
            BigDecimal amount, String currencyCode, String providerKey, String orderStatus,
            String paymentStatus, boolean requiresManualVerification, String proofStatus,
            String proofRejectionReason, Instant createdAt, Instant paidAt) {
    }

    /**
     * A one-time purchase was paid. Published inside the settling transaction (provider
     * confirmation, reconcile job or proof verification), once per order: a listener
     * that fails rolls the settlement back, so the payment is never recorded as settled
     * without its fulfilment.
     */
    record OneTimePurchasePaidEvent(UUID orderId, UUID paymentId, UUID userId, String purpose,
            UUID referenceId, BigDecimal amount, String currencyCode, String providerKey) {
    }

    /**
     * The app store gave a member their money back for a paid one-time purchase. Published inside
     * the transaction that records it, once per order, so the owning module can take back what
     * was bought.
     */
    record OneTimePurchaseRefundedEvent(UUID orderId, UUID paymentId, UUID userId, String purpose,
            UUID referenceId, BigDecimal amount, String currencyCode, String providerKey) {
    }
}
