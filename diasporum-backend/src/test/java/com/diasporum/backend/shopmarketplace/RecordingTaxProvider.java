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
    /** Every reversal call, including failed ones: reference of each attempt. */
    public final List<String> reversalCalls = new CopyOnWriteArrayList<>();
    /** The provider cannot be reached (the outcome is unknown, so the call is resent). */
    public volatile boolean failReversals;
    /** The provider definitely refuses the reversal. */
    public volatile boolean rejectReversals;

    public void reset() {
        reversals.clear();
        reversalCalls.clear();
        failReversals = false;
        rejectReversals = false;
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
            String currency, String idempotencyKey) {
        reversalCalls.add(reference);
        if (failReversals) {
            throw new IllegalStateException("provider down");
        }
        if (rejectReversals) {
            throw new ReversalRejected("invalid_request_error");
        }
        reversals.add(new Object[] {providerTransactionId, reference, refundedAmountMinor, idempotencyKey});
        return "tax_rev_" + reference;
    }
}
