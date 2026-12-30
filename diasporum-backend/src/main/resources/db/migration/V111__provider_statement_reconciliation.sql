-- =============================================================================
-- PROVIDER-STATEMENT RECONCILIATION
--
-- Shop reconciliation runs can now compare the provider's own statement (Stripe
-- balance transactions) with Diasporum's payment, refund, transfer and sweep
-- records (payment_reconciliation_runs.scope = 'PROVIDER_STATEMENT', which V41
-- already allows). Two outcomes the internal ledger check never produced:
--
--   MISSING_IN_RECORDS  the provider booked money movement that Diasporum has no
--                       record of (expected_amount_minor is NULL)
--   CURRENCY_MISMATCH   the record and the statement line are in different
--                       currencies (amounts are not compared)
--
-- provider_transaction_id keeps the statement line's own id (Stripe txn_...)
-- next to provider_reference (the charge / refund / transfer id), so finance
-- staff can open the line in the provider dashboard.
-- =============================================================================

ALTER TABLE payment_reconciliation_items DROP CONSTRAINT IF EXISTS payment_reconciliation_items_status_check;
ALTER TABLE payment_reconciliation_items ADD CONSTRAINT payment_reconciliation_items_status_check
    CHECK (status IN ('MATCHED','AMOUNT_MISMATCH','MISSING_IN_LEDGER','MISSING_AT_PROVIDER',
                      'MISSING_IN_RECORDS','CURRENCY_MISMATCH'));

ALTER TABLE payment_reconciliation_items ADD COLUMN IF NOT EXISTS provider_transaction_id text;

COMMENT ON COLUMN payment_reconciliation_items.provider_transaction_id IS
    'Provider statement line id (Stripe balance transaction txn_...) for PROVIDER_STATEMENT runs; NULL otherwise.';
