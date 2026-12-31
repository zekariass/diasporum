package com.diasporum.backend.billing.internal.infrastructure.integration;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import com.diasporum.backend.billing.internal.domain.BillingModels.SubscriptionView;
import java.math.BigDecimal;
import java.util.Map;

/**
 * Payment provider port. Each adapter registers as a Spring bean and is
 * selected by the {@code provider_key} resolved from
 * {@code payment_provider_country_capabilities}, so adding a provider to a
 * country is configuration rather than a code change.
 *
 * <p>A capability row expresses intended country capability, never that an
 * integration exists or is connected.
 */
public interface PaymentProvider {

    /** {@link PaymentInitiation#details()} key: hosted checkout page the client opens. */
    String HOSTED_CHECKOUT_URL = "paymentUrl";
    /** Details key: ISO-8601 instant after which the hosted checkout page is no longer valid. */
    String HOSTED_CHECKOUT_EXPIRES_AT = "expiresAt";
    /** Details key: the provider's id for the payment (persisted as provider_payment_id). */
    String PROVIDER_PAYMENT_ID = "providerPaymentId";
    /** Details key: URL prefix the provider redirects to when the customer is done. */
    String RETURN_URL_PREFIX = "returnUrlPrefix";

    /** Must match a {@code payment_providers.provider_key} value. */
    String providerKey();

    /**
     * True when this adapter has everything it needs to transact. Checked at
     * checkout in addition to the registry's {@code is_active} flag, so an
     * adapter missing credentials or account details fails closed.
     */
    boolean available(Map<String, Object> providerConfig);

    /** Like {@link #available(Map)}, for a provider that is set up country by country. */
    default boolean available(Map<String, Object> providerConfig, String countryIso2) {
        return available(providerConfig);
    }

    /**
     * Starts collection for an order whose {@code billing_orders} and
     * {@code billing_payments} rows already exist in PENDING. Returns whatever
     * the client needs to complete payment: a provider client secret, a
     * redirect, or out-of-band transfer instructions.
     */
    PaymentInitiation initiate(CheckoutCommand command);

    /**
     * Normalizes a provider callback into a payment outcome. The caller must
     * have verified authenticity before persisting anything. MANUAL providers
     * have no callback channel and reject this call — staff verification of a
     * {@code billing_payment_proofs} row drives them instead.
     */
    PaymentConfirmation confirm(WebhookContext event);

    /**
     * Asks the provider for the current state of a payment it is collecting. Used by providers
     * whose callbacks cannot be authenticated (hosted checkouts with unsigned notifications):
     * the answer from the provider's API is what settles the payment, never the callback body.
     * Empty when the adapter has no lookup or the provider has no record yet.
     */
    default java.util.Optional<PaymentConfirmation> retrieve(BillingPaymentView payment,
            Map<String, Object> providerConfig) {
        return java.util.Optional.empty();
    }

    /**
     * {@link #retrieve} for a one-time purchase. The app stores report those per product rather
     * than per payment, so the adapter is told what was bought, which of the store's transactions
     * already paid for something else, and which were made in another attempt.
     */
    default java.util.Optional<PaymentConfirmation> retrieveOneTime(BillingPaymentView payment,
            OneTimePurchase purchase, Map<String, Object> providerConfig) {
        return retrieve(payment, providerConfig);
    }

    record OneTimePurchase(java.util.UUID userId, String storeProductId,
            java.util.function.Predicate<String> alreadyUsed,
            java.util.function.Predicate<java.time.Instant> madeForThisPayment) {
    }

    /**
     * {@link #retrieve} for a subscription. An app store reports what the member holds rather than
     * what a payment bought, so the adapter is told which store product this payment is for (null
     * when the price names none).
     */
    default java.util.Optional<PaymentConfirmation> retrieveSubscription(BillingPaymentView payment,
            String storeProductId, Map<String, Object> providerConfig) {
        return retrieve(payment, providerConfig);
    }

    /** Requests a refund. Adapters that cannot refund return a rejection. */
    RefundResult refund(BillingPaymentView payment, BigDecimal amount);

    /**
     * Cancels a provider-side recurring agreement. A no-op for providers that
     * never hold one, which includes every prepaid and manual arrangement.
     */
    default void cancelRecurring(SubscriptionView subscription) {
        // No recurring agreement exists for one-time or manual providers.
    }

    /**
     * What the client must do next. {@code status} is PENDING when payment
     * happens out of band (manual transfer), REQUIRES_ACTION when the client
     * must complete a provider flow, or SUCCEEDED when already settled.
     * {@code details} carries provider-specific, non-secret fields such as
     * bank account details or a client secret.
     */
    record PaymentInitiation(String providerKey, String status, String instructions,
            Map<String, Object> details) {
    }

    /** A normalized payment outcome. {@code status} matches billing_payments.status. */
    record PaymentConfirmation(String providerKey, String providerPaymentId, String status,
            BigDecimal amount, String currencyCode, String failureCode, String failureMessage,
            StorePurchase storePurchase) {

        public PaymentConfirmation(String providerKey, String providerPaymentId, String status,
                BigDecimal amount, String currencyCode, String failureCode, String failureMessage) {
            this(providerKey, providerPaymentId, status, amount, currencyCode, failureCode, failureMessage, null);
        }
    }

    /** The app store's own record of a one-time purchase; either part may be unknown. */
    record StorePurchase(String transactionId, java.time.Instant purchasedAt) {
    }

    /** A provider callback whose authenticity the caller already established. */
    record WebhookContext(String providerKey, String providerEventId, String eventType,
            Map<String, Object> payload) {
    }

    /** Refund outcome. {@code accepted} false means the provider declined or cannot refund. */
    record RefundResult(boolean accepted, String providerRefundId, String status, String message) {
    }
}
