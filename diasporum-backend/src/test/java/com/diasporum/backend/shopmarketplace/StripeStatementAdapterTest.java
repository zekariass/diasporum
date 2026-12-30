package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.shopmarketplace.internal.application.ProviderStatementAdapter;
import com.diasporum.backend.shopmarketplace.internal.application.ProviderStatementAdapter.StatementLine;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe.StripeStatementAdapter;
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

/** Stripe balance transactions as a statement, against a local stub (no network, no real keys). */
class StripeStatementAdapterTest {

    private static final Instant FROM = Instant.parse("2026-12-01T00:00:00Z");
    private static final Instant TO = Instant.parse("2026-12-02T00:00:00Z");

    private HttpServer server;
    private final List<String> queries = new CopyOnWriteArrayList<>();
    private final List<String> auth = new CopyOnWriteArrayList<>();
    private volatile int status = 200;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/balance_transactions", exchange -> {
            String query = URLDecoder.decode(exchange.getRequestURI().getRawQuery(), StandardCharsets.UTF_8);
            queries.add(query);
            auth.add(exchange.getRequestHeaders().getFirst("Authorization"));
            String body = status != 200 ? "{\"error\":{\"code\":\"api_error\"}}"
                    : query.contains("starting_after=txn_2") ? PAGE_2 : PAGE_1;
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private StripeStatementAdapter adapter(String key, int maxPages) {
        ShopProperties properties = mock(ShopProperties.class);
        when(properties.stripe()).thenReturn(new ShopProperties.Stripe(key, null,
                "http://127.0.0.1:" + server.getAddress().getPort(), null, null));
        return new StripeStatementAdapter(properties, null, maxPages);
    }

    /** A USD charge settled into a GBP balance, a refund, and a JPY Connect transfer. */
    private static final String PAGE_1 = "{\"object\":\"list\",\"has_more\":true,\"data\":["
            + "{\"id\":\"txn_1\",\"type\":\"charge\",\"amount\":3950,\"currency\":\"gbp\",\"created\":1764547200,"
            + "\"source\":{\"id\":\"ch_1\",\"object\":\"charge\",\"amount\":5000,\"currency\":\"usd\","
            + "\"payment_intent\":\"pi_1\",\"transfer_group\":\"order-1\"}},"
            + "{\"id\":\"txn_2\",\"type\":\"refund\",\"amount\":-500,\"currency\":\"usd\",\"created\":1764547300,"
            + "\"source\":{\"id\":\"re_1\",\"object\":\"refund\",\"amount\":500,\"currency\":\"usd\","
            + "\"charge\":\"ch_1\",\"payment_intent\":\"pi_1\"}}]}";
    private static final String PAGE_2 = "{\"object\":\"list\",\"has_more\":false,\"data\":["
            + "{\"id\":\"txn_3\",\"type\":\"transfer\",\"amount\":-1200,\"currency\":\"jpy\",\"created\":1764547400,"
            + "\"source\":{\"id\":\"tr_1\",\"object\":\"transfer\",\"amount\":1200,\"currency\":\"jpy\"}},"
            + "{\"id\":\"txn_4\",\"type\":\"charge\",\"amount\":2000,\"currency\":\"usd\",\"created\":1764547500,"
            + "\"source\":{\"id\":\"ch_ticket\",\"object\":\"charge\",\"amount\":2000,\"currency\":\"usd\"}},"
            + "{\"id\":\"txn_5\",\"type\":\"payout\",\"amount\":-9000,\"currency\":\"gbp\",\"created\":1764547600,"
            + "\"source\":{\"id\":\"po_1\",\"object\":\"payout\",\"amount\":9000,\"currency\":\"gbp\"}},"
            + "{\"id\":\"txn_6\",\"type\":\"adjustment\",\"amount\":-5000,\"currency\":\"usd\",\"created\":1764547700,"
            + "\"source\":{\"id\":\"dp_1\",\"object\":\"dispute\",\"amount\":5000,\"currency\":\"usd\",\"charge\":\"ch_1\"}},"
            + "{\"id\":\"txn_7\",\"type\":\"stripe_fee\",\"amount\":-150,\"currency\":\"gbp\",\"created\":1764547800,"
            + "\"source\":null}]}";

