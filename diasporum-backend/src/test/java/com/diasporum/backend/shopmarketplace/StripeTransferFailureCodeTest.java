package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.ProviderException;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe.StripePaymentProvider;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** PAY-P2-1: transfer errors that may still complete at Stripe must never read as definite failures. */
class StripeTransferFailureCodeTest {

    private static ProviderException error(int status, String code) {
        return new ProviderException(status, code == null ? Map.of()
                : Map.of("error", Map.of("code", code)));
    }

    @Test
    void inFlightRateLimitedAndServerErrorsAreUncertain() {
        assertEquals("PROVIDER_UNCERTAIN", StripePaymentProvider.transferFailureCode(error(409, "idempotency_key_in_use")));
        assertEquals("PROVIDER_UNCERTAIN", StripePaymentProvider.transferFailureCode(error(429, "rate_limit")));
        assertEquals("PROVIDER_UNCERTAIN", StripePaymentProvider.transferFailureCode(error(500, "api_error")));
        assertEquals("PROVIDER_UNCERTAIN", StripePaymentProvider.transferFailureCode(error(503, null)));
    }

    @Test
    void clientErrorsKeepTheirStripeCode() {
        assertEquals("balance_insufficient", StripePaymentProvider.transferFailureCode(error(400, "balance_insufficient")));
        assertEquals("provider_error_402", StripePaymentProvider.transferFailureCode(error(402, null)));
    }
}
