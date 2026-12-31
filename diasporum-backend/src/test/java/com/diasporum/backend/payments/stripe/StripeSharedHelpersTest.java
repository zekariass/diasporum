package com.diasporum.backend.payments.stripe;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class StripeSharedHelpersTest {

    private static final Instant NOW = Instant.parse("2026-12-04T12:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    @Test
    void onlyNonRetryable4xxAreDefiniteFailures() {
        for (int status : new int[] {0, 409, 429, 500, 502, 503}) {
            assertEquals(StripeErrors.UNCERTAIN, StripeErrors.failureCode(status,
                    Map.of("error", Map.of("code", "api_error"))), "status " + status);
        }
        assertEquals("balance_insufficient", StripeErrors.failureCode(400,
                Map.of("error", Map.of("code", "balance_insufficient"))));
        assertEquals("provider_error_404", StripeErrors.failureCode(404, Map.of()));
    }

    /**
     * A key reused with other parameters: Stripe answers 400 idempotency_error (a type, no code). The
     * first request under that key may have been executed, so this is never a definite failure.
     */
    @Test
    void anIdempotencyErrorIsUncertainNotADefiniteFailure() {
        Map<String, Object> idempotencyError = Map.of("error", Map.of("type", "idempotency_error",
                "message", "Keys for idempotent requests can only be used with the same parameters they were first "
                        + "used with."));
        assertEquals(StripeErrors.UNCERTAIN, StripeErrors.failureCode(400, idempotencyError));
        assertEquals(true, StripeErrors.uncertain(400, idempotencyError));
        assertEquals(false, StripeErrors.uncertain(400, Map.of("error", Map.of("type", "invalid_request_error"))));
        assertEquals("parameter_invalid_integer", StripeErrors.failureCode(400, Map.of("error",
                Map.of("type", "invalid_request_error", "code", "parameter_invalid_integer"))));
    }

    @Test
    void platformAndConnectSecretsAreBothAccepted() {
        String payload = "{\"id\":\"evt_1\"}";
        long t = NOW.getEpochSecond();
        List<String> secrets = List.of("whsec_platform", "whsec_connect");
        assertDoesNotThrow(() -> StripeSignatures.verify(payload,
                StripeSignatures.header("whsec_platform", t, payload), secrets, CLOCK));
        assertDoesNotThrow(() -> StripeSignatures.verify(payload,
                StripeSignatures.header("whsec_connect", t, payload), secrets, CLOCK));
        for (String header : new String[] {StripeSignatures.header("whsec_other", t, payload),
                StripeSignatures.header("whsec_connect", t - 301, payload), "garbage", null}) {
            var e = assertThrows(ResponseStatusException.class,
                    () -> StripeSignatures.verify(payload, header, secrets, CLOCK));
            assertEquals("WEBHOOK_SIGNATURE_INVALID", e.getReason());
        }
        assertThrows(ResponseStatusException.class, () -> StripeSignatures.verify(payload,
                StripeSignatures.header("whsec_platform", t, payload), List.of("", " "), CLOCK));
    }
}
