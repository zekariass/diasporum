package com.diasporum.backend.billing.internal.infrastructure.integration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import com.diasporum.backend.billing.internal.domain.BillingModels.PriceOption;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.stripe.StripeSignatures;
import com.sun.net.httpserver.HttpServer;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** The billing Stripe adapter against a local stub (no network, no real keys). */
class StripeBillingPaymentProviderTest {

    private static final Instant NOW = Instant.parse("2026-12-30T10:15:42Z");
    private static final String RETURN = "https://api.diasporum.test/api/v1/billing/checkout/return";

    private HttpServer server;
    /** method, path, idempotency key, body, authorization */
    private final List<String[]> requests = new CopyOnWriteArrayList<>();
    private volatile String sessionBody = "{}";
    private volatile int refundStatus = 200;
    private PaymentsApi payments;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String path = exchange.getRequestURI().getPath();
            requests.add(new String[] {exchange.getRequestMethod(), path,
                exchange.getRequestHeaders().getFirst("Idempotency-Key"), body,
                exchange.getRequestHeaders().getFirst("Authorization")});
            int status = 200;
            String response;
            if (path.equals("/v1/checkout/sessions") && "POST".equals(exchange.getRequestMethod())) {
                response = "{\"id\":\"cs_test_1\",\"url\":\"https://checkout.stripe.test/c/cs_test_1\","
                        + "\"expires_at\":" + NOW.plus(Duration.ofHours(1)).getEpochSecond() + "}";
            } else if (path.equals("/v1/checkout/sessions/cs_test_1")) {
                response = sessionBody;
            } else if (path.equals("/v1/refunds")) {
                status = refundStatus;
                response = status == 200 ? "{\"id\":\"re_1\",\"status\":\"succeeded\"}"
                        : "{\"error\":{\"code\":\"charge_already_refunded\"}}";
            } else {
                status = 404;
                response = "{\"error\":{\"code\":\"resource_missing\"}}";
            }
            byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        payments = mock(PaymentsApi.class);
        when(payments.currencyMinorUnit(anyString())).thenAnswer(inv -> switch ((String) inv.getArgument(0)) {
            case "JPY", "UGX" -> 0;
            case "KWD" -> 3;
            default -> 2;
        });
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private String base() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private StripeBillingPaymentProvider provider(String key, String webhookSecret, String returnUrl) {
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        return new StripeBillingPaymentProvider(new StripeBillingClient(key, webhookSecret, base(), clock), payments,
                returnUrl, Duration.ofHours(1), clock);
    }

    private StripeBillingPaymentProvider provider() {
        return provider("sk_test_placeholder", "whsec_placeholder", RETURN);
    }

    private static CheckoutCommand command(UUID paymentId, String arrangement, String amount, String currency) {
        PriceOption price = new PriceOption(UUID.randomUUID(), UUID.randomUUID(), "SILVER", "Silver", null, currency,
                new BigDecimal(amount), "MONTH", 1, arrangement, true, null);
        return new CheckoutCommand(UUID.randomUUID(), UUID.randomUUID(), "GB", price, "STRIPE", null,
                UUID.randomUUID(), paymentId, new BigDecimal(amount), currency, Map.of(), "buyer@example.test", null);
    }

    private static Map<String, String> form(String body) {
        return Arrays.stream(body.split("&")).map(p -> p.split("=", 2)).collect(Collectors.toMap(
                p -> URLDecoder.decode(p[0], StandardCharsets.UTF_8),
                p -> URLDecoder.decode(p[1], StandardCharsets.UTF_8)));
    }

    @Test
    void failsClosedWithoutKeyWebhookSecretOrHttpsReturnUrl() {
        assertTrue(provider().available(Map.of()));
        assertFalse(provider("", "whsec_placeholder", RETURN).available(Map.of()));
        assertFalse(provider("sk_test_placeholder", "", RETURN).available(Map.of()));
        assertFalse(provider("sk_test_placeholder", "whsec_placeholder", "").available(Map.of()));
        assertFalse(provider("sk_test_placeholder", "whsec_placeholder", "http://insecure.test/r").available(Map.of()));

        var e = assertThrows(ResponseStatusException.class,
                () -> provider("", "whsec_placeholder", RETURN).initiate(command(UUID.randomUUID(), "PREPAID", "9.99",
                        "GBP")));
        assertEquals("PAYMENT_PROVIDER_UNAVAILABLE", e.getReason());
        assertEquals(503, e.getStatusCode().value());
        assertTrue(requests.isEmpty());
        // The registry refuses an unconfigured adapter before it is ever asked to initiate.
        var registry = new PaymentProviderRegistry(List.of(provider("", "", "")));
        assertEquals("PAYMENT_PROVIDER_NOT_CONFIGURED", assertThrows(ResponseStatusException.class,
                () -> registry.require("STRIPE", Map.of())).getReason());
    }

