package com.diasporum.backend.shopmarketplace.internal.infrastructure.tax;

import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.arr;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.lng;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.obj;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.str;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.stripe.StripeAmounts;
import com.diasporum.backend.payments.stripe.StripeErrors;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe Tax calculation adapter (provider key {@code STRIPE_TAX}). Shipping is sent as
 * separate line items so each seller's shipping tax is attributable to that seller order.
 * Amounts are converted between ISO minor units and Stripe's precision by {@link StripeAmounts},
 * as for the payments themselves.
 */
@Component
public class StripeTaxProvider implements TaxProvider {
    private static final String SHIPPING_TAX_CODE = "txcd_92010001";
    private final ShopProperties.Stripe config;
    private final PaymentsApi payments;

    /** Standalone (tests): ISO exponents from {@link java.util.Currency}. */
    public StripeTaxProvider(ShopProperties properties) {
        this(properties, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public StripeTaxProvider(ShopProperties properties, PaymentsApi payments) {
        this.config = properties.stripe();
        this.payments = payments;
    }

    private int isoExponent(String currency) {
        String code = currency.trim().toUpperCase();
        return payments != null ? payments.currencyMinorUnit(code)
                : java.util.Currency.getInstance(code).getDefaultFractionDigits();
    }

    @Override
    public String key() {
        return "STRIPE_TAX";
    }

    @Override
    public boolean available() {
        return config.configured();
    }

    @Override
    public TaxResult calculate(TaxRequest request, Map<String, Object> configuration) {
        if (!available()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "TAX_PROVIDER_UNAVAILABLE");
        }
        String currency = request.currency();
        int iso = isoExponent(currency);
        List<String[]> form = ProviderHttp.pairs();
        form.add(new String[] {"currency", request.currency().toLowerCase()});
        form.add(new String[] {"customer_details[address_source]", "shipping"});
        put(form, "customer_details[address][country]", request.destination().countryIso2());
        put(form, "customer_details[address][postal_code]", request.destination().postalCode());
        put(form, "customer_details[address][city]", request.destination().city());
        put(form, "customer_details[address][state]", request.destination().region());
        put(form, "customer_details[address][line1]", request.destination().line1());
        int i = 0;
        for (TaxLine line : request.lines()) {
            String p = "line_items[" + i++ + "]";
            put(form, p + "[amount]", String.valueOf(StripeAmounts.toStripe(line.amountMinor(), currency, iso)));
            put(form, p + "[quantity]", String.valueOf(line.quantity()));
            put(form, p + "[reference]", line.reference());
            put(form, p + "[tax_behavior]", "exclusive");
            put(form, p + "[tax_code]", line.taxCode());
        }
        for (TaxShipping shipping : request.shipping()) {
            String p = "line_items[" + i++ + "]";
            put(form, p + "[amount]", String.valueOf(StripeAmounts.toStripe(shipping.amountMinor(), currency, iso)));
            put(form, p + "[reference]", shipping.reference());
            put(form, p + "[tax_behavior]", "exclusive");
            put(form, p + "[tax_code]", SHIPPING_TAX_CODE);
        }
        Map<String, String> headers = Map.of("Authorization", "Bearer " + config.secretKey());
        Map<String, Object> calculation;
        try {
            calculation = ProviderHttp.send("POST", config.base() + "/v1/tax/calculations", headers,
                    "application/x-www-form-urlencoded", ProviderHttp.form(form));
        } catch (ProviderHttp.ProviderException e) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "TAX_CALCULATION_FAILED");
        }
        String id = str(calculation.get("id"));
        Map<String, Object> lineItems = ProviderHttp.send("GET", config.base() + "/v1/tax/calculations/" + id
                + "/line_items?limit=100", headers, null, null);
        Map<String, LineTax> lines = new HashMap<>();
        Map<String, LineTax> shipping = new HashMap<>();
        for (Object item : arr(lineItems.get("data"))) {
            Map<String, Object> line = obj(item);
            String reference = str(line.get("reference"));
            long amount = lng(line.get("amount_tax")) == null ? 0
                    : StripeAmounts.fromStripe(lng(line.get("amount_tax")), currency, iso);
            Map<String, Object> breakdown = obj(arr(line.get("tax_breakdown")).stream().findFirst().orElse(null));
            Map<String, Object> jurisdiction = obj(breakdown.get("jurisdiction"));
            Map<String, Object> rate = obj(breakdown.get("tax_rate_details"));
            String pct = str(rate.get("percentage_decimal"));
            LineTax tax = new LineTax(amount, pct == null ? BigDecimal.ZERO : new BigDecimal(pct).movePointLeft(2),
                    str(jurisdiction.get("country")) == null ? request.destination().countryIso2()
                            : str(jurisdiction.get("country")) + (str(jurisdiction.get("state")) == null ? ""
                                    : "-" + str(jurisdiction.get("state"))),
                    mapType(str(rate.get("tax_type"))));
            (TaxProvider.isShippingReference(reference) ? shipping : lines).put(reference, tax);
        }
        Long total = lng(calculation.get("tax_amount_exclusive"));
        // Where Stripe keeps more decimals than the currency has (ISK, UGX) each line is rounded to a
        // whole unit, so the total is the sum of what is actually charged, not Stripe's own total.
        long totalTax = StripeAmounts.stripeExponent(currency) > iso
                ? java.util.stream.Stream.concat(lines.values().stream(), shipping.values().stream())
                        .mapToLong(LineTax::taxMinor).sum()
                : total == null ? 0 : StripeAmounts.fromStripe(total, currency, iso);
        return new TaxResult(id, lines, shipping, totalTax, "PROVIDER", "Stripe Tax calculation " + id);
    }

    @Override
    public boolean recordsTransactions() {
        return true;
    }

    /** Stripe Tax: POST /v1/tax/transactions/create_from_calculation (reference = order number). */
    @Override
    public String recordTransaction(String providerCalculationId, String reference, String idempotencyKey) {
        if (!available()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "TAX_PROVIDER_UNAVAILABLE");
        }
        List<String[]> form = ProviderHttp.pairs();
        form.add(new String[] {"calculation", providerCalculationId});
        form.add(new String[] {"reference", reference});
        Map<String, String> headers = Map.of("Authorization", "Bearer " + config.secretKey(),
                "Idempotency-Key", idempotencyKey);
        Map<String, Object> transaction = ProviderHttp.send("POST", config.base()
                + "/v1/tax/transactions/create_from_calculation", headers, "application/x-www-form-urlencoded",
                ProviderHttp.form(form));
        return str(transaction.get("id"));
    }

    /**
     * {@code POST /v1/tax/transactions/create_reversal} in partial mode with a {@code flat_amount}:
     * "the total amount to refund from the transaction, including taxes", sent negative in Stripe's precision.
     * Stripe spreads it pro rata over the transaction's lines, so the tax it reverses is the tax share
     * of that amount. A 4xx other than 409/429 is a definite rejection ({@link ReversalRejected}); a
     * transport error, 409, 429 or 5xx leaves the outcome unknown and propagates as is.
     */
    @Override
    public String reverseTransaction(String providerTransactionId, String reference, long refundedAmountMinor,
            String currency, String idempotencyKey) {
        if (!available()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "TAX_PROVIDER_UNAVAILABLE");
        }
        if (refundedAmountMinor <= 0) {
            throw new IllegalArgumentException("refundedAmountMinor must be positive");
        }
        long refunded;
        try {
            refunded = StripeAmounts.toStripe(refundedAmountMinor, currency, isoExponent(currency));
        } catch (IllegalArgumentException e) {
            throw new ReversalRejected(StripeAmounts.PRECISION_NOT_SUPPORTED);
        }
        List<String[]> form = ProviderHttp.pairs();
        form.add(new String[] {"mode", "partial"});
        form.add(new String[] {"original_transaction", providerTransactionId});
        form.add(new String[] {"reference", reference});
        form.add(new String[] {"flat_amount", Long.toString(-refunded)});
        Map<String, String> headers = Map.of("Authorization", "Bearer " + config.secretKey(),
                "Idempotency-Key", idempotencyKey);
        Map<String, Object> reversal;
        try {
            reversal = ProviderHttp.send("POST", config.base() + "/v1/tax/transactions/create_reversal", headers,
                    "application/x-www-form-urlencoded", ProviderHttp.form(form));
        } catch (ProviderHttp.ProviderException e) {
            if (StripeErrors.uncertain(e.status(), e.body())) {
                throw e;
            }
            throw new ReversalRejected(StripeErrors.failureCode(e.status(), e.body()));
        }
        return str(reversal.get("id"));
    }

    private static void put(List<String[]> form, String key, String value) {
        if (value != null && !value.isBlank()) {
            form.add(new String[] {key, value});
        }
    }

    private static String mapType(String stripeType) {
        if (stripeType == null) {
            return "OTHER";
        }
        return switch (stripeType) {
            case "vat" -> "VAT";
            case "gst" -> "GST";
            case "sales_tax" -> "SALES_TAX";
            default -> "OTHER";
        };
    }
}
