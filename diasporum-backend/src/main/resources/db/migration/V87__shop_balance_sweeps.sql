-- Balance sweeps: payouts of a seller's positive available balance (SELLER.PAYABLE) that no per-order
-- transfer will pay (a chargeback hold returned after it was netted, an admin credit, a late transfer
-- reversal, a refund that failed after its transfer was reduced). Per-order transfers stay the primary
-- payout; a sweep is a connected-account transfer without source_transaction, reserved in the ledger
-- like any transfer and recorded here as payout_type BALANCE_SWEEP. Rows before V87 are per-order
-- (SELLER_ORDER) payouts.

ALTER TABLE marketplace_payouts
    ADD COLUMN IF NOT EXISTS payout_type text NOT NULL DEFAULT 'SELLER_ORDER',
    ADD COLUMN IF NOT EXISTS seller_payment_account_id uuid REFERENCES seller_payment_accounts(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS reversed_amount_minor bigint NOT NULL DEFAULT 0;
ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS ck_marketplace_payouts_type;
ALTER TABLE marketplace_payouts ADD CONSTRAINT ck_marketplace_payouts_type
    CHECK (payout_type IN ('SELLER_ORDER', 'BALANCE_SWEEP'));
ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS ck_marketplace_payouts_reversed;
ALTER TABLE marketplace_payouts ADD CONSTRAINT ck_marketplace_payouts_reversed
    CHECK (reversed_amount_minor >= 0 AND reversed_amount_minor <= amount_minor);
-- A sweep always knows the connected account it pays (a BLOCKED sweep is never created).
ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS ck_marketplace_payouts_sweep_account;
ALTER TABLE marketplace_payouts ADD CONSTRAINT ck_marketplace_payouts_sweep_account
    CHECK (payout_type <> 'BALANCE_SWEEP' OR (seller_payment_account_id IS NOT NULL AND status <> 'BLOCKED'));

-- At most one unsent sweep per seller and currency, so two sweeps can never spend the same balance.
CREATE UNIQUE INDEX IF NOT EXISTS uq_marketplace_payouts_pending_sweep
    ON marketplace_payouts(marketplace_seller_id, currency_code) WHERE payout_type = 'BALANCE_SWEEP' AND status = 'PENDING';

COMMENT ON TABLE marketplace_payouts IS
    'Seller payouts that are not per-order same-provider transfers (seller_transfers): SELLER_ORDER rows are '
    'releasable earnings on other rails (BLOCKED when no compliant route exists); BALANCE_SWEEP rows pay the '
    'positive available balance no per-order transfer will pay.';
COMMENT ON COLUMN marketplace_payouts.payout_type IS
    'SELLER_ORDER: one seller order''s earnings (idempotency_key seller-order:<id>). BALANCE_SWEEP: the seller''s '
    'sweepable SELLER.PAYABLE balance in currency_code, paid by a transfer without source_transaction.';
