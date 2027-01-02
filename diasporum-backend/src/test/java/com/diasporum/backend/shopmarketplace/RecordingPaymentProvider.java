package com.diasporum.backend.shopmarketplace;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe.StripePaymentProvider;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * TEST DOUBLE — not a provider integration. Records every call and behaves like an idempotent
 * provider (same idempotency key ⇒ same object), so the marketplace state machine, ledger and
 * retry logic can be exercised deterministically. It never talks to a network and is only
 * wired into tests; results produced with it must not be reported as Stripe integration tests.
 */
public class RecordingPaymentProvider implements PaymentProvider {
    public static final String KEY = "TESTPAY";

    /** Return and refresh address of the last onboarding link. */
    public volatile List<String> onboardingReturnUrls = List.of();
    public final Map<String, CheckoutStatus> checkouts = new ConcurrentHashMap<>();
    public final Map<String, TransferResult> transfersByKey = new ConcurrentHashMap<>();
    public final Map<String, Long> transferAmountByKey = new ConcurrentHashMap<>();
    /** {@code source_transaction} of each transfer by key ("none" when the transfer had none). */
    public final Map<String, String> transferSourceByKey = new ConcurrentHashMap<>();
    /** Number of upcoming transfer calls the provider definitely rejects (nothing moves). */
    public final AtomicInteger transferRejections = new AtomicInteger();
    public final Map<String, RefundResult> refundsByKey = new ConcurrentHashMap<>();
    public final Map<String, Long> refundAmountByKey = new ConcurrentHashMap<>();
    public final Map<String, Long> reversalAmountByKey = new ConcurrentHashMap<>();
    public final Map<String, WebhookEvent> webhookEvents = new ConcurrentHashMap<>();
    public final List<String> expiredCheckouts = new ArrayList<>();
    public final AtomicInteger transferCalls = new AtomicInteger();
    public final AtomicInteger refundCalls = new AtomicInteger();
    /** Number of upcoming transfer calls that throw (simulated timeout = uncertain outcome). */
    public final AtomicInteger transferTimeouts = new AtomicInteger();
    /** Number of upcoming checkout lookups that throw (simulated provider outage). */
    public final AtomicInteger checkoutLookupFailures = new AtomicInteger();
    /** Number of upcoming transfer reversals the provider declines (e.g. connected balance empty). */
    public final AtomicInteger reversalFailures = new AtomicInteger();
    /** Number of upcoming refund calls whose outcome is unknown (Stripe 5xx/409/timeout after executing it). */
    public final AtomicInteger refundUncertain = new AtomicInteger();
    /** Number of upcoming refund calls the provider definitely rejects (and never executes). */
    public final AtomicInteger refundRejections = new AtomicInteger();
    /** Number of upcoming refund calls executed by the provider whose answer is lost to a thrown network error. */
    public final AtomicInteger refundTransportErrors = new AtomicInteger();
    /** Number of upcoming reversals executed by the provider whose answer is lost to a thrown network error. */
    public final AtomicInteger reversalTransportErrors = new AtomicInteger();
    public final AtomicInteger reversalCalls = new AtomicInteger();
    /** {@code expiresAt} of every hosted checkout requested. */
    public final List<Instant> checkoutExpiries = new ArrayList<>();
    /** Number of upcoming hosted-checkout creations that fail as if the provider were down. */
    public final AtomicInteger checkoutCreateFailures = new AtomicInteger();
    /** Whether each hosted-checkout creation ran inside a database transaction (it must not). */
    public final List<Boolean> checkoutCreatedInTransaction = new ArrayList<>();
    public final List<String> checkoutKeys = new ArrayList<>();
    /** Processing fee per charge id, as the provider would report it once booked. */
    public final Map<String, ProcessingFee> processingFees = new ConcurrentHashMap<>();
    private volatile String lastSuccessUrl;

    /** The success URL of the most recent hosted checkout (provider redirect target). */
    public String lastSuccessUrl() {
        return lastSuccessUrl;
    }

