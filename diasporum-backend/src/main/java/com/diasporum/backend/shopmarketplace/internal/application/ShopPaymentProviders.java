package com.diasporum.backend.shopmarketplace.internal.application;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Resolves the shop payment adapter for a payment (PAY-P1-10). Checkout routes a payment to a
 * provider; every later operation on it — webhook, reconciliation, refund, transfer, reversal —
 * must go to that same provider, never to whichever adapter happens to be first.
 */
@Component
public class ShopPaymentProviders {
    private final Map<String, PaymentProvider> byKey = new LinkedHashMap<>();
    private final JdbcTemplate jdbc;

    public ShopPaymentProviders(List<PaymentProvider> providers, ShopSupport support) {
        providers.forEach(p -> byKey.put(p.key().toUpperCase(java.util.Locale.ROOT), p));
        this.jdbc = support.jdbc();
    }

    /** The adapter for a provider key (configured or not), or null when none is installed. */
    public PaymentProvider byKey(String providerKey) {
        return providerKey == null ? null : byKey.get(providerKey.toUpperCase(java.util.Locale.ROOT));
    }

    /** The adapter that collected this payment, or null. */
    public PaymentProvider forPayment(UUID paymentId) {
        String key = jdbc.query("SELECT provider_key FROM marketplace_payments WHERE id=?",
                rs -> rs.next() ? rs.getString(1) : null, paymentId);
        return byKey(key);
    }

    /** The adapter for this payment when it can transact now, else null. */
    public PaymentProvider availableForPayment(UUID paymentId) {
        PaymentProvider p = forPayment(paymentId);
        return p != null && p.available() ? p : null;
    }

    /** Adapters that can transact now (configured in this environment), in registration order. */
    public List<PaymentProvider> available() {
        return byKey.values().stream().filter(PaymentProvider::available).toList();
    }

    /** The only available adapter, for callers that predate per-provider routing; null if none or several. */
    public PaymentProvider single() {
        List<PaymentProvider> available = byKey.values().stream().filter(PaymentProvider::available).toList();
        return available.size() == 1 ? available.getFirst() : null;
    }
}
