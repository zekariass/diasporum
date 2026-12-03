package com.diasporum.backend.shopmarketplace;

import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

/** Tax provider double that files transactions and reversals in memory. Never used for checkout quotes. */
public class RecordingTaxProvider implements TaxProvider {
    public static final String KEY = "TEST_RECORDING_TAX";

    /** Each recorded reversal: original transaction id, reference, refunded amount, idempotency key. */
    public final List<Object[]> reversals = new CopyOnWriteArrayList<>();
    public volatile boolean failReversals;

    public void reset() {
        reversals.clear();
        failReversals = false;
    }

    @Override
    public String key() {
        return KEY;
    }

    @Override
    public boolean available() {
        return true;
    }

    @Override
    public TaxResult calculate(TaxRequest request, Map<String, Object> configuration) {
        throw new UnsupportedOperationException("not used for quotes in tests");
    }

    @Override
    public boolean recordsTransactions() {
        return true;
    }

    @Override
    public String recordTransaction(String providerCalculationId, String reference, String idempotencyKey) {
        return "tax_txn_" + providerCalculationId;
    }

    @Override
    public String reverseTransaction(String providerTransactionId, String reference, long refundedAmountMinor,
            String idempotencyKey) {
        if (failReversals) {
            throw new IllegalStateException("provider down");
        }
        reversals.add(new Object[] {providerTransactionId, reference, refundedAmountMinor, idempotencyKey});
        return "tax_rev_" + reference;
    }
}
