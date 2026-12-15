package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;

import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxAddress;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxLine;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxRequest;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxResult;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxShipping;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressView;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Provider-backed tax only. The enabled provider configuration for the market decides which
 * adapter runs; when tax is required but no provider is configured or reachable the checkout
 * fails closed instead of silently applying zero tax.
 */
@Service
public class TaxService {
    private final JdbcTemplate jdbc;
    private final ShopProperties properties;
    private final List<TaxProvider> providers;
    /** Payment providers whose orders are never filed in the platform's tax account (no tax engine). */
    private final String nonFilingCollectors;

    public TaxService(ShopSupport support, ShopProperties properties, List<TaxProvider> providers,
            List<PaymentProvider> paymentProviders) {
        this.jdbc = support.jdbc();
        this.properties = properties;
        this.providers = providers;
        this.nonFilingCollectors = String.join(",", paymentProviders.stream()
                .filter(p -> !p.supportsPlatformTaxFiling()).map(p -> p.key().toUpperCase(java.util.Locale.ROOT))
                .toList());
    }

    public boolean taxRequired(UUID marketCountryId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT tax_enabled FROM marketplace_country_settings WHERE country_id=?",
                Boolean.class, marketCountryId));
    }

    /** The platform owes the collected tax: it is booked to PLATFORM.TAX_PAYABLE and filed by the platform. */
    public static final String LIABLE_PLATFORM = "PLATFORM";
    /** The seller owes the collected tax: it stays in the seller's net and the platform never files it. */
    public static final String LIABLE_SELLER = "SELLER";

    /**
     * Who owes the tax of an order placed now in this market: the market's explicit
     * {@code tax_liable_party}, else PLATFORM when the tax provider that calculated the checkout
     * ({@code calculationProviderKey}, or the market's configured provider) files transactions in
     * the platform's own account (Stripe Tax), SELLER otherwise (manual / no collection).
     */
    public String liableParty(UUID marketCountryId, String calculationProviderKey) {
        return liableParty(marketCountryId, calculationProviderKey, true);
    }

    /**
     * As {@link #liableParty(UUID, String)}, for an order collected by a payment provider that
     * may not be able to carry platform tax filing ({@code collectorFilesTax} false: ArifPay has no
     * tax engine, so nothing is filed in the platform's tax account). Unless the market names a
     * liable party explicitly, such an order's tax is the SELLER's.
     */
    public String liableParty(UUID marketCountryId, String calculationProviderKey, boolean collectorFilesTax) {
        String configured = jdbc.query("SELECT tax_liable_party FROM marketplace_country_settings WHERE country_id=?",
                rs -> rs.next() ? rs.getString(1) : null, marketCountryId);
        if (configured != null) {
            return configured;
        }
        if (!collectorFilesTax) {
            return LIABLE_SELLER;
        }
        String providerKey = calculationProviderKey;
        if (providerKey == null) {
            Config config = config(marketCountryId);
            providerKey = config == null ? null : config.providerKey();
        }
        String key = providerKey;
        boolean platformFiles = key != null && providers.stream()
                .anyMatch(p -> p.key().equals(key) && p.recordsTransactions());
        return platformFiles ? LIABLE_PLATFORM : LIABLE_SELLER;
    }

    private record Config(String providerKey, Map<String, Object> configuration) {
    }

    private Config config(UUID marketCountryId) {
        List<Object[]> rows = jdbc.query("SELECT provider_key,non_secret_configuration::text FROM tax_provider_configurations "
                + "WHERE is_enabled AND environment=? AND (country_id=? OR country_id IS NULL) "
                + "ORDER BY (country_id IS NOT NULL) DESC LIMIT 2", rs -> {
                    List<Object[]> list = new java.util.ArrayList<>();
                    while (rs.next()) {
                        list.add(new Object[] {rs.getString(1), ShopSupport.map(rs.getString(2))});
                    }
                    return list;
                }, properties.taxEnvironment(), marketCountryId);
        if (rows == null || rows.isEmpty()) {
            return null;
        }
        return new Config((String) rows.getFirst()[0], cast(rows.getFirst()[1]));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cast(Object o) {
        return (Map<String, Object>) o;
    }

    /** Calculates tax or throws TAX_UNAVAILABLE — never silently zero. */
    public TaxResult calculate(UUID marketCountryId, String currency, AddressView destination, List<TaxLine> lines,
            List<TaxShipping> shipping) {
        Config config = config(marketCountryId);
        if (config == null) {
            throw conflict("TAX_PROVIDER_NOT_CONFIGURED");
        }
        TaxProvider provider = providers.stream().filter(p -> p.key().equals(config.providerKey())).findFirst()
                .orElseThrow(() -> conflict("TAX_PROVIDER_NOT_CONFIGURED"));
        if (!provider.available()) {
            throw conflict("TAX_PROVIDER_UNAVAILABLE");
        }
        TaxAddress address = new TaxAddress(destination.countryCode(), destination.postalCode(), destination.city(),
                destination.region(), destination.line1());
        try {
            return provider.calculate(new TaxRequest(currency, address, lines, shipping), config.configuration());
        } catch (org.springframework.web.server.ResponseStatusException e) {
            throw e;
        } catch (RuntimeException e) {
            throw conflict("TAX_CALCULATION_FAILED");
        }
    }

    /** Persists one calculation snapshot; individual lines are linked at order creation. */
    public UUID persist(UUID checkoutSessionId, UUID orderId, String providerKey, TaxResult result, String currency,
            long taxableSubtotalMinor, long shippingTaxableMinor) {
        jdbc.update("INSERT INTO tax_calculations(id,checkout_session_id,order_id,provider_key,provider_calculation_id,"
                + "currency_code,taxable_subtotal_minor,shipping_taxable_minor,total_tax_minor,status) "
                + "VALUES(?,?,?,?,?,?,?,?,?,'CALCULATED') ON CONFLICT(provider_key,provider_calculation_id) DO NOTHING",
                UUID.randomUUID(), checkoutSessionId, orderId, providerKey, result.providerCalculationId(), currency,
                taxableSubtotalMinor, shippingTaxableMinor, result.totalTaxMinor());
        return jdbc.queryForObject("SELECT id FROM tax_calculations WHERE provider_key=? AND provider_calculation_id=?",
                UUID.class, providerKey, result.providerCalculationId());
    }

    // Calculations are committed and their per-line taxable/tax amounts linked at order creation by
    // OrderLifecycleService.linkTax.

    /**
     * Files committed calculations of paid orders as provider tax transactions (e.g. Stripe Tax),
     * so liability is reported to the provider, not only calculated. Each row is retried up to
     * {@code MAX_TRANSACTION_ATTEMPTS} times under a stable idempotency key; failures are kept on
     * the row for operators. Only orders the platform is liable for are filed: the tax of a
     * SELLER-liable order is the seller's to report, so filing it in the platform's account would
     * declare it twice (refund reversals follow, as they only reverse filed transactions).
     */
    public int recordPaidTransactions() {
        List<TaxProvider> recording = providers.stream().filter(TaxProvider::recordsTransactions)
                .filter(TaxProvider::available).toList();
        int recorded = 0;
        for (TaxProvider provider : recording) {
            for (Object[] row : jdbc.query("SELECT tc.id,tc.provider_calculation_id,o.order_number FROM tax_calculations tc "
                    + "JOIN orders o ON o.id=tc.order_id WHERE tc.status='COMMITTED' AND tc.provider_transaction_id IS NULL "
                    + "AND tc.provider_key=? AND tc.transaction_attempts<? AND EXISTS(SELECT 1 FROM marketplace_payments mp "
                    + "WHERE mp.order_id=o.id AND mp.status IN ('SUCCEEDED','PARTIALLY_REFUNDED')) "
                    + "AND EXISTS(SELECT 1 FROM seller_orders so WHERE so.order_id=o.id) "
                    + "AND NOT EXISTS(SELECT 1 FROM seller_orders so WHERE so.order_id=o.id "
                    + "AND so.tax_liable_party<>'" + LIABLE_PLATFORM + "') "
                    // An order collected outside the tax provider (ArifPay) is never filed in its account.
                    + "AND NOT EXISTS(SELECT 1 FROM marketplace_payments mp2 WHERE mp2.order_id=o.id "
                    + "AND upper(mp2.provider_key)=ANY(string_to_array(?,','))) "
                    + "ORDER BY tc.committed_at LIMIT 50", (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                            rs.getString(2), rs.getString(3)}, provider.key(), MAX_TRANSACTION_ATTEMPTS,
                    nonFilingCollectors)) {
                UUID calculationId = (UUID) row[0];
                try {
                    String transactionId = provider.recordTransaction((String) row[1], (String) row[2],
                            "tax-transaction:" + calculationId);
                    if (transactionId == null || transactionId.isBlank()) {
                        throw new IllegalStateException("provider returned no transaction id");
                    }
                    jdbc.update("UPDATE tax_calculations SET provider_transaction_id=?,transaction_recorded_at=now(),"
                            + "transaction_last_error=NULL WHERE id=? AND provider_transaction_id IS NULL",
                            transactionId, calculationId);
                    recorded++;
                } catch (RuntimeException e) {
                    String message = String.valueOf(e.getMessage());
                    jdbc.update("UPDATE tax_calculations SET transaction_attempts=transaction_attempts+1,"
                            + "transaction_last_error=? WHERE id=?", message.substring(0, Math.min(500, message.length())),
                            calculationId);
                }
            }
        }
        return recorded;
    }

    /**
     * Files a partial reversal of the order's recorded tax transaction for every succeeded refund
     * and every lost chargeback on a platform-liable seller order (its allocation is CHARGED with a
     * tax share; won chargebacks and seller-liable orders reverse nothing). The amount is the
     * tax-inclusive amount refunded or disputed, so the provider reverses its tax share. A reversal
     * waits until the order's transaction is recorded ({@link #recordPaidTransactions}), so refunds
     * and losses before filing are reversed afterwards. Each reversal has a stable unique reference
     * and idempotency key ({@code refund-<id>} / {@code chargeback-<allocation id>}) and a fixed
     * amount, so a resend can never file it twice. A definite rejection is marked FAILED (manual
     * filing) after {@code MAX_TRANSACTION_ATTEMPTS}; an uncertain outcome (timeout, 409, 429, 5xx)
     * stays PENDING and is resent with the same key while the provider honours it, and only gives
     * up after that window and the attempt limit.
     */
    public int recordReversals() {
        Map<String, TaxProvider> recording = new java.util.HashMap<>();
        providers.stream().filter(TaxProvider::recordsTransactions).filter(TaxProvider::available)
                .forEach(p -> recording.put(p.key(), p));
        if (recording.isEmpty()) {
            return 0;
        }
        String providerKeys = String.join(",", java.util.Collections.nCopies(recording.size(), "?"));
        // Queue one reversal per succeeded refund on an order whose tax transaction is recorded.
        jdbc.update("INSERT INTO tax_transaction_reversals(tax_calculation_id,refund_id,amount_minor,currency_code) "
                + "SELECT DISTINCT ON (r.id) tc.id,r.id,r.amount_minor,r.currency_code FROM marketplace_refunds r "
                + "JOIN marketplace_payments mp ON mp.id=r.payment_id JOIN tax_calculations tc ON tc.order_id=mp.order_id "
                + "AND tc.status='COMMITTED' AND tc.provider_transaction_id IS NOT NULL WHERE r.status='SUCCEEDED' "
                + "AND r.amount_minor>0 AND tc.provider_key IN (" + providerKeys + ") "
                + "AND NOT EXISTS(SELECT 1 FROM tax_transaction_reversals x WHERE x.refund_id=r.id) "
                + "ORDER BY r.id,tc.committed_at DESC ON CONFLICT (refund_id) DO NOTHING",
                recording.keySet().toArray());
        // And one per lost chargeback's allocation that carries platform-liable tax.
        jdbc.update("INSERT INTO tax_transaction_reversals(tax_calculation_id,chargeback_allocation_id,amount_minor,"
                + "currency_code) SELECT DISTINCT ON (ca.id) tc.id,ca.id,ca.allocated_amount_minor,ca.currency_code "
                + "FROM marketplace_chargeback_allocations ca JOIN seller_orders so ON so.id=ca.seller_order_id "
                + "JOIN tax_calculations tc ON tc.order_id=so.order_id AND tc.status='COMMITTED' "
                + "AND tc.provider_transaction_id IS NOT NULL WHERE ca.status='CHARGED' AND ca.tax_share_minor>0 "
                + "AND ca.allocated_amount_minor>0 AND so.tax_liable_party='" + LIABLE_PLATFORM + "' "
                + "AND tc.provider_key IN (" + providerKeys + ") "
                + "AND NOT EXISTS(SELECT 1 FROM tax_transaction_reversals x WHERE x.chargeback_allocation_id=ca.id) "
                + "ORDER BY ca.id,tc.committed_at DESC ON CONFLICT (chargeback_allocation_id) DO NOTHING",
                recording.keySet().toArray());
        int recorded = 0;
        for (Object[] row : jdbc.query("SELECT x.id,COALESCE('refund-'||x.refund_id,'chargeback-'||"
                + "x.chargeback_allocation_id),x.amount_minor,tc.provider_transaction_id,tc.provider_key,x.currency_code "
                + "FROM tax_transaction_reversals x JOIN tax_calculations tc ON tc.id=x.tax_calculation_id "
                + "WHERE x.status='PENDING' ORDER BY x.created_at LIMIT 50", (rs, i) -> new Object[] {
                        rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getString(4),
                        rs.getString(5), rs.getString(6).trim()})) {
            UUID reversalId = (UUID) row[0];
            String reference = (String) row[1];
            TaxProvider provider = recording.get((String) row[4]);
            if (provider == null) {
                continue;
            }
            try {
                // Refund keys keep their original form (tax-reversal:<refund id>) so a resend after
                // an upgrade reuses the key of the first attempt.
                String key = "tax-reversal:" + (reference.startsWith("refund-")
                        ? reference.substring("refund-".length()) : reference);
                String providerId = provider.reverseTransaction((String) row[3], reference, (Long) row[2],
                        (String) row[5], key);
                if (providerId == null || providerId.isBlank()) {
                    throw new TaxProvider.ReversalRejected("provider returned no reversal id");
                }
                jdbc.update("UPDATE tax_transaction_reversals SET status='RECORDED',provider_reversal_id=?,"
                        + "recorded_at=now(),last_error=NULL WHERE id=? AND status='PENDING'", providerId, reversalId);
                recorded++;
            } catch (RuntimeException e) {
                boolean definite = e instanceof TaxProvider.ReversalRejected;
                String message = (definite ? "" : "PROVIDER_UNCERTAIN: ") + e.getMessage();
                // An uncertain outcome may have been recorded by the provider: it is only given up once
                // the provider no longer honours the idempotency key (and the attempts are used up).
                jdbc.update("UPDATE tax_transaction_reversals SET attempts=attempts+1,last_error=?,"
                        + "status=CASE WHEN attempts+1>=? AND (? OR created_at<=now()-interval '" + RETRY_WINDOW
                        + "') THEN 'FAILED' ELSE status END WHERE id=? AND status='PENDING'",
                        message.substring(0, Math.min(500, message.length())), MAX_TRANSACTION_ATTEMPTS, definite,
                        reversalId);
            }
        }
        return recorded;
    }

    private static final int MAX_TRANSACTION_ATTEMPTS = 10;
    /** Provider idempotency keys are only guaranteed for ~24h; uncertain reversals retry inside that window. */
    private static final String RETRY_WINDOW = "20 hours";
}
