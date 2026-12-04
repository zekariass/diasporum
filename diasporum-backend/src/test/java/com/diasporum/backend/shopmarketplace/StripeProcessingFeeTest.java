package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.ProcessingFee;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe.StripePaymentProvider;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** PAY-P2-9: the fee is read from the charge's balance transaction, in Stripe's settlement currency. */
class StripeProcessingFeeTest {

    private HttpServer server;
    private final Map<String, String> responses = new ConcurrentHashMap<>();
    private StripePaymentProvider stripe;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String body = responses.getOrDefault(exchange.getRequestURI().getPath(), "{\"error\":{\"code\":\"x\"}}");
            int status = responses.containsKey(exchange.getRequestURI().getPath()) ? 200 : 404;
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        ShopProperties properties = mock(ShopProperties.class);
        when(properties.stripe()).thenReturn(new ShopProperties.Stripe("sk_test_x", null,
                "http://127.0.0.1:" + server.getAddress().getPort(), null, null));
        stripe = new StripePaymentProvider(properties);
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void readsTheFeeFromTheChargesBalanceTransaction() {
        responses.put("/v1/charges/ch_1", "{\"id\":\"ch_1\",\"balance_transaction\":\"txn_1\"}");
        responses.put("/v1/balance_transactions/txn_1",
                "{\"id\":\"txn_1\",\"amount\":3555,\"currency\":\"gbp\",\"fee\":127,\"exchange_rate\":0.79}");
        ProcessingFee fee = stripe.processingFee("ch_1").orElseThrow();
        assertEquals("txn_1", fee.providerReference());
        assertEquals(127, fee.amountMinor());
        assertEquals("GBP", fee.currency());
        assertEquals(0, new BigDecimal("0.79").compareTo(fee.exchangeRate()));
    }

    @Test
    void aChargeNotYetBookedHasNoFeeYet() {
        responses.put("/v1/charges/ch_2", "{\"id\":\"ch_2\",\"balance_transaction\":null}");
        assertTrue(stripe.processingFee("ch_2").isEmpty());
    }
}
