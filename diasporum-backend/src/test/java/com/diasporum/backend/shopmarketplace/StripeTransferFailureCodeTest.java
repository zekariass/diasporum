package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.TransferResult;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.ProviderException;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe.StripePaymentProvider;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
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

    /**
     * Against a local stand-in for Stripe's idempotency layer: a transfer resent under its key with
     * another amount is refused with 400 idempotency_error. The first request under that key may have
     * moved the money, so the answer is uncertain: a definite failure would release the reservation
     * and let an admin re-queue under a new key, paying the seller twice.
     */
    @Test
    void aTransferKeyReusedWithAnotherAmountIsUncertain() throws IOException {
        Map<String, String> bodiesByKey = new ConcurrentHashMap<>();
        HttpServer stripe = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stripe.createContext("/v1/transfers", exchange -> {
            String key = exchange.getRequestHeaders().getFirst("Idempotency-Key");
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String first = bodiesByKey.putIfAbsent(key, body);
            boolean sameRequest = first == null || first.equals(body);
            byte[] answer = (sameRequest ? "{\"id\":\"tr_1\",\"object\":\"transfer\"}"
                    : "{\"error\":{\"type\":\"idempotency_error\",\"message\":\"Keys for idempotent requests can only "
                            + "be used with the same parameters they were first used with.\"}}")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(sameRequest ? 200 : 400, answer.length);
            exchange.getResponseBody().write(answer);
            exchange.close();
        });
        stripe.start();
        try {
            ShopProperties properties = mock(ShopProperties.class);
            when(properties.stripe()).thenReturn(new ShopProperties.Stripe("sk_test_x", null,
                    "http://127.0.0.1:" + stripe.getAddress().getPort(), null, null));
            StripePaymentProvider provider = new StripePaymentProvider(properties);
            TransferResult sent = provider.transfer("transfer-1", 4500, "USD", "acct_1", "order-1", "ch_1");
            assertEquals("SUCCEEDED", sent.status());
            assertEquals("tr_1", provider.transfer("transfer-1", 4500, "USD", "acct_1", "order-1", "ch_1").providerId());

            TransferResult reAmounted = provider.transfer("transfer-1", 3500, "USD", "acct_1", "order-1", "ch_1");
            assertEquals("FAILED", reAmounted.status());
            assertEquals("PROVIDER_UNCERTAIN", reAmounted.failureCode());
        } finally {
            stripe.stop(0);
        }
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