    public void reset() {
        lastSuccessUrl = null;
        checkouts.clear();
        transfersByKey.clear();
        transferAmountByKey.clear();
        transferSourceByKey.clear();
        transferRejections.set(0);
        refundsByKey.clear();
        refundAmountByKey.clear();
        reversalAmountByKey.clear();
        webhookEvents.clear();
        expiredCheckouts.clear();
        transferCalls.set(0);
        refundCalls.set(0);
        transferTimeouts.set(0);
        checkoutLookupFailures.set(0);
        reversalFailures.set(0);
        refundUncertain.set(0);
        refundRejections.set(0);
        refundTransportErrors.set(0);
        reversalTransportErrors.set(0);
        reversalCalls.set(0);
        checkoutExpiries.clear();
        checkoutCreateFailures.set(0);
        checkoutCreatedInTransaction.clear();
        checkoutKeys.clear();
        processingFees.clear();
    }

    @Override
    public java.util.Optional<ProcessingFee> processingFee(String chargeId) {
        return java.util.Optional.ofNullable(processingFees.get(chargeId));
    }

    /** Reports the checkout as paid with an explicit collected amount/currency. */
    public void markPaidWithAmount(String checkoutId, long amountMinor, String currency) {
        checkouts.put(checkoutId, new CheckoutStatus("PAID", "pi_" + checkoutId, "ch_" + checkoutId, null, null,
                amountMinor, currency));
    }

    public void markPaid(String checkoutId) {
        checkouts.put(checkoutId, new CheckoutStatus("PAID", "pi_" + checkoutId, "ch_" + checkoutId, null, null));
    }

    @Override
    public String key() {
        return KEY;
    }

    @Override
    public boolean available() {
        return true;
    }

