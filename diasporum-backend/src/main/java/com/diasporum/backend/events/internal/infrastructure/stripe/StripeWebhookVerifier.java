package com.diasporum.backend.events.internal.infrastructure.stripe;

import static com.diasporum.backend.events.internal.infrastructure.stripe.StripeHttp.obj;
import static com.diasporum.backend.events.internal.infrastructure.stripe.StripeHttp.str;

import com.diasporum.backend.events.internal.application.ticketing.TicketingProperties;
import com.diasporum.backend.payments.stripe.StripeSignatures;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe webhook signature verification (scheme v1: HMAC-SHA256 over
 * {@code timestamp + "." + rawBody}, constant-time compare, 300 s tolerance).
 * Nothing in the payload is trusted until this passes.
 */
@Component
public class StripeWebhookVerifier {
    private final String secret;
    private final Clock clock;

    @org.springframework.beans.factory.annotation.Autowired
    public StripeWebhookVerifier(TicketingProperties properties) {
        this(properties.stripe().webhookSecret(), Clock.systemUTC());
    }

    StripeWebhookVerifier(String secret, Clock clock) {
        this.secret = secret;
        this.clock = clock;
    }

    /** A verified event: id, type and the {@code data.object} map. */
    public record VerifiedEvent(String id, String type, Map<String, Object> object) {
    }

    public VerifiedEvent verify(String payload, String signatureHeader) {
        StripeSignatures.verify(payload, signatureHeader, List.of(secret == null ? "" : secret), clock);
        Map<String, Object> event = StripeHttp.parse(payload);
        String id = str(event.get("id"));
        String type = str(event.get("type"));
        if (id == null || type == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "WEBHOOK_PAYLOAD_INVALID");
        }
        return new VerifiedEvent(id, type, obj(obj(event.get("data")).get("object")));
    }

    /** Signs a payload the way Stripe does; used by tests and local tooling. */
    public static String signatureHeader(String secret, long timestamp, String payload) {
        return StripeSignatures.header(secret, timestamp, payload);
    }
}
