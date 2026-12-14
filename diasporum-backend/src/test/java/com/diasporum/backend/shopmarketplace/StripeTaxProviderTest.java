package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
    private StripeTaxProvider stripeTax;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            String body;
            if ("/v1/tax/calculations".equals(path)) {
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
            exchange.sendResponseHeaders(200, bytes.length);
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
}