    @Test
    void createsAHostedCheckoutSessionForAPrepaidTerm() {
        UUID paymentId = UUID.randomUUID();
        var initiation = provider().initiate(command(paymentId, "PREPAID", "9.99", "GBP"));

        assertEquals("REQUIRES_ACTION", initiation.status());
        assertEquals("https://checkout.stripe.test/c/cs_test_1", initiation.details().get(PaymentProvider.HOSTED_CHECKOUT_URL));
        assertEquals("cs_test_1", initiation.details().get(PaymentProvider.PROVIDER_PAYMENT_ID));
        assertEquals(RETURN, initiation.details().get(PaymentProvider.RETURN_URL_PREFIX));
        assertEquals(NOW.plus(Duration.ofHours(1)).toString(),
                initiation.details().get(PaymentProvider.HOSTED_CHECKOUT_EXPIRES_AT));

        String[] request = requests.getFirst();
        assertEquals("POST", request[0]);
        assertEquals("Bearer sk_test_placeholder", request[4]);
        long expires = NOW.plus(Duration.ofHours(1)).getEpochSecond() / 60 * 60;
        assertEquals("billing-checkout:" + paymentId + ":" + expires, request[2]);
        Map<String, String> sent = form(request[3]);
        assertEquals("payment", sent.get("mode"));
        assertEquals("card", sent.get("payment_method_types[0]"));
        assertEquals(paymentId.toString(), sent.get("client_reference_id"));
        assertEquals("999", sent.get("line_items[0][price_data][unit_amount]"));
        assertEquals("gbp", sent.get("line_items[0][price_data][currency]"));
        assertEquals("1", sent.get("line_items[0][quantity]"));
        assertEquals("Diasporum Silver", sent.get("line_items[0][price_data][product_data][name]"));
        assertEquals(Long.toString(expires), sent.get("expires_at"));
        assertEquals("buyer@example.test", sent.get("customer_email"));
        assertEquals("BILLING_SUBSCRIPTION", sent.get("metadata[purpose]"));
        assertEquals(paymentId.toString(), sent.get("metadata[billing_payment_id]"));
        assertEquals(paymentId.toString(), sent.get("payment_intent_data[metadata][billing_payment_id]"));
        assertEquals(RETURN + "?paymentId=" + paymentId + "&result=success", sent.get("success_url"));
        assertEquals(RETURN + "?paymentId=" + paymentId + "&result=cancelled", sent.get("cancel_url"));
    }

    @Test
    void aOneTimePurchaseIsNamedOnTheCheckoutPageAndReturnsWhereItStarted() {
        UUID paymentId = UUID.randomUUID();
        String site = "https://diasporum.test/business/paid";
        var initiation = provider().initiate(new CheckoutCommand(UUID.randomUUID(), UUID.randomUUID(), "GB", null,
                "STRIPE", "CARD", UUID.randomUUID(), paymentId, new BigDecimal("40.00"), "GBP", Map.of(), null, null,
                "Diasporum ad budget", site));

        assertEquals(site, initiation.details().get(PaymentProvider.RETURN_URL_PREFIX));
        Map<String, String> sent = form(requests.getFirst()[3]);
        assertEquals("Diasporum ad budget", sent.get("line_items[0][price_data][product_data][name]"));
        assertEquals("4000", sent.get("line_items[0][price_data][unit_amount]"));
        assertEquals(site + "?paymentId=" + paymentId + "&result=success", sent.get("success_url"));
        assertEquals(site + "?paymentId=" + paymentId + "&result=cancelled", sent.get("cancel_url"));
    }

