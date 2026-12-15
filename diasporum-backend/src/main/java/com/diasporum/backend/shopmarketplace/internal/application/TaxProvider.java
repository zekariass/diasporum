package com.diasporum.backend.shopmarketplace.internal.application;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * Provider-backed tax calculation port. There is no home-grown tax engine: when no enabled
 * provider configuration exists for the market, checkout fails closed.
 */
public interface TaxProvider {

    /** Prefix of a {@link TaxShipping} reference; adapters use it to return shipping tax separately. */
    String SHIPPING_REFERENCE_PREFIX = "ship:";

    /** The reference of one shop's shipping charge in a {@link TaxRequest} and its {@link TaxResult#shippingTaxes()}. */
    static String shippingReference(java.util.UUID shopId) {
        return SHIPPING_REFERENCE_PREFIX + shopId;
    }

    static boolean isShippingReference(String reference) {
        return reference != null && reference.startsWith(SHIPPING_REFERENCE_PREFIX);
    }

    String key();

    boolean available();

    TaxResult calculate(TaxRequest request, Map<String, Object> configuration);

    /** Whether paid orders must be filed with this provider as tax transactions (liability reporting). */
    default boolean recordsTransactions() {
        return false;
    }

    /**
     * Files a paid order's committed calculation with the provider and returns the provider's
     * transaction id. Only called when {@link #recordsTransactions()} is true; must be safe to
     * retry under the same {@code idempotencyKey}.
     */
    default String recordTransaction(String providerCalculationId, String reference, String idempotencyKey) {
        return null;
    }

    /**
     * Partially reverses a recorded tax transaction after a refund or a lost chargeback and returns
     * the provider's reversal id. {@code refundedAmountMinor} is the positive, tax-inclusive amount
     * refunded (or disputed), in ISO minor units of {@code currency}. Only called when {@link #recordsTransactions()} is true; must be safe
     * to retry under the same {@code idempotencyKey}, and {@code reference} is unique per reversal.
     * A definite provider rejection is thrown as {@link ReversalRejected}; any other exception means
     * the outcome is unknown (the provider may still have recorded it) and the caller resends it
     * with the same key, reference and amount.
     */
    default String reverseTransaction(String providerTransactionId, String reference, long refundedAmountMinor,
            String currency, String idempotencyKey) {
        return null;
    }

    /** The provider definitely refused a reversal (nothing was recorded); retrying as-is will not help. */
    final class ReversalRejected extends RuntimeException {
        public ReversalRejected(String message) {
            super(message);
        }
    }

    record TaxAddress(String countryIso2, String postalCode, String city, String region, String line1) {
    }

    /** All amounts are ISO minor units of {@code currency}; adapters convert to the provider's precision. */
    record TaxLine(String reference, long amountMinor, int quantity, String taxCode) {
    }

    record TaxShipping(String reference, long amountMinor) {
    }

    record TaxRequest(String currency, TaxAddress destination, List<TaxLine> lines, List<TaxShipping> shipping) {
    }

    record LineTax(long taxMinor, BigDecimal rate, String jurisdictionCode, String taxType) {
    }

    record TaxResult(String providerCalculationId, Map<String, LineTax> lineTaxes,
            Map<String, LineTax> shippingTaxes, long totalTaxMinor, String decisionSource, String reason) {
    }
}
