package com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe;

import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.arr;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.bool;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.lng;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.obj;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.str;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.stripe.StripeAmounts;
import com.diasporum.backend.shopmarketplace.internal.application.ProviderStatementAdapter;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.ProviderException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe balance transactions as the marketplace's provider statement ({@code GET
 * /v1/balance_transactions}, newest first, 100 per page, {@code starting_after} pagination, with
 * {@code data.source} expanded so each line carries the charge, refund or transfer it came from).
 * Uses the shop's Stripe key ({@code DIASPORUM_SHOP_STRIPE_SECRET_KEY}); read-only, nothing is sent
 * that moves money.
 *
 * <p>Amounts are reported in the source object's own currency and precision (converted to ISO minor
 * units by {@link StripeAmounts}), not in the balance currency, so a charge settled with currency
 * conversion still compares equal to the order's amount.
 */
@Component
public class StripeStatementAdapter implements ProviderStatementAdapter {

    /** At 100 lines a page: 20,000 lines per run, enough for a month of a busy marketplace. */
    static final int DEFAULT_MAX_PAGES = 200;

    private static final Set<String> PAYMENT_TYPES = Set.of("charge", "payment");
    private static final Set<String> REFUND_TYPES = Set.of("refund", "payment_refund");
    private static final Set<String> REVERSAL_TYPES = Set.of("transfer_cancel", "transfer_failure", "transfer_refund");
    private static final Set<String> PAYOUT_TYPES = Set.of("payout", "payout_cancel", "payout_failure");
    private static final Set<String> FEE_TYPES = Set.of("stripe_fee", "application_fee", "application_fee_refund",
            "tax_fee", "network_cost", "stripe_fx_fee");

    private final ShopProperties.Stripe config;
    private final PaymentsApi payments;
    private final int maxPages;

    @Autowired
    public StripeStatementAdapter(ShopProperties properties, PaymentsApi payments) {
        this(properties, payments, DEFAULT_MAX_PAGES);
    }

    /** Standalone (tests): ISO exponents from {@link java.util.Currency} when {@code payments} is null. */
    public StripeStatementAdapter(ShopProperties properties, PaymentsApi payments, int maxPages) {
        this.config = properties.stripe();
        this.payments = payments;
        this.maxPages = Math.max(1, maxPages);
    }

    @Override
    public String providerKey() {
        return "STRIPE";
    }

    @Override
    public boolean available() {
        return config.configured();
    }

