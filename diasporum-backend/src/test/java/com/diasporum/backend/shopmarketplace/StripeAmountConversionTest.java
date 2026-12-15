package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.CheckoutLine;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.HostedCheckoutRequest;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe.StripePaymentProvider;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** Every amount the Stripe adapter sends or reads goes through StripeAmounts (ISO minor units vs Stripe's). */
class StripeAmountConversionTest {
    private HttpServer server;
    private final List<String> bodies = new CopyOnWriteArrayList<>();
    private StripePaymentProvider stripe;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            bodies.add(URLDecoder.decode(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                    StandardCharsets.UTF_8));
            String path = exchange.getRequestURI().getPath();
            String json = path.startsWith("/v1/checkout") ? "{\"id\":\"cs_1\",\"url\":\"https://pay\"}"
                    : path.startsWith("/v1/refunds") ? "{\"id\":\"re_1\",\"status\":\"succeeded\"}"
                    : "{\"id\":\"tr_1\"}";
            byte[] out = json.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, out.length);
            exchange.getResponseBody().write(out);
            exchange.close();
        });
        server.start();
        ShopProperties properties = mock(ShopProperties.class);
        when(properties.stripe()).thenReturn(new ShopProperties.Stripe("sk_test_x", null,
                "http://127.0.0.1:" + server.getAddress().getPort(), null, null));
        stripe = new StripePaymentProvider(properties); // ISO exponents from the JDK
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void checkoutUnitAmountsAreSentInStripePrecision() {
        stripe.createHostedCheckout(new HostedCheckoutRequest("k1", "ISK", List.of(new CheckoutLine("Order", 1500, 1)),
                "g", "https://ok", "https://cancel", Instant.now().plusSeconds(3600), Map.of()));
        assertTrue(bodies.getLast().contains("line_items[0][price_data][unit_amount]=150000"), bodies.getLast());

        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> stripe.createHostedCheckout(
                new HostedCheckoutRequest("k2", "KWD", List.of(new CheckoutLine("Order", 1235, 1)), "g", "https://ok",
                        "https://cancel", Instant.now().plusSeconds(3600), Map.of())));
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", e.getReason());
        assertEquals(1, bodies.size(), "nothing sent for an unrepresentable amount");
    }

    @Test
    void ugandanShillingsAreConvertedOnEveryCall() {
        stripe.createHostedCheckout(new HostedCheckoutRequest("u1", "UGX",
                List.of(new CheckoutLine("Order", 50_000, 1)), "g", "https://ok", "https://cancel",
                Instant.now().plusSeconds(3600), Map.of()));
        assertTrue(bodies.getLast().contains("line_items[0][price_data][unit_amount]=5000000"), bodies.getLast());
        stripe.refund("u2", "pi_1", 20_000, "UGX", "requested_by_customer");
        assertTrue(bodies.getLast().contains("amount=2000000&"), bodies.getLast());
        stripe.transfer("u3", 45_000, "UGX", "acct_1", "g", null);
        assertTrue(bodies.getLast().contains("amount=4500000&"), bodies.getLast());
        stripe.reverseTransfer("u4", "tr_1", 700, "UGX");
        assertTrue(bodies.getLast().contains("amount=70000"), bodies.getLast());
        assertEquals(50_000, stripe.fromProviderAmount(5_000_000, "UGX"));
        assertEquals(1, stripe.amountQuantum("UGX"));
    }

    @Test
    void transfersRefundsAndReversalsAreConvertedOrDefinitelyRefused() {
        assertEquals("SUCCEEDED", stripe.transfer("t1", 2500, "MGA", "acct_1", "g", null).status());
        assertTrue(bodies.getLast().contains("amount=25&"), bodies.getLast());
        assertEquals("SUCCEEDED", stripe.refund("r1", "pi_1", 1230, "KWD", "requested_by_customer").status());
        assertTrue(bodies.getLast().contains("amount=1230&"), bodies.getLast());
        assertEquals("SUCCEEDED", stripe.reverseTransfer("v1", "tr_1", 700, "ISK").status());
        assertTrue(bodies.getLast().contains("amount=70000"), bodies.getLast());
        int sent = bodies.size();

        var transfer = stripe.transfer("t2", 2550, "MGA", "acct_1", "g", null);
        assertEquals("FAILED", transfer.status());
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", transfer.failureCode());
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", stripe.refund("r2", "pi_1", 1235, "KWD", "x").failureCode());
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", stripe.reverseTransfer("v2", "tr_1", 1235, "BHD").failureCode());
        assertEquals(sent, bodies.size(), "a definite refusal never reaches Stripe");
    }

    @Test
    void amountsReadFromStripeAreIsoMinorUnits() {
        assertEquals(2500, stripe.fromProviderAmount(25, "MGA"));
        assertEquals(1500, stripe.fromProviderAmount(150000, "ISK"));
        assertEquals(4599, stripe.fromProviderAmount(4599, "USD"));
        assertEquals(10, stripe.amountQuantum("KWD"));
        assertEquals(100, stripe.amountQuantum("MGA"));
        assertEquals(1, stripe.amountQuantum("USD"));
    }
}
