package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxAddress;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxLine;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxRequest;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxResult;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxShipping;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.tax.StripeTaxProvider;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Shipping is sent under the shared shipping reference and its tax comes back separately (local stub, no Stripe). */
class StripeTaxProviderTest {

    private HttpServer server;
    private final AtomicReference<String> calculationForm = new AtomicReference<>();
    private final AtomicReference<String> reversalForm = new AtomicReference<>();
    private final AtomicReference<String> reversalKey = new AtomicReference<>();
    private final java.util.concurrent.atomic.AtomicInteger reversalStatus = new java.util.concurrent.atomic.AtomicInteger(200);
    private StripeTaxProvider stripeTax;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            String body;
            int status = 200;
            if ("/v1/tax/transactions/create_reversal".equals(path)) {
                reversalForm.set(URLDecoder.decode(new String(exchange.getRequestBody().readAllBytes(),
                        StandardCharsets.UTF_8), StandardCharsets.UTF_8));
                reversalKey.set(exchange.getRequestHeaders().getFirst("Idempotency-Key"));
                status = reversalStatus.get();
                body = status == 200 ? "{\"id\":\"tax_rev_1\"}"
                        : "{\"error\":{\"code\":\"reference_already_used\"}}";
            } else if ("/v1/tax/calculations".equals(path)) {
                calculationForm.set(URLDecoder.decode(new String(exchange.getRequestBody().readAllBytes(),
                        StandardCharsets.UTF_8), StandardCharsets.UTF_8));
                body = "{\"id\":\"taxcalc_1\",\"tax_amount_exclusive\":450}";
            } else {
                String form = calculationForm.get();
                String shipRef = form.substring(form.indexOf("ship:"), form.indexOf("ship:") + 41);
                body = "{\"data\":[{\"reference\":\"item-1\",\"amount_tax\":400},"
                        + "{\"reference\":\"" + shipRef + "\",\"amount_tax\":50}]}";
            }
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
        stripeTax = new StripeTaxProvider(properties);
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void shippingTaxComesBackUnderTheShopsShippingReference() {
        UUID shopId = UUID.randomUUID();
        String shipping = TaxProvider.shippingReference(shopId);
        TaxResult result = stripeTax.calculate(new TaxRequest("USD", new TaxAddress("US", "10001", "Town", "NY",
                "9 Buyer Rd"), List.of(new TaxLine("item-1", 4000, 1, null)), List.of(new TaxShipping(shipping, 500))),
                Map.of());

        assertTrue(calculationForm.get().contains("[reference]=" + shipping), calculationForm.get());
        assertEquals(50, result.shippingTaxes().get(shipping).taxMinor());
        assertEquals(400, result.lineTaxes().get("item-1").taxMinor());
        // What checkout charges (items + shipping) is the whole calculation that is filed.
        assertEquals(result.totalTaxMinor(), result.lineTaxes().get("item-1").taxMinor()
                + result.shippingTaxes().get(shipping).taxMinor());
    }

    @Test
    void amountsAreConvertedToStripePrecisionAndTaxComesBackInWholeUnits() {
        String shipping = TaxProvider.shippingReference(UUID.randomUUID());
        TaxResult ugx = stripeTax.calculate(new TaxRequest("UGX", new TaxAddress("UG", null, "Kampala", null, "1 Rd"),
                List.of(new TaxLine("item-1", 4000, 1, null)), List.of(new TaxShipping(shipping, 500))), Map.of());
        assertTrue(calculationForm.get().contains("line_items[0][amount]=400000"), calculationForm.get());
        assertTrue(calculationForm.get().contains("line_items[1][amount]=50000"), calculationForm.get());
        // The stub answers 400 and 50 (4.00 and 0.50 UGX): whole shillings, and the total is their sum.
        assertEquals(4, ugx.lineTaxes().get("item-1").taxMinor());
        assertEquals(1, ugx.shippingTaxes().get(shipping).taxMinor());
        assertEquals(5, ugx.totalTaxMinor());

        TaxResult mga = stripeTax.calculate(new TaxRequest("MGA", new TaxAddress("MG", null, "Tana", null, "1 Rd"),
                List.of(new TaxLine("item-1", 4000, 1, null)), List.of(new TaxShipping(shipping, 500))), Map.of());
        assertTrue(calculationForm.get().contains("line_items[0][amount]=40&"), calculationForm.get());
        assertEquals(40000, mga.lineTaxes().get("item-1").taxMinor());
        assertEquals(45000, mga.totalTaxMinor());

        stripeTax.reverseTransaction("tax_txn_1", "refund-1", 700, "UGX", "tax-reversal:1");
        assertTrue(reversalForm.get().contains("flat_amount=-70000"), reversalForm.get());
        assertThrows(TaxProvider.ReversalRejected.class,
                () -> stripeTax.reverseTransaction("tax_txn_1", "refund-2", 1235, "KWD", "tax-reversal:2"));
    }

    @Test
    void aReversalIsAFlatTaxInclusiveAmountAndOnlyAClient4xxIsADefiniteRejection() {
        assertEquals("tax_rev_1", stripeTax.reverseTransaction("tax_txn_1", "chargeback-a1", 2475, "USD",
                "tax-reversal:chargeback-a1"));
        assertTrue(reversalForm.get().contains("mode=partial"), reversalForm.get());
        assertTrue(reversalForm.get().contains("original_transaction=tax_txn_1"), reversalForm.get());
        assertTrue(reversalForm.get().contains("reference=chargeback-a1"), reversalForm.get());
        assertTrue(reversalForm.get().contains("flat_amount=-2475"), reversalForm.get());
        assertEquals("tax-reversal:chargeback-a1", reversalKey.get());

        reversalStatus.set(400);
        TaxProvider.ReversalRejected rejected = assertThrows(TaxProvider.ReversalRejected.class,
                () -> stripeTax.reverseTransaction("tax_txn_1", "chargeback-a1", 2475, "USD", "tax-reversal:chargeback-a1"));
        assertEquals("reference_already_used", rejected.getMessage());
        for (int uncertain : new int[] {409, 429, 500, 503}) {
            reversalStatus.set(uncertain);
            RuntimeException e = assertThrows(RuntimeException.class, () -> stripeTax.reverseTransaction("tax_txn_1",
                    "chargeback-a1", 2475, "USD", "tax-reversal:chargeback-a1"));
            assertFalse(e instanceof TaxProvider.ReversalRejected, "status " + uncertain + " is uncertain");
        }
    }
}
