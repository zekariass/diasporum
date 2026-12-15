package com.diasporum.backend.events.internal.infrastructure.stripe;

import static com.diasporum.backend.events.internal.infrastructure.stripe.StripeHttp.lng;
import static com.diasporum.backend.events.internal.infrastructure.stripe.StripeHttp.obj;
import static com.diasporum.backend.events.internal.infrastructure.stripe.StripeHttp.str;

import com.diasporum.backend.events.internal.application.ticketing.TicketPaymentGateway;
import com.diasporum.backend.events.internal.application.ticketing.TicketMoney;
import com.diasporum.backend.payments.stripe.StripeAmounts;
import com.diasporum.backend.payments.stripe.StripeErrors;
import com.diasporum.backend.events.internal.application.ticketing.TicketingProperties;
import com.diasporum.backend.events.internal.infrastructure.stripe.StripeHttp.StripeException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe PaymentIntents on the platform account for ticket orders: the buyer
 * pays Diasporum, the organiser ledger is credited, payouts are manual. No
 * Connect, no transfer_data, no application fees. The secret key never leaves
 * the backend; the mobile client only receives the intent's client_secret.
 */
@Component
public class StripeTicketPaymentGateway implements TicketPaymentGateway {

    private final TicketingProperties.Stripe config;

    public StripeTicketPaymentGateway(TicketingProperties properties) {
        this.config = properties.stripe();
    }

    @Override
    public String key() {
        return "STRIPE";
    }

    @Override
    public boolean available() {
        return config.configured();
    }

    private Map<String, Object> call(String method, String path, List<String[]> form,
            String idempotencyKey) {
        if (!available()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + config.secretKey());
        if (idempotencyKey != null) {
            headers.put("Idempotency-Key", idempotencyKey);
        }
        return StripeHttp.send(method, config.base() + path, headers,
                form == null ? null : StripeHttp.form(form));
    }

    @Override
    public Intent createPaymentIntent(String idempotencyKey, long amountMinor, String currency,
            Map<String, String> metadata) {
        long amount;
        try {
            amount = toStripe(amountMinor, currency);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, StripeAmounts.PRECISION_NOT_SUPPORTED);
        }
        List<String[]> form = new ArrayList<>();
        form.add(new String[]{"amount", Long.toString(amount)});
        form.add(new String[]{"currency", currency.toLowerCase()});
        form.add(new String[]{"automatic_payment_methods[enabled]", "true"});
        metadata.forEach((k, v) -> form.add(new String[]{"metadata[" + k + "]", v}));
        try {
            return intent(call("POST", "/v1/payment_intents", form, idempotencyKey));
        } catch (StripeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_ERROR");
        }
    }

    @Override
    public Intent retrieve(String paymentIntentId) {
        try {
            return intent(call("GET", "/v1/payment_intents/" + enc(paymentIntentId), null, null));
        } catch (StripeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_ERROR");
        }
    }

    @Override
    public Intent cancel(String paymentIntentId) {
        try {
            return intent(call("POST", "/v1/payment_intents/" + enc(paymentIntentId) + "/cancel",
                    List.of(), "ticket-pi-cancel:" + paymentIntentId));
        } catch (StripeException e) {
            // Already succeeded/processing/canceled intents cannot be cancelled:
            // report the authoritative state instead.
            return retrieve(paymentIntentId);
        }
    }

    @Override
    public Refund refund(String idempotencyKey, String paymentIntentId, long amountMinor,
            Map<String, String> metadata) {
        return refund(idempotencyKey, paymentIntentId, amountMinor, null, metadata);
    }

    @Override
    public Refund refund(String idempotencyKey, String paymentIntentId, long amountMinor,
            String currency, Map<String, String> metadata) {
        long amount;
        try {
            amount = toStripe(amountMinor, currency);
        } catch (IllegalArgumentException e) {
            return new Refund(null, "FAILED", StripeAmounts.PRECISION_NOT_SUPPORTED); // nothing was sent
        }
        List<String[]> form = new ArrayList<>();
        form.add(new String[]{"payment_intent", paymentIntentId});
        form.add(new String[]{"amount", Long.toString(amount)});
        metadata.forEach((k, v) -> form.add(new String[]{"metadata[" + k + "]", v}));
        try {
            return refundOf(call("POST", "/v1/refunds", form, idempotencyKey));
        } catch (StripeException e) {
            // 409/429/5xx: Stripe may still execute it. PENDING without an id keeps the refund
            // PROCESSING, and the worker resends it with the same key (PAY-P2-1).
            return StripeErrors.uncertain(e.status())
                    ? new Refund(null, "PENDING", StripeErrors.UNCERTAIN)
                    : new Refund(null, "FAILED", e.errorCode());
        } catch (ResponseStatusException e) {
            return new Refund(null, "PENDING", StripeErrors.UNCERTAIN); // transport error: unknown outcome
        }
    }

    @Override
    public Refund retrieveRefund(String refundId) {
        try {
            return refundOf(call("GET", "/v1/refunds/" + enc(refundId), null, null));
        } catch (StripeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_ERROR");
        }
    }

    /**
     * Ticket amounts are ISO minor units; {@link StripeAmounts} turns them into what Stripe takes
     * (ISK and UGX with two zero decimals, MGA without decimals). Null = already in Stripe units.
     */
    static long toStripe(long minor, String currency) {
        return currency == null ? minor
                : StripeAmounts.toStripe(minor, currency, TicketMoney.digits(currency.trim().toUpperCase()));
    }

    static long fromStripe(long stripeAmount, String currency) {
        return currency == null ? stripeAmount
                : StripeAmounts.fromStripe(stripeAmount, currency, TicketMoney.digits(currency.trim().toUpperCase()));
    }

    private static Intent intent(Map<String, Object> pi) {
        String summary = null;
        Map<String, Object> error = obj(pi.get("last_payment_error"));
        if (!error.isEmpty()) {
            summary = str(error.get("code"));
        }
        String currency = upper(str(pi.get("currency")));
        return new Intent(str(pi.get("id")), str(pi.get("client_secret")), str(pi.get("status")),
                fromStripe(lng(pi.get("amount")), currency), currency, summary);
    }

    private static Refund refundOf(Map<String, Object> r) {
        String status = switch (String.valueOf(r.get("status"))) {
            case "succeeded" -> "SUCCEEDED";
            case "failed", "canceled" -> "FAILED";
            default -> "PENDING";
        };
        return new Refund(str(r.get("id")), status, str(r.get("failure_reason")));
    }

    private static String upper(String s) {
        return s == null ? null : s.toUpperCase();
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