    @Test
    void readsEveryPageAndNormalisesLines() {
        var statement = adapter("sk_test_placeholder", 10).statement(FROM, TO);
        assertTrue(statement.complete());
        assertEquals(7, statement.lines().size());
        assertEquals(2, queries.size());
        assertTrue(queries.getFirst().contains("created[gte]=" + FROM.getEpochSecond()));
        assertTrue(queries.getFirst().contains("created[lt]=" + TO.getEpochSecond()));
        assertTrue(queries.getFirst().contains("expand[]=data.source"));
        assertTrue(queries.getFirst().contains("limit=100"));
        assertFalse(queries.getFirst().contains("starting_after"));
        assertTrue(queries.get(1).contains("starting_after=txn_2"));
        assertEquals("Bearer sk_test_placeholder", auth.getFirst());

        Map<String, StatementLine> byId = new java.util.HashMap<>();
        statement.lines().forEach(l -> byId.put(l.providerTransactionId(), l));

        StatementLine charge = byId.get("txn_1");
        assertEquals(ProviderStatementAdapter.PAYMENT, charge.type());
        assertEquals("ch_1", charge.sourceId());
        assertEquals(5000, charge.amountMinor()); // the charge's own amount, not the converted balance amount
        assertEquals("USD", charge.currency());
        assertEquals("pi_1", charge.paymentIntentId());
        assertTrue(charge.marketplace());
        assertEquals(Instant.ofEpochSecond(1764547200), charge.createdAt());

        StatementLine refund = byId.get("txn_2");
        assertEquals(ProviderStatementAdapter.REFUND, refund.type());
        assertEquals(-500, refund.amountMinor());
        assertEquals("ch_1", refund.chargeId());
        assertFalse(refund.marketplace()); // decided from Diasporum's records, not by the adapter

        StatementLine transfer = byId.get("txn_3");
        assertEquals(ProviderStatementAdapter.TRANSFER, transfer.type());
        assertEquals(-1200, transfer.amountMinor()); // JPY: zero-decimal at Stripe and in ISO
        assertTrue(transfer.marketplace());

        assertFalse(byId.get("txn_4").marketplace()); // no transfer group: ticket or subscription money
        assertEquals(ProviderStatementAdapter.PAYOUT, byId.get("txn_5").type());
        assertEquals(ProviderStatementAdapter.DISPUTE, byId.get("txn_6").type());
        assertEquals("ch_1", byId.get("txn_6").chargeId());
        assertEquals(ProviderStatementAdapter.FEE, byId.get("txn_7").type());
        assertNull(byId.get("txn_7").sourceId());
        assertEquals(-150, byId.get("txn_7").amountMinor());
    }

    @Test
    void aStatementCutShortByThePageLimitIsMarkedIncomplete() {
        var statement = adapter("sk_test_placeholder", 1).statement(FROM, TO);
        assertFalse(statement.complete());
        assertEquals(2, statement.lines().size());
    }

    @Test
    void failsClosedWithoutAKeyAndReportsProviderErrors() {
        var unconfigured = adapter("", 10);
        assertFalse(unconfigured.available());
        assertEquals("PAYMENT_PROVIDER_UNAVAILABLE", assertThrows(ResponseStatusException.class,
                () -> unconfigured.statement(FROM, TO)).getReason());
        assertTrue(queries.isEmpty());

        status = 500;
        assertEquals("PROVIDER_STATEMENT_UNAVAILABLE", assertThrows(ResponseStatusException.class,
                () -> adapter("sk_test_placeholder", 10).statement(FROM, TO)).getReason());
    }
}
