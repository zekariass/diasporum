package com.diasporum.backend.payments.stripe;

import java.util.Map;

/**
 * One classification of Stripe failures for every module (PAY-P2-1, DB-B-3).
 *
 * <p>A money-moving call must not be declared failed when Stripe may still complete it:
 * 409 (idempotency key in use: the same request is executing), 429 (rate limited), any 5xx
 * with or without an error code, and transport errors (status 0) leave the outcome unknown.
 * So does a 400 {@code idempotency_error}: the key was already used with other parameters, so
 * the first request under it may have moved the money. Callers keep such an operation open and
 * retry it with the <em>same</em> idempotency key; only other 4xx responses are definite failures.
 */
public final class StripeErrors {

    /** Failure code for an outcome Stripe has not decided yet. */
    public static final String UNCERTAIN = "PROVIDER_UNCERTAIN";

    /** Stripe's error type for a key reused with other parameters (HTTP 400, no error code). */
    static final String IDEMPOTENCY_ERROR = "idempotency_error";

    private StripeErrors() {
    }

    /** By status alone; prefer {@link #uncertain(int, Map)}, which also reads the error type. */
    public static boolean uncertain(int httpStatus) {
        return httpStatus <= 0 || httpStatus == 409 || httpStatus == 429 || httpStatus >= 500;
    }

    /** Whether Stripe may still have executed the request this answer belongs to. */
    public static boolean uncertain(int httpStatus, Map<String, Object> body) {
        return uncertain(httpStatus) || IDEMPOTENCY_ERROR.equals(error(body, "type"));
    }

    /** {@link #UNCERTAIN}, or Stripe's {@code error.code}, or {@code provider_error_<status>}. */
    public static String failureCode(int httpStatus, Map<String, Object> body) {
        if (uncertain(httpStatus, body)) {
            return UNCERTAIN;
        }
        Object code = error(body, "code");
        return code == null ? "provider_error_" + httpStatus : String.valueOf(code);
    }

    private static Object error(Map<String, Object> body, String field) {
        Object error = body == null ? null : body.get("error");
        return error instanceof Map<?, ?> m ? m.get(field) : null;
    }
}
