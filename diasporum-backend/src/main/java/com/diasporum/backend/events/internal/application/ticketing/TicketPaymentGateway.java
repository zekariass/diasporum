package com.diasporum.backend.events.internal.application.ticketing;

import java.util.Map;

/**
 * Payment port for ticket orders. Payments are collected on the platform's own
 * provider account (PaymentIntents), never on organiser accounts. Amounts are
 * provider minor units; callers convert from the schema's numeric(12,2) major
 * units. Every mutating call carries an idempotency key so retries are safe.
 */
public interface TicketPaymentGateway {

    /** Must match a {@code payment_providers.provider_key}; orders store it as their provider. */
    String key();

    boolean available();

    /** Whether this provider can collect in the event's currency; routing skips it otherwise. */
    default boolean supportsCurrency(String currencyCode) {
        return true;
    }

    /**
     * False for providers with no cancel API (ArifPay): a cancelled or expired order's payment
     * page stays payable until it expires on its own, so payments made on it are swept up later.
     */
    default boolean cancelsAtProvider() {
        return true;
    }

    /**
     * False for providers with no refund API (ArifPay): their refunds stay PROCESSING until an
     * admin pays the buyer back outside the provider and records the reference.
     */
    default boolean refundsAtProvider() {
        return true;
    }

    /** Start of our return page for hosted payment pages; null for in-app payment (Stripe). */
    default String returnUrlPrefix() {
        return null;
    }

    Intent createPaymentIntent(String idempotencyKey, long amountMinor, String currency,
            Map<String, String> metadata);

    Intent retrieve(String paymentIntentId);

    /** Cancels an unpaid intent; returns its resulting state (may already be succeeded). */
    Intent cancel(String paymentIntentId);

    Refund refund(String idempotencyKey, String paymentIntentId, long amountMinor,
            Map<String, String> metadata);

    /**
     * As {@link #refund} for a caller that knows the order's currency, which providers with
     * non-standard minor units need (Stripe's ISK and UGX). Defaults to the plain call.
     */
    default Refund refund(String idempotencyKey, String paymentIntentId, long amountMinor,
            String currency, Map<String, String> metadata) {
        return refund(idempotencyKey, paymentIntentId, amountMinor, metadata);
    }

    Refund retrieveRefund(String refundId);

    /**
     * @param status provider status: requires_payment_method, requires_confirmation,
     *     requires_action, processing, requires_capture, canceled, succeeded
     */
    /**
     * @param amountMinor what the provider collected; negative when the provider does not report it
     *     (the amount is then the one our server put on the payment page)
     * @param redirectUrl the provider's hosted payment page, for providers without an in-app sheet
     */
    record Intent(String id, String clientSecret, String status, long amountMinor, String currency,
            String paymentMethodSummary, String redirectUrl) {

        public Intent(String id, String clientSecret, String status, long amountMinor, String currency,
                String paymentMethodSummary) {
            this(id, clientSecret, status, amountMinor, currency, paymentMethodSummary, null);
        }

        public boolean succeeded() {
            return "succeeded".equals(status);
        }

        public boolean processing() {
            return "processing".equals(status) || "requires_capture".equals(status);
        }

        public boolean canceled() {
            return "canceled".equals(status);
        }
    }

    /** @param status SUCCEEDED, PENDING or FAILED */
    record Refund(String id, String status, String failureCode) {
    }
}
