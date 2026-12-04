package com.diasporum.backend.payments.stripe;

import java.util.Map;

/**
 * One classification of Stripe failures for every module (PAY-P2-1, DB-B-3).
 *
 * <p>A money-moving call must not be declared failed when Stripe may still complete it:
 * 409 (idempotency key in use: the same request is executing), 429 (rate limited), any 5xx
 * with or without an error code, and transport errors (status 0) leave the outcome unknown.
 * Callers keep such an operation open and retry it with the <em>same</em> idempotency key;
 * only other 4xx responses are definite failures.
 */
public final class StripeErrors {

    /** Failure code for an outcome Stripe has not decided yet. */
    public static final String UNCERTAIN = "PROVIDER_UNCERTAIN";

    private StripeErrors() {
    }

    public static boolean uncertain(int httpStatus) {
        return httpStatus <= 0 || httpStatus == 409 || httpStatus == 429 || httpStatus >= 500;
    }

    /** {@link #UNCERTAIN}, or Stripe's {@code error.code}, or {@code provider_error_<status>}. */
    public static String failureCode(int httpStatus, Map<String, Object> body) {
        if (uncertain(httpStatus)) {
            return UNCERTAIN;
        }
        Object error = body == null ? null : body.get("error");
        Object code = error instanceof Map<?, ?> m ? m.get("code") : null;
        return code == null ? "provider_error_" + httpStatus : String.valueOf(code);
    }
}
