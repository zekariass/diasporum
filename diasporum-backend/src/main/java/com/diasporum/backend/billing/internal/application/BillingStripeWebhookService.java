package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.infrastructure.integration.StripeBillingClient;
import com.diasporum.backend.billing.internal.infrastructure.integration.StripeBillingClient.VerifiedEvent;
import com.diasporum.backend.billing.internal.infrastructure.integration.StripeBillingPaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe webhooks for subscription checkouts ({@code POST /api/v1/billing/webhooks/stripe}).
 *
 * <ol>
 *   <li>Verify the {@code Stripe-Signature} over the raw body with the billing webhook secret. An
 *       invalid or missing signature is a 400 and nothing is stored.</li>
 *   <li>Record and claim the event in {@code billing_webhook_events} (committed on its own): a
 *       redelivery of a PROCESSED or IGNORED event is acknowledged without doing anything.</li>
 *   <li>Process: the Checkout Session the event names is re-fetched from Stripe; the payment it
 *       belongs to comes from that fetched session ({@code client_reference_id}), and the outcome
 *       is decided by {@link BillingPaymentConfirmationService#confirm}, which asks Stripe again.
 *       Nothing in the payload except the object id is used.</li>
 *   <li>PROCESSED / IGNORED / RECEIVED (still pending at Stripe); on an error the event is FAILED and
 *       the endpoint answers 500 so Stripe retries.</li>
 * </ol>
 *
 * <p>The Stripe account can be shared with ticketing and the shop, so sessions that are not
 * subscription checkouts (no {@code purpose=BILLING_SUBSCRIPTION} metadata) are ignored.
 */
@Service
public class BillingStripeWebhookService {
    private static final Logger log = LoggerFactory.getLogger(BillingStripeWebhookService.class);
    static final String PROVIDER = StripeBillingPaymentProvider.PROVIDER_KEY;

    private final StripeBillingClient client;
    private final StripeBillingPaymentProvider stripe;
    private final BillingPurchaseRepository purchases;
    private final BillingPaymentConfirmationService confirmations;

    public BillingStripeWebhookService(StripeBillingClient client, StripeBillingPaymentProvider stripe,
            BillingPurchaseRepository purchases, BillingPaymentConfirmationService confirmations) {
        this.client = client;
        this.stripe = stripe;
        this.purchases = purchases;
        this.confirmations = confirmations;
    }

    private record Result(String status, String detail) {
    }

    /** @return the stored event status, or DUPLICATE for an already handled event */
    public String handle(String payload, String signatureHeader) {
        VerifiedEvent event = client.verifyWebhook(payload, signatureHeader);
        if (!purchases.claimWebhookEvent(PROVIDER, event.id(), event.type(), payload)) {
            return "DUPLICATE";
        }
        try {
            Result r = dispatch(event);
            purchases.markWebhookEvent(PROVIDER, event.id(), r.status(), truncate(r.detail()));
            return r.status();
        } catch (RuntimeException e) {
            log.warn("Billing Stripe webhook {} ({}) failed: {}", event.id(), event.type(), e.toString());
            purchases.markWebhookEvent(PROVIDER, event.id(), "FAILED", truncate(e.toString()));
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "WEBHOOK_PROCESSING_FAILED");
        }
    }

    private Result dispatch(VerifiedEvent event) {
        return switch (event.type()) {
            case "checkout.session.completed", "checkout.session.async_payment_succeeded",
                    "checkout.session.async_payment_failed", "checkout.session.expired" ->
                    session(StripeBillingClient.str(event.object().get("id")));
            default -> new Result("IGNORED", "unhandled event type");
        };
    }

    private Result session(String sessionId) {
        if (sessionId == null) {
            return new Result("IGNORED", "no session id");
        }
        if (!client.configured()) {
            // Signed by our endpoint secret but we cannot ask Stripe: retry later rather than guess.
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        Map<String, Object> session = stripe.session(sessionId);
        Map<String, Object> metadata = StripeBillingClient.obj(session.get("metadata"));
        if (!StripeBillingPaymentProvider.PURPOSE.equals(metadata.get("purpose"))) {
            return new Result("IGNORED", "not a subscription checkout");
        }
        Optional<BillingPaymentView> found = paymentId(session).flatMap(purchases::payment)
                .filter(p -> PROVIDER.equals(p.providerKey()));
        if (found.isEmpty()) {
            return new Result("IGNORED", "no matching billing payment");
        }
        BillingPaymentView payment = found.get();
        boolean paid = StripeBillingPaymentProvider.paid(session);
        if (!sessionId.equals(payment.providerPaymentId())) {
            // An older (or newer) session of the same payment, e.g. after the checkout was reopened.
            if (!paid) {
                return new Result("IGNORED", "superseded checkout session");
            }
            if (!"PENDING".equals(payment.status())) {
                // Both sessions were paid: the second collection must be refunded by staff.
                log.error("Billing payment {} was collected twice (Stripe session {})", payment.id(), sessionId);
                purchases.audit(null, "BILLING_PAYMENT_DUPLICATE_COLLECTION", "BILLING_PAYMENT", payment.id(),
                        BillingSubscriptionService.json("providerKey", PROVIDER, "checkoutSessionId", sessionId));
                return new Result("PROCESSED", "DUPLICATE_COLLECTION");
            }
            // Settle from the session that was actually paid, and close the other one.
            String other = payment.providerPaymentId();
            purchases.setProviderPaymentId(payment.id(), sessionId);
            if (other != null) {
                stripe.expire(other);
            }
        }
        var state = confirmations.confirm(payment.id());
        return "PENDING".equals(state.status()) ? new Result("RECEIVED", "payment still pending at Stripe")
                : new Result("PROCESSED", state.status());
    }

    private static Optional<UUID> paymentId(Map<String, Object> session) {
        String ref = StripeBillingClient.str(session.get("client_reference_id"));
        if (ref == null) {
            ref = StripeBillingClient.str(StripeBillingClient.obj(session.get("metadata")).get("billing_payment_id"));
        }
        try {
            return ref == null ? Optional.empty() : Optional.of(UUID.fromString(ref));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    private static String truncate(String s) {
        return s == null || s.length() <= 500 ? s : s.substring(0, 500);
    }
}