    @Override
    public Statement statement(Instant from, Instant to) {
        if (!available()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        List<StatementLine> lines = new ArrayList<>();
        String after = null;
        for (int page = 0; page < maxPages; page++) {
            Map<String, Object> list = page(from, to, after);
            List<Object> data = arr(list.get("data"));
            for (Object item : data) {
                lines.add(line(obj(item)));
            }
            if (!bool(list.get("has_more")) || data.isEmpty()) {
                return new Statement(List.copyOf(lines), true);
            }
            after = str(obj(data.getLast()).get("id"));
        }
        return new Statement(List.copyOf(lines), false);
    }

    private Map<String, Object> page(Instant from, Instant to, String startingAfter) {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("limit", "100");
        query.put("created[gte]", Long.toString(from.getEpochSecond()));
        // created[lt] in whole seconds: a sub-second end is rounded up so nothing at the edge is lost.
        long end = to.getEpochSecond() + (to.getNano() > 0 ? 1 : 0);
        query.put("created[lt]", Long.toString(end));
        query.put("expand[]", "data.source");
        if (startingAfter != null) {
            query.put("starting_after", startingAfter);
        }
        StringBuilder url = new StringBuilder(config.base()).append("/v1/balance_transactions?");
        query.forEach((k, v) -> url.append(URLEncoder.encode(k, StandardCharsets.UTF_8)).append('=')
                .append(URLEncoder.encode(v, StandardCharsets.UTF_8)).append('&'));
        url.setLength(url.length() - 1);
        try {
            return ProviderHttp.send("GET", url.toString(), Map.of("Authorization", "Bearer " + config.secretKey()),
                    null, null);
        } catch (ProviderException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PROVIDER_STATEMENT_UNAVAILABLE");
        }
    }

    StatementLine line(Map<String, Object> txn) {
        String rawType = str(txn.get("type"));
        Object sourceValue = txn.get("source");
        Map<String, Object> source = obj(sourceValue);
        String sourceId = source.isEmpty() ? str(sourceValue) : str(source.get("id"));
        String sourceObject = str(source.get("object"));
        String type = type(rawType, sourceObject);

        Long txnAmount = lng(txn.get("amount"));
        String txnCurrency = upper(str(txn.get("currency")));
        Long sourceAmount = lng(source.get("amount"));
        String sourceCurrency = upper(str(source.get("currency")));
        long amount;
        String currency;
        if (sourceAmount != null && sourceCurrency != null && !"dispute".equals(sourceObject)) {
            // Charge, refund and transfer amounts are unsigned; the statement line gives the direction.
            long sign = txnAmount != null && txnAmount < 0 ? -1 : 1;
            amount = sign * fromStripe(sourceAmount, sourceCurrency);
            currency = sourceCurrency;
        } else {
            currency = txnCurrency;
            amount = txnAmount == null || currency == null ? 0 : fromStripe(txnAmount, currency);
        }

        String chargeId = switch (type) {
            case PAYMENT -> sourceId;
            case REFUND, DISPUTE -> idOf(source.get("charge"));
            default -> null;
        };
        String paymentIntentId = idOf(source.get("payment_intent"));
        String transferGroup = str(source.get("transfer_group"));
        boolean marketplace = switch (type) {
            // Only marketplace checkouts set payment_intent_data[transfer_group] (separate charges and
            // transfers); ticket and subscription charges on a shared account have none.
            case PAYMENT -> transferGroup != null && !transferGroup.isBlank();
            // Connect transfers and their reversals are made by the marketplace alone.
            case TRANSFER, TRANSFER_REVERSAL -> true;
            default -> false;
        };
        Long created = lng(txn.get("created"));
        return new StatementLine(str(txn.get("id")), type, rawType, sourceId, amount, currency,
                created == null ? null : Instant.ofEpochSecond(created), chargeId, paymentIntentId, marketplace);
    }

    static String type(String rawType, String sourceObject) {
        if (rawType == null) {
            return OTHER;
        }
        if (PAYMENT_TYPES.contains(rawType)) {
            return PAYMENT;
        }
        if (REFUND_TYPES.contains(rawType)) {
            return REFUND;
        }
        if ("transfer".equals(rawType)) {
            return TRANSFER;
        }
        if (REVERSAL_TYPES.contains(rawType)) {
            return TRANSFER_REVERSAL;
        }
        if (PAYOUT_TYPES.contains(rawType)) {
            return PAYOUT;
        }
        if (FEE_TYPES.contains(rawType)) {
            return FEE;
        }
        if ("adjustment".equals(rawType) && "dispute".equals(sourceObject)) {
            return DISPUTE;
        }
        return OTHER;
    }

    private long fromStripe(long stripeAmount, String currency) {
        return StripeAmounts.fromStripe(stripeAmount, currency, isoExponent(currency));
    }

    private int isoExponent(String currency) {
        if (payments != null) {
            try {
                return payments.currencyMinorUnit(currency);
            } catch (RuntimeException e) {
                // Not in the currency table: fall back to the JDK's ISO data below.
            }
        }
        try {
            return Math.max(0, java.util.Currency.getInstance(currency).getDefaultFractionDigits());
        } catch (IllegalArgumentException e) {
            return 2;
        }
    }

    private static String idOf(Object value) {
        return value instanceof Map<?, ?> m ? str(m.get("id")) : str(value);
    }

    private static String upper(String s) {
        return s == null ? null : s.toUpperCase(Locale.ROOT);
    }
}
