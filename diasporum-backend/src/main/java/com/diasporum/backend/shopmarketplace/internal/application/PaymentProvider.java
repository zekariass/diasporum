package com.diasporum.backend.shopmarketplace.internal.application;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Marketplace payment provider port. Adapters: Stripe Connect (separate charges and transfers) and
 * ArifPay (hosted checkout into the platform's account; sellers paid on the manual payout rail).
 * The mobile client never talks to the provider directly and never calculates commissions,
 * transfers or payouts.
 */
public interface PaymentProvider {

    String key();

    boolean available();

    /** Hosted payment page for one customer charge covering the whole mixed-seller checkout. */
    HostedCheckout createHostedCheckout(HostedCheckoutRequest request);

    CheckoutStatus retrieveHostedCheckout(String providerCheckoutId);

    /**
     * The provider's processing fee for a settled charge, once the provider has booked it (empty
     * until then, or when the provider does not report fees). {@code amountMinor} is in
     * {@code currency}, the provider balance's settlement currency, which can differ from the
     * charge currency.
     */
    default java.util.Optional<ProcessingFee> processingFee(String chargeId) {
        return java.util.Optional.empty();
    }

    record ProcessingFee(String providerReference, long amountMinor, String currency,
            java.math.BigDecimal exchangeRate) {
    }

    void expireHostedCheckout(String providerCheckoutId);

    /**
     * @param businessType Stripe's {@code business_type} — {@code "individual"} or {@code "company"}.
     *     Pre-filling this from our own {@code seller_type} means the hosted onboarding link
     *     skips asking the seller a question we already know the answer to.
     * @param companyName required when {@code businessType} is {@code "company"}; ignored otherwise.
     */
    String createConnectedAccount(String idempotencyKey, String countryIso2, String businessType,
            String companyName, Map<String, String> metadata);

    OnboardingLinkResult accountLink(String connectedAccountId, String returnUrl, String refreshUrl);

    ConnectedAccountStatus retrieveConnectedAccount(String connectedAccountId);

    TransferResult transfer(String idempotencyKey, long amountMinor, String currency, String destination,
            String transferGroup, String sourceChargeId);

    RefundResult refund(String idempotencyKey, String paymentIntentId, long amountMinor, String reason);

    TransferResult reverseTransfer(String idempotencyKey, String transferId, long amountMinor);

    /**
     * Refund of {@code amountMinor} ISO minor units of {@code currency}. Adapters whose API uses
     * another precision convert here (Stripe: {@code StripeAmounts}); an amount the provider cannot
     * represent is a definite FAILED with AMOUNT_PRECISION_NOT_SUPPORTED, never a rounding.
     */
    default RefundResult refund(String idempotencyKey, String paymentIntentId, long amountMinor, String currency,
            String reason) {
        return refund(idempotencyKey, paymentIntentId, amountMinor, reason);
    }

    /** Transfer reversal of {@code amountMinor} ISO minor units of {@code currency}; see {@link #refund}. */
    default TransferResult reverseTransfer(String idempotencyKey, String transferId, long amountMinor, String currency) {
        return reverseTransfer(idempotencyKey, transferId, amountMinor);
    }

    /** An amount the provider reported (webhook, API answer) in ISO minor units of {@code currency}. */
    default long fromProviderAmount(long providerAmount, String currency) {
        return providerAmount;
    }

    /**
     * The smallest step, in ISO minor units of {@code currency}, this provider can charge, refund or
     * transfer (Stripe: 10 for three-decimal currencies, 100 for MGA); 1 = any amount.
     */
    default long amountQuantum(String currency) {
        return 1;
    }

    /** Verifies the provider signature before anything is persisted; throws on failure. */
    WebhookEvent verifyWebhook(String payload, String signatureHeader);

    /**
     * Whether {@link #refund} returns money through the provider. A provider without a refund API
     * (ArifPay) answers false: its refunds are booked as owed (PLATFORM.REFUNDS_PAYABLE) and paid
     * by finance staff from the manual-refund queue ({@code ManualRefundService}).
     */
    default boolean refundsAtProvider() {
        return true;
    }

    /**
     * Whether {@link #retrieveHostedCheckout} reports a page that lapsed as EXPIRED. When false, the
     * expiry job fails an order whose page is still OPEN once its stock hold (which outlives the page)
     * has lapsed: the page can no longer be paid.
     */
    default boolean reportsCheckoutExpiry() {
        return true;
    }

    /**
     * Whether orders collected by this provider may be filed with a tax engine in the platform's own
     * account (Stripe Tax). When false, a market without an explicit tax liability (AUTO) makes the
     * seller liable, and no tax transaction is filed for these orders.
     */
    default boolean supportsPlatformTaxFiling() {
        return true;
    }

    /**
     * Whether the buyer's return from the hosted page (an unauthenticated redirect) should trigger a
     * check with the provider's API. The redirect itself never settles anything.
     */
    default boolean confirmsOnReturn() {
        return false;
    }

    record CheckoutLine(String name, long unitAmountMinor, int quantity) {
    }

    /**
     * @param payerPhone the buyer's contact phone (E.164) when given at checkout; providers that
     *     ask for one (ArifPay) may use it, others ignore it
     */
    record HostedCheckoutRequest(String idempotencyKey, String currency, List<CheckoutLine> lines,
            String transferGroup, String successUrl, String cancelUrl, Instant expiresAt,
            Map<String, String> metadata, String payerPhone) {

        public HostedCheckoutRequest(String idempotencyKey, String currency, List<CheckoutLine> lines,
                String transferGroup, String successUrl, String cancelUrl, Instant expiresAt,
                Map<String, String> metadata) {
            this(idempotencyKey, currency, lines, transferGroup, successUrl, cancelUrl, expiresAt, metadata, null);
        }
    }

    record HostedCheckout(String providerCheckoutId, String url, Instant expiresAt) {
    }

    /** status: OPEN, PAID, EXPIRED, FAILED. */
    /**
     * {@code amountMinor}/{@code currency} are what the provider says it collected, when it
     * reports them (null = not reported). Finalisation refuses a paid status whose amount or
     * currency differs from the payment record (PAY-P2-5).
     */
    record CheckoutStatus(String status, String paymentIntentId, String chargeId, String failureCode,
            String failureMessage, Long amountMinor, String currency) {

        public CheckoutStatus(String status, String paymentIntentId, String chargeId, String failureCode,
                String failureMessage) {
            this(status, paymentIntentId, chargeId, failureCode, failureMessage, null, null);
        }
    }

    record OnboardingLinkResult(String url, Instant expiresAt) {
    }

    record ConnectedAccountStatus(String accountId, String country, boolean chargesEnabled,
            boolean payoutsEnabled, boolean detailsSubmitted, List<String> requirementsDue,
            boolean disabled, String disabledReason) {
    }

    /** status: SUCCEEDED, PENDING, FAILED. */
    record TransferResult(String providerId, String status, String failureCode) {
    }

    record RefundResult(String providerRefundId, String status, String failureCode) {
    }

    record WebhookEvent(String id, String type, String account, Map<String, Object> object,
            Map<String, Object> raw) {
    }
}
