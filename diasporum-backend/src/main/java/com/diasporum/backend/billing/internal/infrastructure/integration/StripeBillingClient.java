package com.diasporum.backend.billing.internal.infrastructure.integration;

import com.diasporum.backend.payments.stripe.StripeSignatures;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * Stripe REST client for subscription billing (platform account, no SDK, no Connect). The secret
 * key never leaves the backend; the app only receives a Checkout Session URL.
 *
 * <p>Configuration ({@code diasporum.billing.stripe.*}): {@code STRIPE_SECRET_KEY} (the platform
 * account key shared with ticketing), {@code STRIPE_BILLING_WEBHOOK_SECRET} (signing secret of the
 * {@code /api/v1/billing/webhooks/stripe} endpoint) and {@code STRIPE_API_BASE}. A blank key makes
 * every call fail closed with 503 PAYMENT_PROVIDER_UNAVAILABLE, like ticketing.
 */
@Component
public class StripeBillingClient {

    public static final String PROVIDER_KEY = "STRIPE";

    private static final ObjectMapper JSON = new ObjectMapper();

    private final String secretKey;
    private final String webhookSecret;
    private final String apiBase;
    private final Clock clock;
    private final HttpClient http;

    @Autowired
    public StripeBillingClient(@Value("${diasporum.billing.stripe.secret-key:}") String secretKey,
            @Value("${diasporum.billing.stripe.webhook-secret:}") String webhookSecret,
            @Value("${diasporum.billing.stripe.api-base:https://api.stripe.com}") String apiBase) {
        this(secretKey, webhookSecret, apiBase, Clock.systemUTC());
    }

    public StripeBillingClient(String secretKey, String webhookSecret, String apiBase, Clock clock) {
        this.secretKey = secretKey == null ? "" : secretKey.trim();
        this.webhookSecret = webhookSecret == null ? "" : webhookSecret.trim();
        String base = apiBase == null || apiBase.isBlank() ? "https://api.stripe.com" : apiBase.trim();
        this.apiBase = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
        this.clock = clock;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    }

    /** A secret key is set, so API calls can be made. */
    public boolean configured() {
        return !secretKey.isEmpty();
    }

    /** The billing webhook signing secret is set, so Stripe can tell us about completed checkouts. */
    public boolean webhookConfigured() {
        return !webhookSecret.isEmpty();
    }

    /** Stripe answered with a non-2xx status. */
    public static final class StripeApiException extends RuntimeException {
        private final int status;
        private final Map<String, Object> body;

        StripeApiException(int status, Map<String, Object> body) {
            super("stripe status " + status);
            this.status = status;
            this.body = body;
        }

        public int status() {
            return status;
        }

        public Map<String, Object> body() {
            return body;
        }
    }

    /** A verified event: id, type and the {@code data.object} map (only an object id is used from it). */
    public record VerifiedEvent(String id, String type, Map<String, Object> object) {
    }

    // ------------------------------------------------------------------ API

    public Map<String, Object> createCheckoutSession(List<String[]> form, String idempotencyKey) {
        return call("POST", "/v1/checkout/sessions", form, idempotencyKey);
    }

    public Map<String, Object> checkoutSession(String sessionId) {
        return call("GET", "/v1/checkout/sessions/" + enc(sessionId), null, null);
    }

    public Map<String, Object> expireCheckoutSession(String sessionId) {
        return call("POST", "/v1/checkout/sessions/" + enc(sessionId) + "/expire", List.of(), null);
    }

    public Map<String, Object> createRefund(List<String[]> form, String idempotencyKey) {
        return call("POST", "/v1/refunds", form, idempotencyKey);
    }

    /**
     * Verifies {@code Stripe-Signature} over the raw body with the billing webhook secret (400
     * WEBHOOK_SIGNATURE_INVALID otherwise, including when no secret is configured). Nothing from the
     * payload may be stored or used before this returns.
     */
    public VerifiedEvent verifyWebhook(String payload, String signatureHeader) {
        StripeSignatures.verify(payload, signatureHeader, List.of(webhookSecret), clock);
        Map<String, Object> event = parse(payload);
        String id = str(event.get("id"));
        String type = str(event.get("type"));
        if (id == null || type == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "WEBHOOK_PAYLOAD_INVALID");
        }
        return new VerifiedEvent(id, type, obj(obj(event.get("data")).get("object")));
    }

    // ------------------------------------------------------------------ HTTP

    private Map<String, Object> call(String method, String path, List<String[]> form, String idempotencyKey) {
        if (!configured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(apiBase + path))
                .timeout(Duration.ofSeconds(20))
                .header("Authorization", "Bearer " + secretKey);
        if (idempotencyKey != null) {
            builder.header("Idempotency-Key", idempotencyKey);
        }
        if (form != null) {
            builder.header("Content-Type", "application/x-www-form-urlencoded");
            builder.method(method, HttpRequest.BodyPublishers.ofString(form(form)));
        } else {
            builder.method(method, HttpRequest.BodyPublishers.noBody());
        }
        try {
            HttpResponse<String> response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            Map<String, Object> parsed = parse(response.body());
            if (response.statusCode() / 100 != 2) {
                throw new StripeApiException(response.statusCode(), parsed);
            }
            return parsed;
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PROVIDER_UNREACHABLE");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PROVIDER_UNREACHABLE");
        }
    }

    static String form(List<String[]> pairs) {
        return pairs.stream().map(p -> URLEncoder.encode(p[0], StandardCharsets.UTF_8) + "="
                + URLEncoder.encode(p[1], StandardCharsets.UTF_8)).collect(Collectors.joining("&"));
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> parse(String body) {
        if (body == null || body.isBlank()) {
            return new LinkedHashMap<>();
        }
        try {
            Object value = JSON.readValue(body, Object.class);
            return value instanceof Map<?, ?> map ? (Map<String, Object>) map : new LinkedHashMap<>();
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> obj(Object value) {
        return value instanceof Map<?, ?> m ? (Map<String, Object>) m : new LinkedHashMap<>();
    }

    public static String str(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    /** An expandable field: the id whether Stripe returned the id or the expanded object. */
    public static String id(Object value) {
        return value instanceof Map<?, ?> m ? str(m.get("id")) : str(value);
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
