package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.TransferResult;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.ProviderException;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe.StripePaymentProvider;
import java.io.IOException;
import java.net.ServerSocket;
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

    /** A network error on a reversal is an uncertain outcome to resend, never an exception that rolls back a refund. */
    @Test
    void aTransportErrorOnAReversalIsUncertainNotThrown() throws IOException {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }
        ShopProperties properties = mock(ShopProperties.class);
        when(properties.stripe()).thenReturn(new ShopProperties.Stripe("sk_test_x", null,
                "http://127.0.0.1:" + closedPort, null, null));
        TransferResult result = new StripePaymentProvider(properties).reverseTransfer("reversal-k", "tr_1", 100);
        assertEquals("FAILED", result.status());
        assertEquals("PROVIDER_UNCERTAIN", result.failureCode());
    }
}