    @Test
    void convertsAmountsToStripePrecisionAndRefusesWhatCannotBeExact() {
        var p = provider();
        assertEquals(500, p.toStripe(new BigDecimal("500"), "JPY"));
        assertEquals(50000, p.toStripe(new BigDecimal("500"), "UGX")); // two zero decimals at Stripe
        assertEquals(1230, p.toStripe(new BigDecimal("1.230"), "KWD"));
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", assertThrows(ResponseStatusException.class,
                () -> p.toStripe(new BigDecimal("9.995"), "GBP")).getReason());
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", assertThrows(ResponseStatusException.class,
                () -> p.toStripe(new BigDecimal("1.234"), "KWD")).getReason()); // last digit must be 0
        assertEquals(0, new BigDecimal("9.99").compareTo(p.fromStripe(999, "GBP")));
        assertEquals(0, new BigDecimal("500").compareTo(p.fromStripe(50000, "UGX")));
    }

    @Test
    void refusesRecurringArrangements() {
        var e = assertThrows(ResponseStatusException.class,
                () -> provider().initiate(command(UUID.randomUUID(), "RECURRING", "9.99", "GBP")));
        assertEquals("PAYMENT_PROVIDER_ARRANGEMENT_UNSUPPORTED", e.getReason());
        assertTrue(requests.isEmpty());
    }

    @Test
    void retrieveReadsTheSessionFromStripeAndChecksItBelongsToThePayment() {
        UUID paymentId = UUID.randomUUID();
        var payment = new BillingPaymentView(paymentId, UUID.randomUUID(), UUID.randomUUID(), "STRIPE", "cs_test_1",
                "PENDING", new BigDecimal("9.99"), "GBP");

        sessionBody = session(paymentId, "open", "unpaid");
        assertEquals("PENDING", provider().retrieve(payment, Map.of()).orElseThrow().status());

        sessionBody = session(paymentId, "complete", "paid");
        var paid = provider().retrieve(payment, Map.of()).orElseThrow();
        assertEquals("SUCCEEDED", paid.status());
        assertEquals(0, new BigDecimal("9.99").compareTo(paid.amount()));
        assertEquals("GBP", paid.currencyCode());
        assertEquals("pi_1", paid.providerPaymentId());

        sessionBody = session(paymentId, "expired", "unpaid");
        var expired = provider().retrieve(payment, Map.of()).orElseThrow();
        assertEquals("FAILED", expired.status());
        assertEquals("EXPIRED", expired.failureCode());

        // A session that names another payment never settles this one.
        sessionBody = session(UUID.randomUUID(), "complete", "paid");
        assertTrue(provider().retrieve(payment, Map.of()).isEmpty());

        // No key: nothing is asked.
        int before = requests.size();
        assertTrue(provider("", "", RETURN).retrieve(payment, Map.of()).isEmpty());
        assertEquals(before, requests.size());
    }

    @Test
    void refundsTheSessionsPaymentIntentWithAStableIdempotencyKey() {
        UUID paymentId = UUID.randomUUID();
        var payment = new BillingPaymentView(paymentId, null, null, "STRIPE", "cs_test_1", "SUCCEEDED",
                new BigDecimal("9.99"), "GBP");
        sessionBody = session(paymentId, "complete", "paid");
        var refund = provider().refund(payment, new BigDecimal("4.00"));
        assertTrue(refund.accepted());
        assertEquals("re_1", refund.providerRefundId());
        String[] request = requests.getLast();
        assertEquals("/v1/refunds", request[1]);
        assertEquals("billing-refund:" + paymentId + ":400", request[2]);
        assertEquals("pi_1", form(request[3]).get("payment_intent"));
        assertEquals("400", form(request[3]).get("amount"));

        refundStatus = 400;
        var declined = provider().refund(payment, new BigDecimal("4.00"));
        assertFalse(declined.accepted());
        assertEquals("charge_already_refunded", declined.message());

        refundStatus = 503;
        var uncertain = provider().refund(payment, new BigDecimal("4.00"));
        assertTrue(uncertain.accepted());
        assertEquals("PENDING", uncertain.status());
        assertNull(uncertain.providerRefundId());
    }

    @Test
    void webhookSignaturesAreVerifiedWithTheBillingSecret() {
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        var client = new StripeBillingClient("sk_test_placeholder", "whsec_placeholder", base(), clock);
        String payload = "{\"id\":\"evt_1\",\"type\":\"checkout.session.completed\",\"data\":{\"object\":"
                + "{\"id\":\"cs_test_1\"}}}";
        var event = client.verifyWebhook(payload, StripeSignatures.header("whsec_placeholder", NOW.getEpochSecond(),
                payload));
        assertEquals("evt_1", event.id());
        assertEquals("cs_test_1", event.object().get("id"));

        for (String header : new String[] {null, "t=1,v1=00",
            StripeSignatures.header("whsec_other", NOW.getEpochSecond(), payload),
            StripeSignatures.header("whsec_placeholder", NOW.getEpochSecond() - 301, payload)}) {
            assertEquals("WEBHOOK_SIGNATURE_INVALID", assertThrows(ResponseStatusException.class,
                    () -> client.verifyWebhook(payload, header)).getReason());
        }
        // No webhook secret configured: nothing verifies.
        var unconfigured = new StripeBillingClient("sk_test_placeholder", "", base(), clock);
        assertThrows(ResponseStatusException.class, () -> unconfigured.verifyWebhook(payload,
                StripeSignatures.header("whsec_placeholder", NOW.getEpochSecond(), payload)));
    }

    private static String session(UUID paymentId, String status, String paymentStatus) {
        return "{\"id\":\"cs_test_1\",\"object\":\"checkout.session\",\"client_reference_id\":\"" + paymentId
                + "\",\"status\":\"" + status + "\",\"payment_status\":\"" + paymentStatus
                + "\",\"amount_total\":999,\"currency\":\"gbp\",\"payment_intent\":\"pi_1\","
                + "\"metadata\":{\"purpose\":\"BILLING_SUBSCRIPTION\",\"billing_payment_id\":\"" + paymentId + "\"}}";
    }
}