    @Override
    public HostedCheckout createHostedCheckout(HostedCheckoutRequest request) {
        checkoutCreatedInTransaction.add(
                org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
        checkoutKeys.add(request.idempotencyKey());
        checkoutExpiries.add(request.expiresAt());
        if (checkoutCreateFailures.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            throw new IllegalStateException("simulated provider outage");
        }
        String id = "cs_" + request.idempotencyKey();
        lastSuccessUrl = request.successUrl();
        checkouts.putIfAbsent(id, new CheckoutStatus("OPEN", null, null, null, null));
        return new HostedCheckout(id, "https://pay.test.invalid/" + id, request.expiresAt());
    }

    @Override
    public CheckoutStatus retrieveHostedCheckout(String providerCheckoutId) {
        if (checkoutLookupFailures.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            throw new IllegalStateException("simulated provider outage");
        }
        return checkouts.getOrDefault(providerCheckoutId, new CheckoutStatus("OPEN", null, null, null, null));
    }

    @Override
    public void expireHostedCheckout(String providerCheckoutId) {
        expiredCheckouts.add(providerCheckoutId);
    }

    @Override
    public String createConnectedAccount(String idempotencyKey, String countryIso2, String businessType,
            String companyName, Map<String, String> metadata) {
        return "acct_" + idempotencyKey;
    }

    @Override
    public OnboardingLinkResult accountLink(String connectedAccountId, String returnUrl, String refreshUrl) {
        onboardingReturnUrls = List.of(returnUrl, refreshUrl);
        return new OnboardingLinkResult("https://onboard.test.invalid/" + connectedAccountId, Instant.now().plusSeconds(300));
    }

    @Override
    public ConnectedAccountStatus retrieveConnectedAccount(String connectedAccountId) {
        return new ConnectedAccountStatus(connectedAccountId, "GB", true, true, true, List.of(), false, null);
    }

    /** Stripe's answer to a key reused with other parameters: HTTP 400, error type idempotency_error, no code. */
    static final ProviderHttp.ProviderException IDEMPOTENCY_ERROR = new ProviderHttp.ProviderException(400,
            Map.of("error", Map.of("type", "idempotency_error", "message", "Keys for idempotent requests can only "
                    + "be used with the same parameters they were first used with.")));

    @Override
    public TransferResult transfer(String idempotencyKey, long amountMinor, String currency, String destination,
            String transferGroup, String sourceChargeId) {
        transferCalls.incrementAndGet();
        transferSourceByKey.putIfAbsent(idempotencyKey, sourceChargeId == null ? "none" : sourceChargeId);
        Long earlier = transferAmountByKey.get(idempotencyKey);
        if (earlier != null && earlier != amountMinor) {
            // Like Stripe: the key was already used for another amount, so nothing moves now; the answer is
            // classified exactly as the Stripe adapter classifies it.
            return new TransferResult(null, "FAILED", StripePaymentProvider.transferFailureCode(IDEMPOTENCY_ERROR));
        }
        if (transferRejections.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            return new TransferResult(null, "FAILED", "account_invalid");
        }
        if (transferTimeouts.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            // The provider DID create it, but the response was lost.
            transfersByKey.computeIfAbsent(idempotencyKey, k -> new TransferResult("tr_" + k, "SUCCEEDED", null));
            transferAmountByKey.putIfAbsent(idempotencyKey, amountMinor);
            throw new IllegalStateException("simulated timeout");
        }
        transferAmountByKey.putIfAbsent(idempotencyKey, amountMinor);
        return transfersByKey.computeIfAbsent(idempotencyKey, k -> new TransferResult("tr_" + k, "SUCCEEDED", null));
    }

    @Override
    public RefundResult refund(String idempotencyKey, String paymentIntentId, long amountMinor, String reason) {
        refundCalls.incrementAndGet();
        if (refundRejections.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            return new RefundResult(null, "FAILED", "charge_already_refunded");
        }
        if (refundUncertain.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            // Executed at the provider, but the answer was lost; the same key later returns it.
            refundAmountByKey.putIfAbsent(idempotencyKey, amountMinor);
            refundsByKey.computeIfAbsent(idempotencyKey, k -> new RefundResult("re_" + k, "SUCCEEDED", null));
            return new RefundResult(null, "FAILED", "PROVIDER_UNCERTAIN");
        }
        if (refundTransportErrors.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            refundAmountByKey.putIfAbsent(idempotencyKey, amountMinor);
            refundsByKey.computeIfAbsent(idempotencyKey, k -> new RefundResult("re_" + k, "SUCCEEDED", null));
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_GATEWAY, "PROVIDER_UNREACHABLE");
        }
        refundAmountByKey.putIfAbsent(idempotencyKey, amountMinor);
        return refundsByKey.computeIfAbsent(idempotencyKey, k -> new RefundResult("re_" + k, "SUCCEEDED", null));
    }

    @Override
    public TransferResult reverseTransfer(String idempotencyKey, String transferId, long amountMinor) {
        reversalCalls.incrementAndGet();
        if (reversalTransportErrors.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            // The provider DID reverse it, but the answer was lost (untranslated network error).
            reversalAmountByKey.putIfAbsent(idempotencyKey, amountMinor);
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_GATEWAY, "PROVIDER_UNREACHABLE");
        }
        if (reversalFailures.getAndUpdate(n -> Math.max(0, n - 1)) > 0) {
            return new TransferResult(null, "FAILED", "balance_insufficient");
        }
        reversalAmountByKey.putIfAbsent(idempotencyKey, amountMinor);
        return new TransferResult("trr_" + idempotencyKey, "SUCCEEDED", null);
    }

    @Override
    public WebhookEvent verifyWebhook(String payload, String signatureHeader) {
        WebhookEvent event = webhookEvents.get(payload);
        if (event == null || !"valid".equals(signatureHeader)) {
            throw new IllegalArgumentException("WEBHOOK_SIGNATURE_INVALID");
        }
        return event;
    }

    public void registerEvent(String id, String type, String account, Map<String, Object> object) {
        webhookEvents.put(id, new WebhookEvent(id, type, account, object, Map.of("id", id, "type", type)));
    }
}
