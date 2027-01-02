package com.diasporum.backend.billing.internal.infrastructure.integration;

import static com.diasporum.backend.billing.internal.infrastructure.integration.StripeBillingClient.id;
import static com.diasporum.backend.billing.internal.infrastructure.integration.StripeBillingClient.obj;
import static com.diasporum.backend.billing.internal.infrastructure.integration.StripeBillingClient.str;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import com.diasporum.backend.billing.internal.infrastructure.integration.StripeBillingClient.StripeApiException;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.stripe.StripeAmounts;
import com.diasporum.backend.payments.stripe.StripeErrors;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe Checkout (hosted page, card) for prepaid Premium terms and one-time purchases such as ad
 * budgets, on the platform Stripe account.
 * One Checkout Session in {@code mode=payment} per attempt; the app opens its URL in the same
 * in-app page as ArifPay and asks the API to confirm when it comes back.
 *
 * <p>Nothing the client or a webhook says settles a payment: {@link #retrieve} re-fetches the
 * session from Stripe, checks it belongs to the payment ({@code client_reference_id}) and reports
 * the amount Stripe collected, which the confirmation service compares with what was due.
 *
 * <p>Only prepaid terms are sold. Auto-renewing Stripe Billing subscriptions (Prices, Customers,
 * invoices) are not implemented, so a RECURRING arrangement is refused.
 *
 * <p>Fails closed: unavailable until {@code STRIPE_SECRET_KEY}, {@code STRIPE_BILLING_WEBHOOK_SECRET}
 * and an HTTPS {@code DIASPORUM_BILLING_STRIPE_RETURN_URL} are all set (and, as for every provider,
 * until {@code payment_providers.is_active} is true and the country capability is enabled).
 */
@Component
public class StripeBillingPaymentProvider implements PaymentProvider {
    private static final Logger log = LoggerFactory.getLogger(StripeBillingPaymentProvider.class);

    public static final String PROVIDER_KEY = StripeBillingClient.PROVIDER_KEY;
    /** Session metadata marking a checkout as a subscription purchase (the account may be shared). */
    public static final String PURPOSE = "BILLING_SUBSCRIPTION";
    /** Stripe accepts {@code expires_at} between 30 minutes and 24 hours ahead. */
    private static final Duration MIN_TTL = Duration.ofMinutes(31);
    private static final Duration MAX_TTL = Duration.ofHours(24);

    private final StripeBillingClient client;
    private final PaymentsApi payments;
    private final String returnUrl;
    private final Duration sessionTtl;
    private final Clock clock;

    @Autowired
    public StripeBillingPaymentProvider(StripeBillingClient client, PaymentsApi payments,
            @Value("${diasporum.billing.stripe.return-url:}") String returnUrl,
            @Value("${diasporum.billing.stripe.session-ttl:PT1H}") Duration sessionTtl) {
        this(client, payments, returnUrl, sessionTtl, Clock.systemUTC());
    }

    public StripeBillingPaymentProvider(StripeBillingClient client, PaymentsApi payments, String returnUrl,
            Duration sessionTtl, Clock clock) {
        this.client = client;
        this.payments = payments;
        this.returnUrl = returnUrl == null ? "" : returnUrl.trim();
        Duration ttl = sessionTtl == null ? Duration.ofHours(1) : sessionTtl;
        this.sessionTtl = ttl.compareTo(MIN_TTL) < 0 ? MIN_TTL : ttl.compareTo(MAX_TTL) > 0 ? MAX_TTL : ttl;
        this.clock = clock;
    }

    @Override
    public String providerKey() {
        return PROVIDER_KEY;
    }

    /**
     * Needs the secret key, the webhook secret (so a customer who never comes back to the app is
     * still settled promptly) and an HTTPS return page.
     */
    @Override
    public boolean available(Map<String, Object> providerConfig) {
        return client.configured() && client.webhookConfigured() && returnUrl.startsWith("https://");
    }

    @Override
    public PaymentInitiation initiate(CheckoutCommand command) {
        if (!available(command.providerConfig())) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        if (command.price() != null && !command.price().prepaid()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYMENT_PROVIDER_ARRANGEMENT_UNSUPPORTED");
        }
        String currency = command.currencyCode().trim().toUpperCase(java.util.Locale.ROOT);
        long unitAmount = toStripe(command.amount(), currency);
        // Minute precision: a retried request within the same minute sends identical parameters
        // under the same idempotency key, so Stripe returns the same session instead of a second one.
        Instant expiresAt = clock.instant().plus(sessionTtl).truncatedTo(ChronoUnit.MINUTES);
        String page = command.returnUrl() == null ? returnUrl : command.returnUrl();
        String back = page + (page.contains("?") ? "&" : "?") + "paymentId=" + command.paymentId();
        String name = command.description() != null ? command.description()
                : command.price() == null || command.price().planDisplayName() == null
                ? "Diasporum subscription" : "Diasporum " + command.price().planDisplayName();

        List<String[]> form = new ArrayList<>();
        add(form, "mode", "payment");
        add(form, "payment_method_types[0]", "card");
        add(form, "client_reference_id", command.paymentId().toString());
        add(form, "success_url", back + "&result=success");
        add(form, "cancel_url", back + "&result=cancelled");
        add(form, "expires_at", expiresAt.getEpochSecond());
        add(form, "customer_email", command.payerEmail());
        add(form, "line_items[0][quantity]", 1);
        add(form, "line_items[0][price_data][currency]", currency.toLowerCase(java.util.Locale.ROOT));
        add(form, "line_items[0][price_data][unit_amount]", unitAmount);
        add(form, "line_items[0][price_data][product_data][name]", name);
        Map<String, String> metadata = new LinkedHashMap<>();
        metadata.put("purpose", PURPOSE);
        metadata.put("billing_payment_id", command.paymentId().toString());
        if (command.orderId() != null) {
            metadata.put("billing_order_id", command.orderId().toString());
        }
        metadata.forEach((k, v) -> {
            add(form, "metadata[" + k + "]", v);
            add(form, "payment_intent_data[metadata][" + k + "]", v);
        });

        Map<String, Object> session;
        try {
            session = client.createCheckoutSession(form,
                    "billing-checkout:" + command.paymentId() + ":" + expiresAt.getEpochSecond());
        } catch (StripeApiException e) {
            log.warn("Stripe refused the checkout session for payment {}: {}", command.paymentId(),
                    StripeErrors.failureCode(e.status(), e.body()));
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_ERROR");
        }
        String url = str(session.get("url"));
        String sessionId = str(session.get("id"));
        if (url == null || sessionId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_ERROR");
        }
        Object expires = session.get("expires_at");
        Instant sessionExpiry = expires instanceof Number n ? Instant.ofEpochSecond(n.longValue()) : expiresAt;
        Map<String, Object> details = new LinkedHashMap<>();
        details.put(HOSTED_CHECKOUT_URL, url);
        details.put(PROVIDER_PAYMENT_ID, sessionId);
        details.put(HOSTED_CHECKOUT_EXPIRES_AT, sessionExpiry.toString());
        details.put(RETURN_URL_PREFIX, page);
        return new PaymentInitiation(PROVIDER_KEY, "REQUIRES_ACTION",
                "Complete the payment on Stripe's secure checkout page.", details);
    }

    /** Normalizes a verified event by re-fetching the session it names; the payload is not trusted. */
    @Override
    public PaymentConfirmation confirm(WebhookContext event) {
        String sessionId = event.payload() == null ? null : str(event.payload().get("id"));
        if (sessionId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "WEBHOOK_PAYLOAD_INVALID");
        }
        return outcome(session(sessionId));
    }

    @Override
    public Optional<PaymentConfirmation> retrieve(BillingPaymentView payment, Map<String, Object> providerConfig) {
        if (payment.providerPaymentId() == null || !client.configured()) {
            return Optional.empty();
        }
        Map<String, Object> session = session(payment.providerPaymentId());
        if (!payment.id().toString().equals(str(session.get("client_reference_id")))) {
            // A session id stored against the wrong payment must never settle it.
            log.error("Stripe session {} does not belong to billing payment {}", payment.providerPaymentId(),
                    payment.id());
            return Optional.empty();
        }
        return Optional.of(outcome(session));
    }

    /** The session as Stripe holds it now; provider errors leave the payment as it is (502). */
    public Map<String, Object> session(String sessionId) {
        try {
            return client.checkoutSession(sessionId);
        } catch (StripeApiException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_ERROR");
        }
    }

    /** Whether a (re-fetched) session has collected its money. */
    public static boolean paid(Map<String, Object> session) {
        return "complete".equals(session.get("status")) && "paid".equals(session.get("payment_status"));
    }

    PaymentConfirmation outcome(Map<String, Object> session) {
        String paymentIntent = id(session.get("payment_intent"));
        String currency = str(session.get("currency"));
        String upper = currency == null ? null : currency.toUpperCase(java.util.Locale.ROOT);
        if (paid(session)) {
            BigDecimal amount = session.get("amount_total") instanceof Number n && upper != null
                    ? fromStripe(n.longValue(), upper) : null;
            return new PaymentConfirmation(PROVIDER_KEY, paymentIntent, "SUCCEEDED", amount, upper, null, null);
        }
        if ("expired".equals(session.get("status"))) {
            return new PaymentConfirmation(PROVIDER_KEY, paymentIntent, "FAILED", null, null, "EXPIRED",
                    "Checkout session expired");
        }
        // open, or complete but not yet paid: still in progress at Stripe.
        return new PaymentConfirmation(PROVIDER_KEY, paymentIntent, "PENDING", null, null, null,
                str(session.get("payment_status")));
    }

    /**
     * Refunds the session's PaymentIntent. The idempotency key is per payment and amount, so a
     * retry after an uncertain answer (409/429/5xx/transport) cannot refund twice; such an answer is
     * reported as accepted with status PENDING and no refund id, to be retried with the same call.
     */
    @Override
    public RefundResult refund(BillingPaymentView payment, BigDecimal amount) {
        if (payment.providerPaymentId() == null || !client.configured()) {
            return new RefundResult(false, null, "UNSUPPORTED", "No Stripe checkout is recorded for this payment.");
        }
        String paymentIntent;
        long stripeAmount;
        try {
            paymentIntent = id(session(payment.providerPaymentId()).get("payment_intent"));
            stripeAmount = toStripe(amount, payment.currencyCode());
        } catch (ResponseStatusException e) {
            return new RefundResult(false, null, "FAILED", e.getReason());
        }
        if (paymentIntent == null) {
            return new RefundResult(false, null, "FAILED", "The checkout session has no payment to refund.");
        }
        List<String[]> form = new ArrayList<>();
        add(form, "payment_intent", paymentIntent);
        add(form, "amount", stripeAmount);
        add(form, "metadata[purpose]", PURPOSE);
        add(form, "metadata[billing_payment_id]", payment.id().toString());
        try {
            Map<String, Object> refund = client.createRefund(form,
                    "billing-refund:" + payment.id() + ":" + stripeAmount);
            String status = switch (String.valueOf(refund.get("status"))) {
                case "succeeded" -> "SUCCEEDED";
                case "failed", "canceled" -> "FAILED";
                default -> "PENDING";
            };
            return new RefundResult(!"FAILED".equals(status), str(refund.get("id")), status,
                    str(refund.get("failure_reason")));
        } catch (StripeApiException e) {
            return StripeErrors.uncertain(e.status(), e.body())
                    ? new RefundResult(true, null, "PENDING", StripeErrors.UNCERTAIN)
                    : new RefundResult(false, null, "FAILED", StripeErrors.failureCode(e.status(), e.body()));
        } catch (ResponseStatusException e) {
            return new RefundResult(true, null, "PENDING", StripeErrors.UNCERTAIN); // transport: unknown outcome
        }
    }

    /** Best effort: closes a session that must no longer be paid (already completed ones are left alone). */
    public void expire(String sessionId) {
        try {
            client.expireCheckoutSession(sessionId);
        } catch (StripeApiException | ResponseStatusException e) {
            log.info("Stripe session {} could not be expired: {}", sessionId, e.getMessage());
        }
    }

    // ------------------------------------------------------------------ amounts

    /** ISO 4217 digits from the payments currency table. */
    private int isoExponent(String currency) {
        return payments.currencyMinorUnit(currency);
    }

    /** Major units (billing's numeric(12,2)) to the integer Stripe amount; refuses what cannot be exact. */
    long toStripe(BigDecimal amount, String currency) {
        int iso = isoExponent(currency);
        try {
            long minor = amount.movePointRight(iso).longValueExact();
            return StripeAmounts.toStripe(minor, currency, iso);
        } catch (ArithmeticException | IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, StripeAmounts.PRECISION_NOT_SUPPORTED);
        }
    }

    BigDecimal fromStripe(long stripeAmount, String currency) {
        int iso = isoExponent(currency);
        return BigDecimal.valueOf(StripeAmounts.fromStripe(stripeAmount, currency, iso), iso);
    }

    private static void add(List<String[]> form, String key, Object value) {
        if (value != null) {
            form.add(new String[] {key, String.valueOf(value)});
        }
    }
}
